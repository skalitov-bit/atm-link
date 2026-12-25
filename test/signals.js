'use strict';
// Exercise the shipped adapter with a simulated field service only.
const assert=require('assert'), fs=require('fs'), path=require('path'), Module=require('module');
const src=path.resolve('dist/atm_link/source/javascript');
const m=require(path.join(src,'model'));
const getPath=path.join(src,'kit','signals.js');
const vm=require('vm');
let active=true, online=true, calls=0, callbacks=0;
const service=m.services.Telephone;
const fields={};service.fields.forEach(k=>fields[k]={getter:{}});
const config=JSON.stringify({fields:fields});
const events={};let connection=null;
const mock={
    init: async()=>{},
    subscribeToAvailability(fn){connection=fn;},
    subscribe(o){events[o.name]=o.onReceive;},
    isAvailable(){return online;},
    getValue: async f=>{
        calls++;
        if(f==='lockState')return 0;
        if(f==='registerState')return {value:{registerStateStructure:{circuitSwitchedNetworkRegisterState:1,packetSwitchedNetworkRegisterState:3}}};
        if(f==='signalQuality')return {value:{signalQualityStructure:{netCode:'25001',receivedSignalStrength:19}}};
        return {currentNetworkOperatorStructure:{accessTechnology:'E_UTRAN'}};
    }
};
const imports={fs:{readFileSync(){return config;}},path:path,someip:{buildProxy:async (cfg,instance)=>{assert.strictEqual(instance,'1');return mock;}}};
const mod={exports:{}};
vm.runInNewContext(Module.wrap(fs.readFileSync(getPath,'utf8')),{setImmediate:setImmediate,console:console})(mod.exports,k=>imports[k],mod,getPath,path.dirname(getPath));
const model=new m.Model(), s=model.list[0], tick=()=>new Promise(r=>setTimeout(r,65));
const handlers={};
Object.keys(fields).forEach(f=>handlers[f]=v=>{callbacks++;model.put(s,f,v,10);});
async function run(){
    const sub=await mod.exports.watch(service.iface,'1',handlers,null,{active:()=>active,availability:on=>{if(!on)model.drop(s);}});
    assert(!sub.error);await tick();
    assert.strictEqual(calls,5);assert.strictEqual(callbacks,5);
    assert.strictEqual(model.view(10,1).ps,3);
    events.registerState({registerStateStructure:{packetSwitchedNetworkRegisterState:4}});
    assert.strictEqual(model.view(10,1).ps,4);
    const original=mock.getValue;
    let pending;
    mock.getValue=f=>f==='registerState'?new Promise(resolve=>{pending=resolve;}):Promise.reject(Error('skip'));
    sub.refresh();await tick();
    events.registerState({packetSwitchedNetworkRegisterState:1});
    pending({packetSwitchedNetworkRegisterState:3});await tick();
    assert.strictEqual(model.view(10,1).ps,1);
    mock.getValue=original;
    active=false;sub.invalidate();sub.refresh();await tick();assert.strictEqual(calls,5);
    active=true;online=false;connection(false);sub.refresh();await tick();
    assert.strictEqual(model.view(10,1).fields,0);assert.strictEqual(calls,5);
    online=true;connection(true);await tick();assert.strictEqual(calls,10);
    assert.strictEqual(model.view(10,1).rat,7);
    let countReads=0;
    mock.callMethod=(name,args)=>{assert.strictEqual(name,'getTransferCount');assert.strictEqual(Object.keys(args).length,0);countReads++;return {transferCounts:[]};};
    const channel=await mod.exports.watch(m.services.ACM.iface,'1',{},null,{active:()=>true});
    assert.strictEqual((await channel.transferCounts(()=>true)).transferCounts.length,0);
    await assert.rejects(channel.transferCounts(()=>false));assert.strictEqual(countReads,1);
    console.log('Mock SOME/IP OK: fetch, notification, visibility, loss, return');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
