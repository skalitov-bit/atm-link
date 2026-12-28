'use strict';
const assert=require('assert'),C=require('../apps/atm_link/connectivity'),S=require('../apps/atm_link/service-channel');
const B=require('../apps/atm_link/backend');
function row(rx,tx,name='PRIVATE'){return {deviceType:0,appName:name,downloadedBytes:rx,uploadedBytes:tx};}
const snap=(at,...args)=>Object.assign(C.counters(args),{at});
const first=snap(100,row(10,20));
for(const [rx,tx,state] of [[11,21,'both'],[11,20,'rxOnly'],[10,21,'txOnly'],[10,20,'idle'],[0,30,'notComparable']]){
    assert.strictEqual(S.analyze([first,snap(200,row(rx,tx))]).state,state);
}
const second=snap(200,row(30,21)),last=snap(300,row(50,22));
assert.strictEqual(S.analyze([first,snap(200,row(20,25,'other'))]).state,'notComparable');
assert.strictEqual(S.analyze([first,snap(90,row(20,25))]).state,'notComparable');
assert.strictEqual(S.analyze([first,snap(180,row(4,4)),last]).state,'notComparable');
assert.strictEqual(S.analyze([first,{state:'empty'},last]).state,'missing');
assert.strictEqual(S.analyze([first,second,{state:'timeout'},last]).state,'partial');
assert.strictEqual(S.analyze([first,{state:'timeout'}]).receivedBytes,null);
const multiple=[snap(1,row(100,50),row(10,10,'other')),snap(2,row(0,51),row(120,12,'other'))];
assert.strictEqual(S.analyze(multiple).state,'notComparable');
const http={total:0,invalid:0,errors:{},classes:[0,0,0,0,0,0],recent:[]};
B.outcome(http,0,'TIMEOUT',0,12);http.recent[0].at=175;
B.outcome(http,200,0,-1,'PRIVATE');
assert.strictEqual(http.recent[1].receivedBytes,undefined);
const link={traffic:C.traffic(first,last),backendDiagnostics:{http,modem:{sincePrevious:{
    from:1,to:200,sameNetwork:true,bmw:{state:'difference',receivedBytes:0,sentBytes:2048}}}}};
const r=S.summarize(link,[second],'absent',false,false);
assert.strictEqual(r.transfers.recent[0].intervalEnd,200);
assert.strictEqual(r.transfers.recent[0].sentBytes,12);
assert.strictEqual(r.transfers.timeouts,1);
assert.strictEqual(r.traffic.receivedBytes,40);
assert.strictEqual(r.previousDeviceTotals.state,'txOnly');
assert.strictEqual(r.apn.active,'unverified');
assert.strictEqual(r.getAccessPointName.called,false);
assert.strictEqual(r.bmwServerReply,'unverified');
assert(!JSON.stringify(r).includes('PRIVATE'));
link.backendDiagnostics.modem.sincePrevious.sameNetwork=false;
assert.strictEqual(S.summarize(link,[]).previousDeviceTotals.state,'unavailable');
assert.strictEqual(S.summarize(link,[],'absent',true,true).traffic.state,'networkChanged');
const s={before:first,points:[],minute:true};
for(let time=100;time<=60100;time+=500){
    S.tick(s,time,{line:1,code:'25002',home:'250002'},()=>snap(time,row(time,20)));
}
assert.strictEqual(s.points.length,11);assert.strictEqual(s.secondsLeft,0);
S.tick(s,60200,{line:1,code:'25001',home:'250002'},()=>assert.fail());
assert(s.changed);
console.log('APN availability, ACM row changes, drops, partial intervals, DUMM and privacy OK');
