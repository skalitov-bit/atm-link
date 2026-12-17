'use strict';
const assert=require('assert');
const R=require('../dist/atm_link/source/javascript/registration');
const v={line:1,code:'25001',ps:3,cs:10,rat:7};
const read=(network,history)=>R.analyze(v,{state:'ok',network},history);
const a=read({at:50,state:'ok',records:[{record:1,cdReason:12,ps:3,cs:0},
    {record:2,cdReason:8,ps:7,cs:0,domain:'PS'}]},[v,{...v,ps:1},{...v,line:2},{...v,code:'25002'}]);
assert.strictEqual(a.psFrames,2);assert.strictEqual(a.deniedFrames,1);
assert.deepStrictEqual(a.bmw.records,[{record:1,reason17F0:'0x0C',raw17F5:'0x03',ps:3},
    {record:2,reason17F0:'0x08',domain:'PS',raw17F5:'0x07',ps:7}]);
assert.strictEqual(a.bmw.readAt,50);
assert.strictEqual(R.stored(0),'—');
assert.strictEqual(R.stored(4),'4 · Отказ');
assert.strictEqual(R.stored(3),'3 · Поиск');
for(const k of ['ims','rejectCause','dlt','sms'])assert.deepStrictEqual(a[k],{state:'notExposed'});
for(const ps of [0,1,2,3,4,5,10,undefined]){
    const b=R.analyze({line:2,ps,cs:1,ims:'IMS_REGISTERED',rejectCause:8,sms:'PRIVATE'},
        {state:'ok',dtc:{state:'ok',matches:[]}});
    assert.strictEqual(b.bmw.state,'noMatch');
    assert.strictEqual(b.ims.state,'notExposed');
    assert(!JSON.stringify(b).includes('PRIVATE'));
}
assert.strictEqual(read({state:'rejected',nrc:8}).bmw.state,'rejected');
assert.strictEqual(read({state:'timeout'}).bmw.records.length,0);
assert.deepStrictEqual(read({state:'ok',records:[{record:5,domain:'PRIVATE',cdReason:255,ps:15,cs:15}]}).bmw.records,[{record:5,raw17F5:'0xFF'}]);
assert.deepStrictEqual(read({state:'ok',records:[{record:2,cdReason:0,cs:4,ps:1}]}).bmw.records,[{record:2,reason17F0:'0x00',raw17F5:'0x41',cs:4,ps:1}]);
console.log('Registration: filtered frames, BMW 17F0, 17F5, NRC, unavailable IMS/RIL, privacy OK');

const narrowed=R.analyze(v,{state:'partial',info:{state:'ok',matches:[{code:'B7F314'}]}});
assert.deepStrictEqual(narrowed.possibleReasons.ps,[7,8]);
assert.deepStrictEqual(narrowed.possibleReasons.cs,[2]);
assert.deepStrictEqual(narrowed.rejectCause,{state:'notExposed'});
assert.strictEqual(a.possibleReasons,undefined);
