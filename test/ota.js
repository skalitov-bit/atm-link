'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),vm=require('vm'),Module=require('module'),os=require('os');
const src=path.resolve('dist/atm_link/source/javascript');
const {Ota,gate}=require(path.join(src,'ota'));
const inputs={updateStartable:true,isTestOTA:false,provisioningUpdateState:1};
const first='20210120-0900-9999-9999-00007',next='20210120-0900-9999-9999-00008';
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'atmlink-ota-'));
let clock=1782000000000;
const real=Date.now;
const tick=()=>new Promise(r=>setImmediate(r));
const wait=async cond=>{for(let i=0;i<200&&!cond();i++)await new Promise(r=>setTimeout(r,10));assert(cond());};
function fixture(){
    const log=[],reads=[],file=path.join(folder,String(clock+=200000));
    const stub={status:{...inputs},log,reads,closed:0,available:true,write:'idle'};
    const proxy=target=>async dispatch=>{
        if(stub.defer)await stub.defer;
        if(!dispatch())throw Error('inactive');
        log.push(target);if(stub.fail)throw Error('timeout');
    };
    const watch={readOtaGate:async()=>stub.status,requestUserUpdate:proxy('MGU')};
    const signals={openTelematicUpdate:async()=>stub.available?{requestUserUpdate:proxy('ATM2'),close(){stub.closed++;}}:'notSeen'};
    class MockPair{
        constructor(s,c){this.done=c;}
        start(){
            reads.push('pair');
            this.result={finishedAt:clock,d0ce:{smcc:'250',currentProvId:stub.id||first},d0d3:{writeState:stub.write},
                mgu:{currentProvId:stub.mgu||first,otaID:first}};
            this.done();return true;
        }
    }
    stub.make=()=>new Ota(signals,()=>watch,()=>{},file,MockPair);
    stub.o=stub.make();return stub;
}
async function adapter(){
    const calls=[],status={...inputs},file=path.join(src,'kit/signals.js'),mod={exports:{}};
    const someip={buildProxy:async cfg=>({
        init:async()=>{},isAvailable:()=>true,getValue:async key=>status[key],
        callMethod:async(name,value)=>calls.push([cfg.serviceId,name,value.cause,Object.keys(value).length])
    })};
    const imports={fs:{readFileSync:f=>JSON.stringify({serviceId:f.endsWith('_ProvisioningTelematicECU.json')?45212:45152})},path,someip};
    vm.runInNewContext(Module.wrap(fs.readFileSync(file,'utf8')),{setImmediate,setTimeout})(mod.exports,k=>imports[k],mod,file,path.dirname(file));
    const a=await mod.exports.openTelematicUpdate(()=>true);
    const b=await mod.exports.watch('de.bmw.infotainment.telematic.provisioning.Provisioning','1',{});
    assert.strictEqual(gate(await b.readOtaGate(()=>true)).update,1);
    assert.deepStrictEqual(calls,[]);
    await assert.rejects(a.requestUserUpdate(()=>false));
    await a.requestUserUpdate(()=>true);
    a.close();await assert.rejects(a.requestUserUpdate(()=>true));
    await b.requestUserUpdate(()=>true);
    assert.deepStrictEqual(calls,[[45212,'updateProvisioning',0,1],[45152,'updateProvisioning',0,1]]);
}
async function test(){
    Date.now=()=>clock;
    for(const [k,v,reason] of [['updateStartable',false,'disabled'],['isTestOTA',true,'testMode'],
        ['provisioningUpdateState',2,'active'],['provisioningUpdateState',0,'noStatus'],['updateStartable',null,'noStatus']]){
        const s=fixture();s.status[k]=v;await s.o.prepare();
        assert.strictEqual(s.o.result.reason,reason);assert(!s.log.length);
    }
    const blocked=fixture();blocked.available=false;await blocked.o.prepare();
    assert.strictEqual(blocked.o.result.reason,'unavailable');assert.deepStrictEqual(blocked.log,[]);
    const conflict=fixture();conflict.write='active';await conflict.o.prepare();
    assert.strictEqual(conflict.o.result.reason,'active');
    const changed=fixture();await changed.o.prepare();changed.status.updateStartable=false;clock+=1500;
    await changed.o.confirm();assert(!changed.log.length);assert.strictEqual(changed.o.result.reason,'disabled');
    const expired=fixture();await expired.o.prepare();clock+=16000;await expired.o.confirm();
    assert(!expired.log.length);assert.strictEqual(expired.o.result.reason,'expired');
    const flip=fixture();await flip.o.prepare();flip.o.select();clock+=1500;await flip.o.confirm();
    assert(!flip.log.length);assert.strictEqual(flip.closed,1);
    const stop=fixture();let done;
    stop.defer=new Promise(r=>{done=r;});await stop.o.prepare();clock+=1500;
    const pending=stop.o.confirm();await tick();stop.o.leave();done();await pending;assert(!stop.log.length);
    const s=fixture();await s.o.prepare();assert.strictEqual(s.o.result.phase,'confirm');
    assert.strictEqual(s.o.result.before.smcc,'250');await s.o.confirm();assert(!s.log.length);
    clock+=1200;await Promise.all([s.o.confirm(),s.o.confirm()]);assert.deepStrictEqual(s.log,['ATM2']);
    assert.strictEqual(s.closed,1);assert.strictEqual(s.o.result.phase,'monitor');
    s.o.observe(2);s.o.observe(4);s.id=next;clock+=10500;s.o.tick(clock);await tick();
    assert.strictEqual(s.o.report().lastRequest.atmChange,'changed');assert.strictEqual(s.o.report().lastRequest.mguChange,'same');
    const again=s.make();await again.prepare();assert.strictEqual(again.result.reason,'cooldown');
    const m=fixture();m.o.select();m.status.provisioningUpdateState=4;await m.o.prepare();
    clock+=1200;await m.o.confirm();m.o.observe(4);clock+=40000;m.o.tick(clock);
    assert.strictEqual(m.o.result.phase,'monitor');assert(!m.o.result.terminal);
    m.mgu=next;clock+=81000;m.o.tick(clock);await tick();
    assert.deepStrictEqual(m.log,['MGU']);assert.strictEqual(m.o.report().lastRequest.atmChange,'same');
    assert.strictEqual(m.o.report().lastRequest.mguChange,'changed');
    const a=fixture();a.fail=true;await a.o.prepare();clock+=1200;await a.o.confirm();
    assert.strictEqual(a.o.result.rpc,'unknown');a.status.provisioningUpdateState=2;
    clock+=120000;a.o.tick(clock);await tick();assert.strictEqual(a.reads.length,1);
    assert.strictEqual(a.o.result.reason,'stillActive');assert.strictEqual(a.log.length,1);
    Date.now=real;await adapter();
    // Exercise D0D3/D0CE with the production pair reader. No car or network is used.
    const reads=[],vin='TESTCAR1234567890';
    const signals={atmStatusChannel:async(fn,online)=>{
        online(true);
        return {close(){},read(k){
            reads.push(k);
            const data=k==='d0ce'?Buffer.concat([Buffer.from('62d0ce','hex'),
                Buffer.from(vin+first+'250002ATM02\0HW\0SW\0TEST\0EID\0ICCID\0IMEI\0SERIAL\0'),Buffer.from([255])]):
                Buffer.concat([Buffer.from('62d0d3','hex'),Buffer.from(vin+' '.repeat(29)),Buffer.from([0])]);
            const h=Buffer.from([240,242,113,0,0,0,97,0,0]);h.writeUInt16BE(data.length,7);
            fn({udsResponse:Buffer.concat([h,data])});
        }};
    }};
    const watch={readOtaGate:async()=>inputs,requestUserUpdate:()=>assert.fail('preflight must not send')};
    const o=new Ota(signals,()=>watch,()=>{},path.join(folder,'real'));
    o.select();await o.prepare();await wait(()=>o.result.phase!=='checking');
    assert.strictEqual(o.result.phase,'confirm');assert.strictEqual(o.result.before.atm,first);
    assert.deepStrictEqual(reads,['d0d3','d0ce']);assert(!JSON.stringify(o.result).includes(vin));o.leave();
    const buttons={},requests=[],alerts=[];
    let visibility;
    const {Canvas}=require('../kit/runtime/canvas');
    const app=require(path.join(src,'controller')).start({
        dataDir:folder,canvas:(w,h)=>new Canvas(w,h),log:{warn:s=>alerts.push(s)},
        ui:{onVisible:f=>{visibility=f;},isVisible:()=>false,onClick:(k,f)=>buttons[k]=f,image(){}},
        signals:{...signals,openTelematicUpdate:async()=>'notSeen',watch:async iface=>iface.endsWith('.Provisioning')?
            {readOtaGate:async()=>inputs,requestUserUpdate:async dispatch=>{if(dispatch())requests.push('MGU');}}:{}}
    });
    try{
        visibility('MAIN',true);await tick();
        buttons.PAGE();buttons.PAGE();buttons.PAGE();assert.strictEqual(app.state().page,20);
        buttons.SAVE();await wait(()=>app.state().ota.result.phase==='blocked');
        assert.strictEqual(app.state().ota.result.reason,'unavailable');
        buttons.LINE();buttons.SAVE();await wait(()=>app.state().ota.result.phase==='confirm');
        visibility('MAIN',false);visibility('MAIN',true);assert(!requests.length);
        assert.strictEqual(app.state().ota.result.reason,'cancelled');
        buttons.SAVE();await wait(()=>app.state().ota.result.phase==='confirm');
        await new Promise(r=>setTimeout(r,1100));buttons.SAVE();buttons.SAVE();
        await tick();assert.deepStrictEqual(requests,['MGU']);
        buttons.PAGE();assert.strictEqual(app.state().ota.result.reason,'observationStopped');
        assert.strictEqual(app.state().page,21);
        assert.strictEqual(app.state().otaHistory.requests.length,1);
        assert.strictEqual(app.state().otaHistory.requests[0].target,'MGU');
        buttons.LINE();buttons.SAVE();assert.deepStrictEqual(requests,['MGU']);
        buttons.REMOVE();assert.strictEqual(app.state().otaHistory.requests.length,1);
        buttons.REMOVE();assert.strictEqual(app.state().otaHistory.requests.length,0);
        buttons.PAGE();assert.strictEqual(app.state().page,1);
        assert.deepStrictEqual(alerts,[]);
    }finally{visibility('MAIN',false);}
    console.log('OTA: both services, manual consent, no fallback, stale state, cancellation, gate, ID comparison, cooldown and DIDs OK');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
    Date.now=real;
    for(const file of fs.readdirSync(folder))fs.unlinkSync(path.join(folder,file));
    fs.rmdirSync(folder);
});
