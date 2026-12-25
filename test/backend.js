'use strict';
const assert=require('assert'),B=require('../apps/atm_link/backend'),C=require('../apps/atm_link/connectivity');
const {sanitize}=require('../apps/atm_link/prov-format');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function run(){
    const reply={AppErrorType:256,handleOut:1,STAT_CERTIFICATE_COUNT_WERT:6,STAT_DETAILED_STATUS_DATA:'private'};
    B.checks.forEach((name,i)=>reply['STAT_'+name]=i%2?B.codes[i]:i);
    const ok=B.status(reply,1);
    assert.deepStrictEqual(Object.values(ok.checks),[0,1,2,3,4]);assert.strictEqual(ok.state,'ok');
    assert.strictEqual(B.status(reply,2).state,'format');
    assert.deepStrictEqual(B.status({handleOut:1,AppErrorType:'DF_E_CONDITIONS_NOT_CORRECT'},1),{state:'rejected',code:258});
    assert.strictEqual(B.status({handleOut:1,AppErrorType:256,STAT_CERTIFICATES:255},1).state,'partial');
    let called=0,stopped=0,send;
    const watch=async(iface,instance,cb,log,opts)=>{
        if(iface.endsWith('.DUMM')){
            send=opts.outcome;
            return {listening:true,shutdown(){stopped++;}};
        }
        return {available:true,readCertificateStatus:async h=>{called++;return {...reply,handleOut:h};},shutdown(){stopped++;}};
    };
    const obs=B.observe({watch},false);
    await sleep(20);
    assert(!obs.pending());
    send(0,'TIMEOUT');send(403,4);send(699,0);
    const data=obs.close();send(200,0);obs.close();
    assert.strictEqual(data.http.total,2);assert.strictEqual(data.http.invalid,1);assert.strictEqual(data.http.classes[4],1);
    assert.strictEqual(data.http.errors.TIMEOUT,1);assert.strictEqual(stopped,2);
    assert(!JSON.stringify(data).includes('private'));
    assert.strictEqual(data.certificateCheck.state,'ok');assert.strictEqual(data.dns.state,'notRequested');
    const cancel=B.observe({watch},false);
    cancel.close();await sleep(5);assert.strictEqual(called,1);
    const fail=B.observe({watch:async()=>{throw Error('private');}},false);
    await sleep(5);assert.strictEqual(fail.close().certificateCheck.state,'unavailable');
    const lookup=fn=>new Promise(done=>B.resolve(done,fn,20));
    const dns=await lookup((host,opt,cb)=>{
        assert.strictEqual(host,'www.bmw.com');assert(opt.all);cb(null,[{family:6,address:'2001:db8::1'}]);
    });
    assert.strictEqual(dns.state,'resolved');assert(dns.ipv6&&!dns.ipv4);assert(!JSON.stringify(dns).includes('db8'));
    assert.strictEqual((await lookup(()=>{})).state,'timeout');
    assert.strictEqual((await lookup((h,o,cb)=>cb({code:'private'}))).error,'other');
    assert.strictEqual((await lookup(()=>{throw Error();})).state,'unsupported');
    const n=sanitize('json',{necema:{hub:'North America',root_cname:'VehicleBackend-Root-NA-CA1',hub_cert_url:'https://private/path'}},'necema');
    assert.deepStrictEqual(n.hints,{hub:'North America',rootRegion:'NA',hub_cert_url:'https'});assert(!JSON.stringify(n).includes('private'));
    const xml=sanitize('xml','<necema><hub>EMEA_RoW</hub></necema>','necema');
    assert.strictEqual(B.merge({necema:{json:n.hints,xml:xml.hints}}).necema.hub,'conflict');
    assert.strictEqual(B.hints('modem',{ip_version:'IPv6Only'}).ipVersion,'ipv6only');
    assert.strictEqual(B.hints('dns',{a:['192.0.2.1','::1']}).literalIPv6,true);
    assert.strictEqual(B.hints('routing_table',{net:['0.0.0.0/0']}).netDefault,'explicit');
    const addrs=C.addresses(['fe80::a','fd12::7','::1','::ffff:192.0.2.1'].map(iPAddress=>({iPAddress})));
    assert.deepStrictEqual(addrs.v6Scope,{linkLocal:1,uniqueLocal:1,loopback:1,mapped:1,other:0});
    const v={line:1,home:'250002',backendCerts:false},now=100000000;
    const row={...v,update:3,at:now-3600000};
    const invalid=[{...row,at:now-86400001},{...row,line:2},{...row,home:'310170'},{...row,at:now+1}];
    assert(!B.history(invalid,v,now).failureSeen);
    const b=B.summary(data,v,{},[row,row,{...row,at:row.at+1,update:1}],now);
    assert.strictEqual(b.updates.lastFailure.at,row.at);assert.strictEqual(b.updates.observations.length,2);
    assert.strictEqual(b.necema.validType1BindingsPresent,null);assert.strictEqual(b.necema.validBackendCertificatesPresent,false);
    const link=C.analyze(v,{}, {},{network:{state:'ok',records:[{cdReason:7,record:1},{cdReason:2,record:2}]}},[],now);
    const s=B.summary(data,v,{},[],now,link);
    assert.deepStrictEqual(s.atm2.httpAndSslRecords.map(x=>x.reason),['ssl']);
    assert.strictEqual(s.coverage.tls,'unverified');
    assert.strictEqual(C.analyze(v,{},{},{dtc:{state:'ok',matches:[]}},[],now).backend.snapshotReason,'noMatchingDtc');
    console.log('Backend checks OK');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
