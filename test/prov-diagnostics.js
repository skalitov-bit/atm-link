'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),vm=require('vm'),Module=require('module');
const base=path.resolve('dist/atm_link/source/javascript');
const {Collector,sections}=require(path.join(base,'provisioning'));
const {sanitize}=require(path.join(base,'prov-format'));
const tick=()=>new Promise(r=>setImmediate(r));
async function discovery(kind){
    let built=0,closed=0,calls=0;
    const src=path.join(base,'kit/signals.js'),mod={exports:{}};
    const imports={fs:{readFileSync(f){
        assert(f.endsWith('_ProvisioningTelematicECU.json'));
        if(kind==='noConfig')throw Error('missing');
        return '{"serviceId":45212}';
    }},path,someip:{buildProxy:async(cfg,id)=>{
        built++;assert.strictEqual(id,'1');assert.strictEqual(cfg.serviceId,45212);
        const p={init:async()=>{if(kind==='error')throw Error('offline');},
            callMethod(){calls++;},shutdown(){closed++;}};
        if(kind==='notSeen'||kind==='available')p.isAvailable=()=>kind==='available';
        if(kind==='notify')p.subscribeToAvailability=cb=>cb(true);
        return p;
    }}};
    vm.runInNewContext(Module.wrap(fs.readFileSync(src,'utf8')),{setImmediate,setTimeout:setImmediate})(
        mod.exports,k=>imports[k],mod,src,path.dirname(src));
    const state=await mod.exports.telematicAvailability(()=>true);
    await tick();await tick();
    assert.strictEqual(state,kind==='notify'?'available':kind);
    assert.strictEqual(calls,0);assert.strictEqual(built,closed);
}
async function collect(scenario){
    const c=new Collector({telematicAvailability:async()=>'notSeen',provisioningChannel:async emit=>({
        close(){},formats:{xml:true,json:true,map:true},meta:async()=>null,
        filter:async names=>{
            if(!names.includes('prov')||scenario==='fallback')return;
            emit('xml','prov','<prov><ota_reception_mode>joynr</ota_reception_mode><url>PRIVATE</url></prov>');
            emit('json','prov',JSON.stringify({ota_reception_mode:scenario==='conflict'?'pinguin':'joynr'}));
            emit('xml','trigger_service','<trigger_service enabled="false" allowed="true" userLoginRequired="false" appStartType="autostart"/>');
            emit('map','trigger_service',new Map([['enabled','false'],['token','PRIVATE']]));
        },
        query:async names=>({errorInfo:0,value:names.map(k=>k==='prov.ota_reception_mode'?'"joynr"':'')})
    })},()=>{},{limit:1000,windows:[1,1]});
    c.start();while(c.job)await new Promise(r=>setTimeout(r,5));
    const r=c.result,d=r.diagnostics,m=d.prov.ota_reception_mode;
    assert.deepStrictEqual(r.groups.map(x=>x.count),[40,13]);
    assert.strictEqual(Object.keys(r.sections).length,53);
    assert.strictEqual(d.ProvisioningTelematicECU.state,'notSeen');
    assert.strictEqual(m.value,scenario==='conflict'?null:'joynr');
    assert(!JSON.stringify([r,c.docs]).includes('PRIVATE'));
    if(scenario==='fallback'){
        assert.strictEqual(d.counts.empty,53);assert.strictEqual(r.received,0);
        assert.deepStrictEqual(m.sources,['query']);assert.strictEqual(r.modeRead.attempts.length,2);
    }else{
        assert.strictEqual(m.state,scenario==='conflict'?'conflict':'received');
        assert.deepStrictEqual(m.sources,['xml','json']);
        assert.strictEqual(d.trigger_service.enabled.value,false);
        assert.strictEqual(d.trigger_service.allowed.value,true);
        assert.strictEqual(d.trigger_service.userLoginRequired.value,false);
        assert.strictEqual(d.trigger_service.appStartType.value,'autostart');
        assert.strictEqual(d.formatsBySection.prov.map,'noEvent');
        assert.strictEqual(JSON.parse(c.docs.details).formats.trigger_service.map.enabled,'false');
    }
}
async function main(){
    assert(sections.includes('oap-cdc-2018'));
    for(const k of ['available','notify','notSeen','unknown','noConfig','error'])await discovery(k);
    for(const k of ['match','conflict','fallback'])await collect(k);
    const v=sanitize('json',{userLoginRequired:'PRIVATE',appStartType:'PRIVATE'},'trigger_service');
    assert.strictEqual(v.hidden,2);
    console.log('MGU diagnostics: service discovery only, fallback, conflict, Map, XML attributes and privacy OK');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
