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
const imports={fs:{readFileSync(){return config;}},path:path,someip:{buildProxy:async (cfg,instance)=>{assert(['1','Inst1'].includes(instance));return mock;}}};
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
    mock.callMethod=(name,args)=>{assert.strictEqual(name,'StatusCertificateManagementReadoutStatus');assert.strictEqual(args.handleIn,9);return {handleOut:9};};
    const c=await mod.exports.watch('de.bmw.infotainment.systemfunctions.diagnostics.job.Security.DiagcertificateManagement','Inst1',{},null,{active:()=>true});
    assert.strictEqual((await c.readCertificateStatus(9,()=>true)).handleOut,9);
    await assert.rejects(c.readCertificateStatus(9,()=>false));
    let routeRead,nativeCalls=0;
    mock.callMethod=(name,args,ms)=>{
        assert.strictEqual(name,'getValueJSON');assert.strictEqual(ms,1800);
        assert.strictEqual(JSON.stringify(args),JSON.stringify({expression:['routing_table','dumm']}));
        nativeCalls++;return {errorInfo:0,value:['{}','{}']};
    };
    const provisioning=await mod.exports.watch(m.services.Provisioning.iface,'1',{},null,
        {active:()=>true,routeReader:f=>{routeRead=f;}});
    assert.strictEqual(routeRead,provisioning.readRouteSnapshot);
    assert.strictEqual((await routeRead(()=>true)).errorInfo,0);
    assert.strictEqual(await routeRead(()=>false),null);
    assert.strictEqual(nativeCalls,1);
    const received=[];
    const d=await mod.exports.watch('de.bmw.infotainment.telematic.dumm.DUMM','1',{},null,{active:()=>active,outcome:(...args)=>received.push(args)});
    assert(d.listening);
    events.transferFinished({responseParameter:{httpResponseCode:503,errorCode:4,downloadedBytes:120,uploadedBytes:77,header:'private'}});
    events.transferFinished('private','private',{httpResponseCode:200,errorCode:0});
    active=false;events.transferFinished([0,0,{httpResponseCode:201,errorCode:0}]);
    assert.deepStrictEqual(received,[[503,4,120,77],[200,0,undefined,undefined]]);
    online=true;
    const settingsChannel=await mod.exports.provisioningChannel(()=>{},()=>true);
    let scalarCalls=0;
    mock.callMethod=async(name,args)=>{
        assert.strictEqual(name,'getValue');
        assert.strictEqual(args.expression,'gprs.apn');scalarCalls++;
        return {errorInfo:0,value:'apn.invalid'};
    };
    assert.strictEqual((await settingsChannel.networkSetting('gprs.apn')).value,'apn.invalid');
    await assert.rejects(settingsChannel.networkSetting('unrelated'));
    assert.strictEqual(scalarCalls,1);settingsChannel.close();
    const beforeCert=mock.getValue;
    let reads=0;
    mock.getValue=async f=>{reads++;assert.strictEqual(f,'allCertificates');return [{validTo:7}];};
    assert.strictEqual(await mod.exports.certificateDates(()=>true,rows=>rows[0].validTo),7);
    await mod.exports.certificateDates(()=>false,()=>{throw Error('inactive');});
    assert.strictEqual(reads,1);
    mock.getValue=beforeCert;
    console.log('Mock SOME/IP OK: fetch, notification, visibility, loss, return');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
