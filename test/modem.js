'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),os=require('os');
const src=path.resolve('dist/atm_link/source/javascript');
const m=require(path.join(src,'modem')),M=require(path.join(src,'model'));
const {Timeline}=require(path.join(src,'timeline'));
const {Collector}=require(path.join(src,'provisioning'));
const {sanitize}=require(path.join(src,'prov-format'));
const wait=n=>new Promise(r=>setTimeout(r,n));
const secret='PRIVATE_NOT_FOR_QR';
const key='1'.repeat(64);
async function run(){
    assert.strictEqual(M.parse('phoneState',{value:'AVAILABLE'}).phoneState,2);
    assert.strictEqual(M.parse('phoneState',4).phoneState,4);
    assert.strictEqual(M.parse('phoneState',7).phoneState,null);
    const raw='<gprs><usefromsim enabled="false"/><apn>'+secret+'</apn></gprs>';
    const xml=sanitize('xml',raw,'gprs').value;
    const source=x=>m.setting('gprs','usefromsim',x);
    assert.strictEqual(source({xml}).value,'provisioning');
    assert.strictEqual(source({json:{usefromsim:{enabled:true}}}).value,'sim');
    assert.strictEqual(source({xml,json:{usefromsim:true}}).state,'conflict');
    assert.strictEqual(source({}).state,'missing');
    assert.strictEqual(source({map:{usefromsim:secret}}).state,'unrecognized');
    assert(!JSON.stringify(xml).includes(secret));
    const one={net:['192.0.2.0/24'],net6:['2001:db8::/32']};
    const two={net:['198.51.100.0/24','203.0.113.0/24'],net6:one.net6};
    const attempts=[];
    let profile=3;
    const c=new Collector({provisioningChannel:async cb=>({
        close(){},formats:{json:true},meta:async()=>null,
        filter:async names=>{
            if(names.includes('routing_table')){
                cb('json','routing_table',JSON.stringify(one));cb('json','dumm','{"http_response_timeout":60}');
            }
        },
        query:async list=>{
            attempts.push(list);
            if(list[0]==='routing_table'&&list.length===2){
                profile=2;return {errorInfo:0,value:[JSON.stringify(two),'{"http_response_timeout":10}']};
            }
            if(list[0]==='gprs/usefromsim')return {errorInfo:1};
            return {errorInfo:0,value:list.map(n=>n==='gprs.usefromsim'?'{"enabled":true}':
                n==='modem/ip_version'?'"ipv6only"':n==='prov/ota_reception_mode'?'joynr':'')};
        }
    })},()=>{},{windows:[5,5],limit:1000},()=>key,()=>({profile}));
    c.start();
    for(let i=0;i<100&&c.job;i++)await wait(15);
    assert(!c.job);const p=c.result.modem;
    assert.strictEqual(p.sourcePolicy.value,'sim');
    assert.strictEqual(p.ipPolicy.value,'ipv6only');
    assert.strictEqual(p.repeat.netContents,'different');
    assert.strictEqual(p.repeat.net6Contents,'same');
    assert.deepStrictEqual(p.repeat.dummChanges,['http_response_timeout']);
    assert.strictEqual(p.observations[0].profile,3);assert.strictEqual(p.repeat.profile,2);
    assert(!JSON.stringify([c.result,c.docs]).includes('192.0.2.'));
    assert(!JSON.stringify([c.result,c.docs]).includes(key));
    assert(!attempts.flat().some(s=>s.includes('apn')));
    const log={events:[],omitted:0};
    for(let i=0;i<35;i++)m.observe(log,{data:i%2,phoneState:2,imsi:secret},100+i);
    m.observe(log,{data:0,phoneState:2},200);
    assert.strictEqual(log.events.length,32);assert.strictEqual(log.omitted,3);
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atmlink-')),file=path.join(dir,'test.json');
    try{
        const t=new Timeline(file),v={home:'250002',code:'25002',line:1,profile:3};
        const traffic=(at,rx,tx)=>({at,bmw:{rx,tx,records:1}});
        t.compare(c.result.routes,v,1000,traffic(999,500,40));t.flush(1001,true);
        const next=new Timeline(file);
        const changed=Object.assign({},c.result.routes,{net:2,analysis:{net:{total:2},net6:{total:1}},dumm:{http_response_timeout:10}});
        const after=traffic(1999,500,172);
        const pair=next.compare(changed,v,2000,after);
        const link={line:1,home:v.home,plmn:v.code,at:2000,traffic:{after}};
        const compare=()=>m.report(log,link,c.result,pair,next.summary());
        const result=compare();
        assert.strictEqual(result.withinRead.state,'differentCounts');
        assert.strictEqual(result.withinRead.sameSourceAtEndpoints,false);
        assert.strictEqual(result.sincePrevious.changeContext,'sameSourceAtEndpoints');
        assert.strictEqual(result.sincePrevious.bmw.sentBytes,132);assert.strictEqual(result.sincePrevious.bmw.receivedBytes,0);
        next.observe(1500,{profile:3});next.observe(1600,{profile:2});
        assert.strictEqual(compare().sincePrevious.changeContext,'switchObserved');
        after.bmw.rx=0;assert.strictEqual(compare().sincePrevious.bmw.state,'notComparable');
        link.plmn='25001';assert.strictEqual(compare().sincePrevious.bmw,undefined);
        assert(!JSON.stringify(result).includes(secret));
        next.clear();
    }finally{if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(dir);}
    const trace={observations:[]};
    await m.probe({query:async()=>({errorInfo:0,value:[secret]})},()=>true,{},trace,key);
    assert(!JSON.stringify(trace).includes(secret));
    console.log('Modem: policies, MGU reads, repeat, source changes, privacy, traffic and persistence OK');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
