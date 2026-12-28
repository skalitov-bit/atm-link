'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert'),vm=require('vm'),Module=require('module');
const base=path.resolve('dist/atm_link/source/javascript');
const {History}=require(path.join(base,'ota-history'));
const file=path.join(base,'kit/signals.js');
const decl={name:'egressInterfaceName',dataRef:'Utf8D'};
async function get(outputs,value){
    const api={exports:{}};
    const cfg={serviceId:45212,methods:{updateProvisioning:{methodId:1,outputs}}};
    const imports={fs:{readFileSync:()=>JSON.stringify(cfg)},path,someip:{buildProxy:async()=>({
        init:async()=>{},isAvailable:()=>true,callMethod:async name=>{
            assert.strictEqual(name,'updateProvisioning');return value;
        }})}};
    vm.runInNewContext(Module.wrap(fs.readFileSync(file,'utf8')),{setImmediate,setTimeout})(
        api.exports,k=>imports[k],api,file,path.dirname(file));
    const s=await api.exports.openTelematicUpdate(()=>true);
    try{return await s.requestUserUpdate(()=>true);}finally{s.close();}
}
function request(h,i,receipt,rpc='returned'){
    const r={target:'ATM2',serviceId:45212,sentAt:1000+100*i,rpc:'calling'};
    const row=h.begin(r);
    r.rpc=rpc;h.update(row,r,receipt);
    r.atmChange='same';r.finishedAt=r.sentAt+90;h.update(row,r);
    return h.report().requests.slice(-1)[0].interface;
}
async function run(){
    const c={state:'matched',review:{interfaces:689}},h=new History(c);
    // Real ID7 signature. No network name may be recovered from unrelated data.
    for(const value of [undefined,null,{},[],true,{transferId:3,interfaceName:'wlan0'},
        {egressInterfaceName:'wlan0'},{responseHeader:[{name:'PRIVATE',value:'vlan77'}]},
        {network:{localAddress:'192.0.2.1'}},{transferStatus:'ACTIVE',route:'wlan0'}]){
        const record=await get([],value);
        const info=request(h,1,record);
        assert.strictEqual(info.confirmed,false);assert.strictEqual(info.name,null);
        assert(!/PRIVATE|wlan0|vlan77|192\.0\.2/.test(JSON.stringify([record,h.report()])));
    }
    const nx=new History({state:'different'});
    // Synthetic extension for a direct, explicitly typed method response only.
    // No reviewed BMW catalog advertises this extension.
    const direct=await get([decl],{egressInterfaceName:'wlan0'});
    assert.strictEqual(request(nx,2,direct).name,'wlan0');
    assert.strictEqual(request(h,3,direct).reason,'contractMismatch');
    assert.strictEqual(request(nx,4,direct,'unknown').reason,'noReply');
    for(const [fields,response] of [
        [[],{egressInterfaceName:'vlan77'}],[[{...decl,dimension:1}],{egressInterfaceName:'wlan0'}],
        [[decl],{egressInterfaceName:'secret-PRIVATE'}],[[decl],{interfaceName:'wlan0'}],
        [[decl],{egressInterfaceName:'wlan0',other:'PRIVATE'}],[[decl],{egressInterfaceName:['wlan0']}],
        [[{...decl,dataRef:'Byte'}],{egressInterfaceName:'wlan0'}]]){
        assert.strictEqual(request(nx,5,await get(fields,response)).name,null);
    }
    assert(!JSON.stringify(nx.report()).includes('PRIVATE'));
    const delayed={state:'checking'},late=new History(delayed);
    request(late,1,direct);
    delayed.review={interfaces:591};assert.strictEqual(late.report().requests[0].interface.name,null);
    const limited=new History(c);
    for(let i=0;i<30;i++)request(limited,i,{shape:'empty',outputCount:0});
    const snapshot=limited.report();
    assert.strictEqual(snapshot.requests.length,24);
    assert.strictEqual(snapshot.omitted,6);
    assert.strictEqual(snapshot.requests[0].number,7);
    snapshot.requests[0].interface.name='PRIVATE';
    assert.strictEqual(limited.report().requests[0].interface.name,null);
    limited.clear();assert.deepStrictEqual(limited.report().requests,[]);
    console.log('OTA history: direct-only method evidence, empty outputs, stale catalog, wrong types, metadata isolation and record limit OK');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
