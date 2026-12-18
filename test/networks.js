'use strict';
const assert=require('assert');
const J=require('../dist/atm_link/source/javascript/journal');
const N=require('../dist/atm_link/source/javascript/networks');
const R=require('../dist/atm_link/source/javascript/registration');
const S=require('../dist/atm_link/source/javascript/snapshots');
const buf=s=>Buffer.from(s,'hex');
function record(id,fields){
    return Buffer.concat([Buffer.from([id,Object.keys(fields).length]),...Object.keys(fields).map(k=>
        Buffer.concat([buf(k),Buffer.isBuffer(fields[k])?fields[k]:buf(fields[k])]))]);
}
const text=s=>Buffer.from(s.padEnd(20,'\0'));
const snap=(...rows)=>S.decode('network',Buffer.concat([buf('590403178a09'),...rows]));
const stored=snap(
    record(1,{'17ee':'00fa','17ef':'0001','17f0':'08','17f1':Buffer.from('1812261022'),'17f3':'03','17f4':'00','17f5':'74','17f6':text('Paket Switch'),'17f7':text('PRIVATE')}),
    record(2,{'17ee':'00fa','17ef':'0002','17f0':'08','17f1':'18122610220000000000','17f3':'08','17f4':'63','17f5':'04','17f7':text('Circuit Switch')}),
    record(3,{'17ee':'00fa','17ef':'0014','17f0':'08','17f1':Buffer.from('3102260000'),'17f6':text('Paket Switch'),'17f7':text('Voice Switch')}),
    record(4,{'17ee':'00fa','17ef':'0063','17f0':'0c','17f1':Buffer.from('0101000000'),'17f7':text('Connection Freeze')}),
    record(5,{'17ee':'00fa','17ef':'0000','17f0':'08','17f6':text('PRIVATE')}),
    record(6,{'17ee':'0106','17ef':'0001','17f0':'08'}),
    record(7,{'17ee':'00fa','17ef':'0002','17f0':'08','17f5':'44'}));
assert.strictEqual(stored.state,'ok');
assert(!JSON.stringify(stored).includes('PRIVATE'));
const v={line:1,home:'232003',code:'25002',at:10,ps:3,cs:10,counts:{}};
const frames=[{...v,at:1,code:'25001',rat:0},{...v,at:2,code:'25002',rat:3,rssi:0},
    {...v,at:3,rat:2,rssi:14},{...v,at:4,ps:4,cs:1},{...v,at:5,ps:undefined,cs:3},
    {...v,line:2},{...v,home:'310170'},{...v,home:undefined},{...v,code:'26201'},
    {...v,code:'25000'},{...v,code:'250777',ps:5,cs:5}];
const l={state:'ok',network:stored,info:{state:'ok',matches:[{code:'B7F314',status:9}],availability:12},
    dtc:{state:'ok',matches:[{code:'03178A',status:9}],availability:255}};
const report=J.report(v,null,frames,12345,null,l),r=report.registration,b=r.bmw;
assert.deepStrictEqual(JSON.parse(JSON.stringify(report)),report);
assert.strictEqual(b.snapshotStatus,'0x09');
assert.deepStrictEqual(b.faults[1].flags,['Подтверждена']);
assert.strictEqual(b.faults[0].flags.length,2);
assert.strictEqual(b.records[0].time17F1.value,'2026-12-18T10:22');
assert.strictEqual(b.records[1].time17F1.encoding,'packed');
for(const i of [2,3])assert.strictEqual(b.records[i].time17F1,undefined);
assert.strictEqual(b.decoded[0].signal,'0');assert.strictEqual(b.decoded[1].signal,'—');
assert.strictEqual(b.decoded[0].ps,'4 · Отказ');assert.strictEqual(b.decoded[0].cs,'7 · Готовность SOS');
assert.strictEqual(b.decoded[1].radio,'LTE');assert.strictEqual(b.decoded[0].reason,'Отказ регистрации');
assert.strictEqual(b.records[2].labelConflict,true);assert.strictEqual(b.records[2].domain,undefined);
assert.strictEqual(r.psFrames,3);assert.strictEqual(r.deniedFrames,2);
assert.strictEqual(r.rejectCause.state,'notExposed');
const rows=r.russia.networks;
assert.deepStrictEqual(rows.map(x=>x.plmn),['25001','25002','25020','250777','25099']);
assert.deepStrictEqual(rows.map(x=>x.name),['МТС','МегаФон','t2',undefined,'Билайн']);
const t=rows[1].live;
assert.deepStrictEqual([t.psDenied,t.psKnown,t.psRegistered,t.csDenied,t.csKnown,t.csSos,t.csRegistered],[2,3,1,1,4,2,1]);
assert.deepStrictEqual([t.minSignal,t.maxSignal,t.firstAt,t.lastAt,t.psLastDeniedAt,t.csLastDeniedAt],[0,14,2,5,3,5]);
assert.deepStrictEqual(t.radio,['EDGE','3G']);
assert.strictEqual(r.russia.unassigned,1);
assert.deepStrictEqual(rows.map(x=>[x.stored.ps,x.stored.cs,x.stored.unknown,x.stored.resets]),
    [[1,0,0,0],[0,1,1,0],[0,0,1,0],[0,0,0,0],[0,0,0,1]]);
assert.strictEqual(rows[2].live.frames,0);
assert.strictEqual(rows[1].stored.knownReasons,2);
assert.strictEqual(R.analyze(v,{state:'partial',dtc:{state:'rejected',nrc:49}},frames).bmw.nrc,'0x31');
const incomplete=R.analyze(v,{state:'ok',network:{state:'ok',records:[{mcc:250,mnc:2,record:1,ps:4,cs:4}]}},[]);
assert.strictEqual(incomplete.russia.networks[0].stored.knownReasons,0);
assert.strictEqual(R.analyze(v,{...l,state:'cancelled'},frames).russia.networks[1].stored.records.length,0);
assert.strictEqual(R.analyze({...v,home:undefined},l,frames).psFrames,1);
assert.strictEqual(N.ru('250001'),'250001');
assert.strictEqual(N.fromNumbers(250,0),undefined);
assert.strictEqual(N.fromNumbers(250,11),'25011');
assert.strictEqual(N.name('25011'),'Yota');
assert.strictEqual(snap(record(1,{'17f1':'1812261022ffaaffffff'})).state,'noRecords');
assert.strictEqual(snap(record(1,{'17f1':Buffer.from('0000000000')})).state,'noRecords');
assert.strictEqual(snap(record(1,{'17f1':Buffer.from('2912242359')})).records[0].eventTime.value,'2024-12-29T23:59');
console.log('Networks: independent PLMNs, home/line isolation, status masks, historical dates and tags, unknowns, QR JSON OK');
