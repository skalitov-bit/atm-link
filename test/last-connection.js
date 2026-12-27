'use strict';
const assert=require('assert'),LC=require('../apps/atm_link/last-connection');
const reader=require('../apps/atm_link/d26e'),status=require('../apps/atm_link/status-lesen');
const C=require('../apps/atm_link/connectivity');
const raw=(ip,network='250002',registration=1,signal='5',tech=6)=>Buffer.concat([
    Buffer.from([registration]),Buffer.from(ip+'\0'+network+signal,'latin1'),Buffer.from([tech])]);
const frame=payload=>{
    const h=Buffer.from('f0f271000000610000','hex');h.writeUInt16BE(payload.length,7);
    return {udsResponse:{data:Buffer.concat([h,payload])},errorCode:0};
};
const read=b=>reader.receive(frame(b),'d035');
for(const [v,expected] of [[0,'NOT_REGISTERED_NOT_SEARCHING'],[1,'REGISTERED_FULL_SERVICE'],
    [2,'NOT_REGISTERED_SEARCHING'],[3,'NOT_REGISTERED_NO_COVERAGE'],[4,'REGISTERED_ROAMING'],
    [5,'REGISTERED_ROAMING_OFFNET'],[16,'REGISTERED_LIMITED_SERVICE'],[255,'UNKNOWN'],[19,'unmapped']]){
    assert.strictEqual(LC.decode(raw('','000000',v)).registration,expected);
}
for(const [value,family] of [['','empty'],['0.0.0.0','unspecified'],['::','unspecified'],
    ['0:0:0:0:0:0:0:0','unspecified'],['192.0.2.1','ipv4'],['2001:db8::5','ipv6']]){
    const r=LC.decode(raw(value,'250002',0,'0',255));
    assert.deepStrictEqual([r.state,r.network,r.ip,r.signal,r.radio],['ok','250002',family,0,'unknown']);
}
for(const b of [Buffer.alloc(0),Buffer.from('xxxx'),raw('name'),raw('fe80::1%em0'),raw('','250'),
    raw('','25002'),raw('','2500x2'),raw('1.2.3.4').slice(0,-1),raw('','250002',1,'6'),raw('','250002',1,'X'),raw('1.2.3.4\0'),
    raw('1.2.3.4').slice(0,-2),Buffer.concat([raw(''),Buffer.alloc(1)])]){
    assert.strictEqual(LC.decode(b).state,'format');
}
assert.strictEqual(read(Buffer.from('62e405','hex')),null);
assert.strictEqual(read(Buffer.from('7f2278','hex')),null);
assert.deepStrictEqual(read(Buffer.from('7f2231','hex')),{state:'rejected',nrc:49});
const host='2001:db8::8',reply=Buffer.concat([Buffer.from('62d035','hex'),raw(host)]);
const r=read(reply);r.tasu={};
const full=status.record('d035',r,reply,true),safe=status.record('d035',r,reply,false);
assert.strictEqual(full._REQUEST,'22 D0 35');
assert.strictEqual(full.STAT.STAT_IP_ADRESSE_TEXT,host);
assert.strictEqual(full.STAT.STAT_AKTUELLES_NETZ_TEXT,'250002');
assert.strictEqual(full.STAT.STAT_NETZTECHNOLOGIE,6);
assert.strictEqual(full.layout[2].offset,host.length+5);
assert.strictEqual(safe._RESPONSE,null);
assert.strictEqual(safe.STAT.STAT_IP_ADRESSE_TEXT,'[redacted]');
const other='2001:0db8:0:0::8',v={ipSummary:C.addresses([{iPAddress:other}])};
const compare=address=>LC.summarize({d035:r},v,{jobs:{d035:full},publicApn:{address}});
const out=compare(other);
assert.deepStrictEqual([out.mguMatch,out.publicMatch,out.atmInternet],['same','same','unverified']);
assert.strictEqual(compare('::').publicMatch,'unknown');
assert.strictEqual(compare('192.0.2.8').publicMatch,'different');
assert(!JSON.stringify({out,safe,r}).includes(host));
assert.strictEqual(LC.summarize({state:'occupied'},{},{}).state,'skipped');
console.log('D035 validation, ATM2 status mapping, NRC, address comparisons and masking OK');
