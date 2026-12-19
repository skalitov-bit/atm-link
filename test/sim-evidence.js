'use strict';
const assert=require('assert');
const {Model}=require('../apps/atm_link/model');
const E=require('../apps/atm_link/sim-evidence');
const P=require('../apps/atm_link/atm-provisioning');
const D=require('../apps/atm_link/d26e');
const J=require('../apps/atm_link/journal');
const now=12345000, sub='310170987654321', ru='250029876543210', card='8912345678901234567', second='8976543212345678901';
const record=(status,s,c)=>Buffer.concat([Buffer.from('slot\0'),Buffer.from([status]),Buffer.from(c+'\0'+s+'\0')]);
const slot=D.decode(Buffer.concat([record(4,sub,card+'F'),Buffer.alloc(8)]));slot.at=now;
function pair(c){
    const body=Buffer.concat([Buffer.from(' '.repeat(46)+'310170ATM02\0HW\0SW\0APP\0'+second+'\0'+c+'\0serial\0unit\0'),Buffer.from([255])]);
    const d=P.decode('d0ce',body);d.at=now;
    return {d0ce:d,mgu:{smcc:'310',smnc:'170',attributesAt:now}};
}
function run(s,c,codes,cache=slot,atm=pair(card),line=1,t=now){
    const m=new Model(),phone=m.list.find(x=>x.key==='Telephone1');
    m.put(phone,'nadInfo',{nadInfoStructure:Object.assign({imsi:{value:s},imei:'123456789012345+'+c},codes)},now);
    const v=m.view(t,line);
    const report=J.report(v,null,[],t,cache,undefined,undefined,undefined,undefined,atm);
    const json=JSON.stringify([m.bins,report,atm]);
    for(const id of [sub,ru,card,second,'123456789012345','987654321','secret'])assert(!json.includes(id));
    assert(!/[a-f0-9]{64}/i.test(json));
    return report.simEvidence;
}
const us={smcc:'310',smnc:'170'};
let result=run(sub,card,us);
assert.strictEqual(result.state,'identifierMatch');
assert.strictEqual(result.physicalSim,'unverified');
assert.strictEqual(result.codes.subscriber,'310170');
for(const check of Object.values(result.checks))assert.strictEqual(check,'same');
result=run(ru,second,{smcc:'250',smnc:'02'},slot,pair(second+'f'));
assert.strictEqual(result.state,'different');
assert.strictEqual(result.codes.subscriber,'250002');
assert.strictEqual(result.checks.subscriberVsNad,'same');
assert.strictEqual(result.checks.subscriberVsMgu,'different');
assert.strictEqual(result.checks.subscriptionNadVsProfile,'different');
assert.strictEqual(result.checks.cardD0ceVsProfile,'different');
assert.strictEqual(result.checks.cardNadVsD0ce,'same');
assert.strictEqual(run('310170111222333',card,us).checks.subscriptionNadVsProfile,'different');
assert.strictEqual(run('232031234567890','',{smcc:'232',smnc:'003'}).codes.subscriber,'232003');
for(const value of [undefined,0,'0','000000000000000','310170','310170*********','secret',123456789012345,'3101709876543210']){
    result=run(value,'',us,slot,pair(''));
    assert.strictEqual(result.state,'insufficient');
    assert.strictEqual(result.codes.subscriber,undefined);
    assert.strictEqual(result.checks.subscriptionNadVsProfile,'unavailable');
    assert.strictEqual(result.checks.cardD0ceVsProfile,'unavailable');
}
assert.strictEqual(run(sub,card,us,slot,pair(card),2).checks.subscriptionNadVsProfile,'unavailable');
assert.strictEqual(run(sub,card,us,slot,pair(card),1,now+45001).state,'insufficient');
assert.strictEqual(run(sub,card,us,slot,pair(card),1,now-1).state,'insufficient');
for(const cache of [{state:'partial',slots:slot.slots},{state:'ok',slots:slot.slots.concat(slot.slots)},{state:'ok',slots:[{status:2}]}]){
    result=run(sub,card,us,Object.assign(cache,{at:now}));
    assert.strictEqual(result.state,'prefixOnly');
    assert.strictEqual(result.checks.cardD0ceVsProfile,'unavailable');
}
E.reset();
assert.strictEqual(run(sub,card,us).checks.subscriptionNadVsProfile,'unavailable');
console.log('SIM evidence: 2/3 digit MNC, exact comparisons, no identifier export, unavailable, stale, line, ambiguity and reset OK');
