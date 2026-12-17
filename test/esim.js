'use strict';
const assert=require('assert');
const M=require('../apps/atm_link/model');
const J=require('../apps/atm_link/journal');
const model=new M.Model();
const manifest=require('../dist/atm_link/source/manifest.json');
const find=n=>model.list.find(s=>s.name===n);
const sel=find('SimProfileSelector'),proxy=find('EsimProxy'),phone=find('Telephone');
const now=12345678;
const view=(t=now,h={})=>model.view(t,0,h).esim;
for(const s of [sel,proxy,phone]){
    const p=manifest.proxies[s.iface];
    assert.deepStrictEqual(p.methods||[],[]);
    assert.deepStrictEqual(Object.keys(p.attributes).sort(),s.fields.slice().sort());
    assert(Object.values(p.attributes).every(v=>v==='rs'));
    assert(!p.attributes.eid&&!p.attributes.imei&&!p.attributes.msisdn);
}
assert.strictEqual(manifest.proxies[proxy.iface].instances,'EsimProxy_1');
assert.strictEqual(view().selector.state,'waiting');
assert.strictEqual(view(now,{[sel.key]:'failed'}).selector.state,'unavailable');
assert.strictEqual(view(now,{[proxy.key]:'offline'}).proxy.state,'offline');
for(const bad of [false,null,{},'x',[null],['foo'],Array.from({length:256},()=>({}))]){
    model.put(sel,'profiles',bad,now);
    assert.strictEqual(view().selector.state,'unknown');
    assert.strictEqual(view().selector.count,undefined);
}
model.put(sel,'profiles',{value:[]},now);
assert.strictEqual(view().selector.state,'empty');
assert.strictEqual(view().selector.count,0);
const privateValue='89999123456789123456';
const raw=[{iccid:privateValue,information:'PRIVATE',profileStatus:{name:'ENABLED'},lockStatus:false,
    currentPinRetries:3,currentPukRetries:10},{profileStatus:1,lockStatus:1,currentPinRetries:0,currentPukRetries:255}];
model.put(sel,'profiles',{profiles:{value:raw}},now);
model.put(phone,'nadInfo',{value:{nadInfoStructure:{imei:privateValue,imsi:privateValue,firmwareVersion:privateValue,
    smcc:'262',smnc:'01',manufacturerIdentification:'PRIVATE'}}},now);
for(const [field,v] of Object.entries({status:'ERROR_CONNECTIVITY',lockStatus:{lockReason:'PUK_LOCK'},
    dataEnabled:false,roamingEnabled:{value:'0'},telephonyEnabled:true,signalStrength:-98}))model.put(proxy,field,v,now);
const current=model.view(now,0),e=current.esim;
assert.strictEqual(e.selector.state,'ok');
assert.deepStrictEqual(e.selector.enabled,[1]);
assert.strictEqual(e.selector.count,2);
assert.deepStrictEqual(e.selector.profiles[1],{index:2,status:1,locked:true,pinRetries:0,pukRetries:null});
assert.strictEqual(e.selector.profiles[0].locked,false);
assert.strictEqual(e.proxy.status,4);
assert.strictEqual(e.proxy.roamingEnabled,false);
assert.strictEqual(e.proxy.lockStatus,3);
assert.strictEqual(e.proxy.signalStrength,-98);
assert.deepStrictEqual(e.modems[1].nadInfo,{smcc:'262',smnc:'01'});
assert.strictEqual(current.fields,0);
assert.strictEqual(current.counts.Telephone1,0);
assert.strictEqual(M.snapshot(current,now).esim,undefined);
const report=J.report(current,null,[],now);
assert.deepStrictEqual(report.esim,e);
assert(!/PRIVATE|89999123456789123456|imei|iccid|imsi|information/i.test(JSON.stringify([model.bins,report])));
assert.strictEqual(view(now+45001).selector.state,'stale');
assert.strictEqual(view(now+45001).selector.profiles,undefined);
model.put(sel,'profiles',[{profileStatus:99,lockStatus:'?'}],now);
assert.strictEqual(view().selector.state,'partial');
assert.strictEqual(view().selector.profiles[0].status,null);
assert.strictEqual(report.esim.selector.count,2);
model.drop(sel);
assert.strictEqual(view().selector.count,undefined);
assert.strictEqual(view().proxy.status,4);
model.reset();
assert.strictEqual(view().proxy.status,undefined);
console.log('eSIM: read-only manifest, privacy, typed values, no response, empty, stale and partial results OK');
