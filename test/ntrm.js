'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const {PassThrough}=require('stream');
const src=fs.readFileSync(path.resolve('dist/atm_link/source/javascript/ntrm.js'),'utf8');
let input,timer;
const env={module:{},require:k=>k==='crypto'?require(k):{createReadStream(file,options){
    assert.strictEqual(file,'/etc/oap/someip/someip-interfaces.json');
    assert.strictEqual(options.end,5512511);
    return input;
}},setTimeout:cb=>(timer=cb),clearTimeout:()=>{timer=null;}};
vm.runInNewContext(src,env);
const {Catalog}=env.module.exports;
async function check(bytes,state,reviewed,apn){
    input=new PassThrough();
    let done;
    const finish=new Promise(resolve=>{done=resolve;});
    const c=new Catalog(done);
    c.start();c.start();assert.strictEqual(c.state,'checking');
    if(state==='idle')c.cancel();
    else if(state==='timeout')timer();
    else if(bytes===null)input.destroy(Error('PRIVATE'));
    else if(Array.isArray(bytes)){input.write(bytes[0]);input.end(bytes[1]);}
    else input.end(bytes);
    const watchdog=setTimeout(()=>{throw Error("Catalog did not finish");},3000);
    await finish;clearTimeout(watchdog);
    if(apn||reviewed)assert.strictEqual(c.apnProbe,apn||'absent');
    const result=c.summary();
    assert.strictEqual(result.catalog.state,state);
    assert.strictEqual(c.review&&c.review.interfaces||undefined,reviewed);
    assert.strictEqual(result.direct,state==='matched'?'noKnownReader':'unverified');
    assert.strictEqual(result.cause,'unknown');
    assert.strictEqual(result.subscribed,false);
    assert(!JSON.stringify(result).includes('PRIVATE'));
    assert.strictEqual(timer,null);
    assert.strictEqual(c.job,null);
}
(async()=>{
    await check(null,'unavailable');
    await check(Buffer.alloc(0),'unavailable');
    await check(Buffer.from('PRIVATE NTRM REG PS 7'),'different');
    await check(Buffer.alloc(5512512),'different',undefined,'incomplete');
    await check(['{"getAccess','PointName":{}}'],'different',undefined,'nameSeen');
    await check('{"ATM.INFRASTRUCTURE.MobileNetworkInformation":{}}','different',undefined,'serviceSeen');
    await check('{"WLANAccessPoint":{}}','different',undefined,'noNameSeen');
    await check(Buffer.alloc(4851830),'different');
    await check(null,'idle');await check(null,'timeout');
    const J=require('../apps/atm_link/journal');
    for(let code=0;code<=4;code++){
        const r=J.report({counts:{},ps:3,cs:10},null,[],Date.now(),null,
            {state:'ok',info:{state:'ok',availability:255,matches:[{code:'B7F314',status:109}]}},
            null,{mguTrace:{state:'ok',code}},env.module.exports.summary('matched'));
        assert.strictEqual(r.ntrm.cause,'unknown');
        assert.strictEqual(r.registration.rejectCause.state,'notExposed');
        assert.strictEqual(r.registration.b7f314.state,'stored');
    }
    const local=process.env.MGU_SOMEIP_CATALOG;
    if(local){
        const raw=fs.readFileSync(local),db=JSON.parse(raw);
        const services=Object.entries(db.interfaces),types=db.datatypes;
        const service=name=>services.find(([key])=>key.endsWith('.'+name))[1];
        const ref=service('Telephone').fields.registerState.dataRef;
        const members=types[types[ref].members[0].dataRef].members;
        assert.deepStrictEqual(members.map(m=>m.name),['circuitSwitchedNetworkRegisterState','packetSwitchedNetworkRegisterState']);
        assert.strictEqual(types[service('ConnTeleSync').fields.registerState.dataRef].type,'enum');
        for(const name of ['LogFileUploadControl','LogAndTraceControl','DiagSysInfraLogTrace']){
            if(services.length===591&&name!=='DiagSysInfraLogTrace'){
                assert(!services.some(([key])=>key.endsWith('.'+name)));
                continue;
            }
            assert.deepStrictEqual(Object.keys(service(name).events),[]);
        }
        const candidates=[];
        for(const [key,item] of services){
            for(const section of ['fields','events','methods']){
                for(const [name,desc] of Object.entries(item[section])){
                    if(/ntrm|dlt|registrationdenied|regreject|rejectcause|registrationfail|logstream|logmessage|tracedata|traceevent/i.test(
                        key+' '+name+' '+JSON.stringify(desc)))candidates.push(key+'.'+name);
                }
            }
        }
        console.log('ID7 interface review:',services.length,Object.keys(types).length,'types. Candidates:',candidates);
        if(services.length===689&&Object.keys(types).length===7411&&src.includes(require('crypto').createHash('sha256').update(raw).digest('hex'))){
            assert.deepStrictEqual(candidates,[]);
            await check(raw,'matched',689);
        }else await check(raw,'different',src.includes(require('crypto').createHash('sha256').update(raw).digest('hex'))?services.length:undefined);
    }
    console.log('NTRM: catalog identity, limits, cancellation and trace/cause separation OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
