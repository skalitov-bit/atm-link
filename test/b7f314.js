'use strict';
const assert=require('assert');
const B=require('../dist/atm_link/source/javascript/b7f314');
const R=require('../dist/atm_link/source/javascript/registration');
const L=require('../dist/atm_link/source/javascript/localization');
const J=require('../dist/atm_link/source/javascript/journal');
const info=hex=>L.positive('info',Buffer.from('591701'+hex,'hex'));
const check=hex=>B.analyze({state:'ok',info:info(hex)});
const actual=info('ff6100362fb7f3146d');
const network={state:'ok',records:[
    {record:1,cdReason:8,ps:7,cs:0,mcc:250,mnc:1,domain:'CS'},
    {record:2,cdReason:8,ps:7,cs:0,domain:'PS',eventTime:{encoding:'packed',value:'2070-01-01T00:00'}}]};
const loc={state:'ok',network,info:actual};
const v={line:1,ps:3,cs:10,code:'25001',counts:{}};
const result=J.report(v,null,[],100,null,loc).registration;
const x=result.b7f314;
assert.strictEqual(x.state,'stored');
assert.strictEqual(x.status,'0x6D');
assert.strictEqual(x.cycle,'notCompleted');
assert.strictEqual(x.flags.testFailed,true);
assert.strictEqual(x.flags.testFailedThisOperationCycle,false);
assert.strictEqual(x.flags.testNotCompletedThisOperationCycle,true);
assert.strictEqual(x.flags.confirmedDTC,true);
assert.deepStrictEqual(x.possibleTriggers.map(t=>t.domain+t.code),['PS7','PS8','CS2']);
assert.strictEqual(result.rejectCause.state,'notExposed');
assert.strictEqual(result.russia.unassigned,1);
assert.strictEqual(result.bmw.records[1].time17F1Invalid,true);
assert(!result.bmw.records[1].time17F1);
assert.deepStrictEqual(JSON.parse(JSON.stringify(x)),x);
for(const who of ['CS','PS',undefined])for(const code of [2,7,8]){
    const r=R.analyze({...v,code:'25002',line:2,cs:3,ps:1,rejectCause:code},
        {...loc,network:{state:'ok',records:[{record:4,domain:who,cdReason:code,ps:code,cs:code}]},
        dtc:{state:'rejected',nrc:code}},[]);
    assert.deepStrictEqual(r.b7f314,x);
    assert.deepStrictEqual(r.rejectCause,{state:'notExposed'});
}
assert.strictEqual(check('ffb7f3142f').cycle,'failed');
assert.strictEqual(check('ffb7f31408').cycle,'noFailure');
assert.strictEqual(check('ffb7f3144a').cycle,'inconsistent');
assert.strictEqual(check('0cb7f3146d').cycle,'unknown');
assert.deepStrictEqual(check('0cb7f3146d').flags,{pendingDTC:true,confirmedDTC:true});
assert.strictEqual(check('ff6100362f').state,'noMatch');
assert.strictEqual(check('ffb7f31400').state,'format');
assert.strictEqual(check('00').state,'unsupportedMask');
for(const state of ['cancelled','reading']){
    const b=B.analyze({...loc,state});assert.strictEqual(b.state,state);assert(!b.possibleTriggers);
}
for(const state of ['timeout','noInterface','occupied','rejected']){
    const r=R.analyze(v,{state:'partial',network,info:{state,nrc:7}});
    assert(!r.possibleReasons);assert(!r.b7f314.possibleTriggers);
    assert.strictEqual(r.b7f314.state,state);assert.strictEqual(r.rejectCause.state,'notExposed');
}
for(const raw of [Buffer.from('0101700000'),Buffer.from('01017000000000000000','hex')]){
    const row=L.positive('network',Buffer.concat([Buffer.from('590403178a2f020217f00817f1','hex'),raw])).records[0];
    assert.strictEqual(row.timeInvalid,true);assert(!row.eventTime);
}
console.log('B7F314: event flags, masks, cycle, no cross-event inference, ambiguous GPS date, JSON OK');
