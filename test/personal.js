'use strict';
const assert=require('assert'),http=require('http'),events=require('events');
const {spawnSync}=require('child_process');
const base='../dist/atm_link/source/javascript/';
const {Collector}=require(base+'provisioning');
const {Personal}=require(base+'personal');
const {Share,prepare}=require(base+'share');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function get(url){
    return new Promise((ok,fail)=>http.get(url,r=>{
        const parts=[];r.on('data',x=>parts.push(x));
        r.on('end',()=>ok({status:r.statusCode,headers:r.headers,data:Buffer.concat(parts)}));
    }).on('error',fail));
}
async function run(){
    const x='<necema><hub_cert_url>https://cert.example.invalid/hub?a=1&amp;b=2</hub_cert_url></necema>';
    const endpoint='https://bocs.example.invalid/service';
    const personal=new Personal();
    const c=new Collector({provisioningChannel:async emit=>({
        networkSetting:async key=>({errorInfo:0,value:key==='dns.nameserver'?'2001:db8::1 192.0.2.1':key==='gprs/apn'?'test.example.invalid':''}),
        formats:{},close(){},meta:async()=>null,filter:async names=>{
            if(!names.includes('necema'))return;
            emit('xml','necema',x);
            emit('json','necema',JSON.stringify({bocs_url:endpoint,hub:'North America',root_cname:'test-root'}));
            emit('map','necema',new Map([['hub','North America']]));
            emit('json','prov','{"url":"","ota_reception_mode":"joynr"}');
            emit('xml','main_app','<!DOCTYPE x><x>bad</x>');
            emit('json','dns','x'.repeat(65537));
        },query:async names=>({errorInfo:0,value:names.map(n=>n==='dumm'?'{"proxy_cfg_url":"https://proxy.example.invalid"}':'')})
    })},()=>{},{limit:1000,windows:[1,1]});
    c.start(personal);
    for(let i=0;i<200&&c.job;i++)await pause(10);
    assert(!c.job);
    const report={utc:new Date().toISOString(),history:[],provisioning:c.result,simEvidence:{},connectivity:{}};
    const safe=prepare(report,c.docs),full=personal.build(report);
    assert(safe.archive&&full.archive&&full.privateData&&!safe.privateData);
    assert(!JSON.stringify([report,c.docs]).includes('example.invalid'));
    assert(c.result.redacted>0);
    const j=JSON.parse(full.body);
    assert.deepStrictEqual(j.connectivity.internet.configuredValues,{apn:'test.example.invalid',nameserver:['2001:db8::1','192.0.2.1']});
    assert.strictEqual(c.result.networkSettings.apn,'received');
    assert(!safe.body.includes('2001:db8::1')&&!safe.body.includes('test.example.invalid'));
    assert.strictEqual(j.mguProvisioning.xmlText.necema,x);
    assert.strictEqual(j.mguProvisioning.formats.necema.json.bocs_url,endpoint);
    assert.strictEqual(j.mguProvisioning.formats.necema.map.hub,'North America');
    assert.strictEqual(j.mguProvisioning.formats.dumm.query.proxy_cfg_url,'https://proxy.example.invalid');
    assert.strictEqual(j.mguProvisioning.formats.prov.json.url,'');
    assert(!j.mguProvisioning.formats.main_app&&!j.mguProvisioning.formats.dns);
    assert(j.privateData&&!j.provisioning.filtered&&j.provisioning.redacted===0);
    assert(!full.body.includes('[redacted]'));
    const s=new Share({port:0,network:()=>({iface:'test',address:'127.0.0.1'}),
        lease:async()=>Object.assign(new events.EventEmitter(),{destroy(){}})});
    try{
        let stale;
        for(const payload of [full,safe]){
            await s.open(report,null,payload);
            for(let i=0;i<80&&!s.url;i++)await pause(10);
            assert(s.url&&s.status==='ready');
            const local=payload===full;
            if(stale)assert.strictEqual((await get('http://'+s.host+stale+'report.zip')).status,404);
            stale=s.prefix;
            assert.strictEqual(s.expires-Date.now()<=120000,local);
            const html=(await get(s.url)).data.toString();
            assert(!html.includes('example.invalid'));
            assert.strictEqual(html.includes('VIN'),local);
            const out=await get(s.url+'report.zip');
            assert.strictEqual(out.status,200);
            assert.strictEqual(out.headers['content-disposition'].includes('PRIVATE'),local);
            assert.strictEqual(out.headers['cache-control'],'no-store');
            assert(out.data.equals(payload.archive));
            assert.strictEqual((await get(s.url+'report.json')).data.toString(),payload.body);
            const verify=spawnSync(process.env.PYTHON||'python',['-c',[
                'import json,sys,zipfile,io,xml.etree.ElementTree as ET',
                'z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))',
                'assert not z.testzip()',
                'd=json.loads(z.read("diagnostics.json"))',
                'x=ET.fromstring(z.read("provisioning.xml"))',
                'm=json.loads(z.read("mgu-provisioning.json"))',
                'v=json.loads(z.read("provisioning.json"))["sections"]["necema"]["data"]',
                'if d.get("privateData"):',
                ' assert m==d["mguProvisioning"] and x.attrib["filtered"]=="false"',
                ' assert "cert.example.invalid" in "".join(x.itertext()) and "bocs.example.invalid" in v["bocs_url"]',
                'else:',
                ' assert not any(b"example.invalid" in z.read(n) for n in z.namelist())',
                ' assert v["bocs_url"]=="[redacted]" and x.attrib["filtered"]=="true"'
            ].join('\n')],{input:out.data});
            assert.strictEqual(verify.status,0,String(verify.stderr||verify.error));
        }
    }finally{s.close();}
    const big=new Personal();
    for(let i=0;i<20;i++)big.section('test'+i,'json','x'.repeat(60000));
    assert.deepStrictEqual(big.build(report),{error:'size'});
    console.log('Private and filtered ZIP, JSON, original XML, query, Map, limits and local transfer OK');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
