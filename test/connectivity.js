'use strict';
const assert=require('assert');
const C=require('../apps/atm_link/connectivity');
const M=require('../apps/atm_link/model');
const reader=require('../apps/atm_link/d26e');
const S=require('../apps/atm_link/status-lesen');
const wait=t=>new Promise(r=>setTimeout(r,t));
function receive(uds){
    const b=Buffer.alloc(uds.length+9);b.set([240,242,113,0,0,0,97]);b.writeUInt16BE(uds.length,7);b.set(uds,9);
    return reader.receive({errorCode:0,udsResponse:b},'e405');
}
function apn(s){return receive(Buffer.concat([Buffer.from('62e405','hex'),Buffer.from(s)]));}
async function test(){
    assert.strictEqual(receive(Buffer.from('62e406','hex')),null);
    assert.deepStrictEqual(receive(Buffer.from('7f2231','hex')),{state:'rejected',nrc:49});
    assert.strictEqual(receive(Buffer.from('7f2278','hex')),null);
    const a=apn('sample.test\x00192.0.2.19\0');
    assert.strictEqual(C.displayName(a),'sample.test');
    assert.deepStrictEqual(a,{state:'ok',apn:'named',ip:'ipv4'});
    assert.strictEqual(apn('Public APN not active!\0----\0').apn,'inactive');
    assert.strictEqual(apn('user:secret\0::\0').apn,'hidden');
    assert.strictEqual(apn('cell\x002001:db8::1\0').ip,'ipv6');
    for(const s of ['cell','cell\0','cell\0garbage\0','cell\0::\0more\0','cell\0::'])
        assert.strictEqual(apn(s).state,'format');
    assert.strictEqual(S.euicc(Buffer.from('1234567890123456789f\0')).state,'ok');
    assert.strictEqual(S.euicc(Buffer.from('123456789012345678ff\0')).state,'format');
    const slots=['192.0.2.19','2001:db8::1','0.0.0.0','::'].map(iPAddress=>({iPAddressStructure:{iPAddress}}));
    const parsed=M.parse('ipAddress',{ipAddress:slots});
    assert.deepStrictEqual(parsed.ipSummary,{ipv4:1,ipv6:1,empty:2,invalid:0,v4Scope:{private:0,shared:0,linkLocal:0,loopback:0,other:1},v6Scope:{linkLocal:0,uniqueLocal:0,loopback:0,mapped:0,other:1}});
    const v=Object.assign({home:'250002',code:'25002',line:1,ps:1,data:2},parsed,
        M.parse('dataConnectionStatus',{device:'BMW',status:'CONNECTED',technology:'LTE'}),
        M.parse('validBackendCertificatesPresent',{value:true}));
    const routes=C.routes({routing_table:{json:{net:['secret','secret'],net6:'secret'},xml:{net:['secret']}},
        gprs:{json:{apn:'secret',usefromsim:'1'}},dumm:{json:{http_response_timeout:'10',parallel_transfers:'3'}}},{routing_table:{state:'received'}});
    assert(routes.disagreement&&routes.net===2&&routes.net6===1&&routes.dumm.parallel_transfers===3&&routes.gprsHint.useFromSim);
    const data=C.analyze(v,{e405:a},{routes},{network:{state:'ok',records:[{cdReason:7},{cdReason:8}]}},
        [{line:1,at:1,home:'310170',update:4},{line:1,at:10,home:v.home,update:1}],12);
    assert.strictEqual(data.backend.reachability,'unverified');
    assert.strictEqual(data.backend.updateHistory.length,1);
    assert.strictEqual(data.backend.storedIssues.length,1);
    assert.strictEqual(data.acm.connection,'connected');assert.strictEqual(data.acm.device,'BMW');
    assert.strictEqual(data.check,'dataOnly');
    for(const [changes,expected] of [[{backendCerts:false},'noValidCertificatesReported'],[{acmStatus:2},'bmwChannelDisconnected'],
        [{update:3},'updateFailed'],[{update:4},'updateSuccessReported'],[{data:0},'dataDisconnected']]){
        const r=C.analyze({...v,...changes},{},{},{},[],0);
        assert.strictEqual(r.check,expected);assert.strictEqual(r.backend.remoteServices,'unverified');
    }
    const row={deviceType:0,uploadedBytes:9,downloadedBytes:15,appName:'secret'};
    const totals=C.counters({transferCounts:[row,row,{...row,deviceType:1}]});
    assert.strictEqual(totals.bmw.rx,30);assert.strictEqual(totals.customer.tx,9);
    assert.strictEqual(C.counters([{...row,downloadedBytes:-1}]).state,'format');
    assert.strictEqual(C.traffic(totals,C.counters([row])).bmw.state,'notComparable');
    assert.strictEqual(C.traffic(totals,totals).bmw.receivedBytes,0);
    const pending=C.sample({transferCounts:async()=>{await wait(25);return [row];}},()=>true,5);
    await wait(35);assert.strictEqual(pending.state,'timeout');
    assert(!/secret|sample\.test|192\.0\.2|2001:db8/.test(JSON.stringify([data,totals])));
    console.log('APN, IP summary, ACM, diagnostics, route counts and redaction OK');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
