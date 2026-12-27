'use strict';
const base='../dist/atm_link/source/javascript/';
const assert=require('assert'),EventEmitter=require('events');
const C=require(base+'connectivity'),I=require(base+'internet'),dates=require(base+'certificate-dates');
const B=require(base+'backend'),{prepare}=require(base+'share');
const pause=t=>new Promise(r=>setTimeout(r,t));
const ipSummary=C.addresses([{iPAddress:'2001:0db8:0:0:0:0:0:4'}]);
assert.strictEqual(C.sourceMatch(ipSummary,'2001:db8::4'),'same');
assert.strictEqual(C.sourceMatch(ipSummary,'2001:db8::5'),'different');
assert.strictEqual(C.sourceMatch({},'2001:db8::4'),'unknown');
const d={'d25f':{STAT:{STAT_EUICC_ID_TEXT:'8900000000000000001f'}},
    d0ce:{STAT:{STAT_EUICC_ID_TEXT:'00000000000000000000'}}};
assert.strictEqual(I.identity(d).d0ce,'placeholder');
assert.strictEqual(I.identity(d).comparison,'unavailable');
d.d0ce.STAT.STAT_EUICC_ID_TEXT='8900000000000000001';
assert.strictEqual(I.identity(d).comparison,'same');
d.d0ce.STAT.STAT_EUICC_ID_TEXT='8900000000000000002';
assert.strictEqual(I.identity(d).comparison,'different');
function fixture(){
    const sockets=[];
    const job=I.start(()=>({ipSummary}),{timeout:20,lookup(host,opt,cb){
        assert.strictEqual(host,'cloudflare-dns.com');cb(new Error('private'));
    },connect(opts){
        assert(opts.rejectUnauthorized&&opts.port===443&&opts.servername==='cloudflare-dns.com');
        assert.strictEqual(opts.host,opts.family===4?'1.1.1.1':'2606:4700:4700::1111');
        const s=new EventEmitter();
        s.localAddress='2001:db8::4';s.authorized=true;s.destroy=()=>{s.destroyed=true;};sockets.push(s);
        return s;
    }});
    return {job,sockets};
}
async function run(){
    const stash={},status={};
    const attempted=[];
    await I.settings({networkSetting:async key=>{attempted.push(key);return {errorInfo:0,value:'bad value/secret'};}},()=>true,stash,status);
    assert.deepStrictEqual(attempted,['gprs.apn','gprs/apn','dns.nameserver','dns/nameserver']);
    assert(!stash.configuredValues&&!JSON.stringify(status).includes('secret'));
    let {job,sockets}=fixture();
    assert(job.pending());
    sockets[0].emit('error',{code:'ENETUNREACH'});
    sockets[1].emit('connect');sockets[1].emit('secureConnect');
    assert(!job.pending()&&sockets.every(s=>s.destroyed));
    const r=job.close();
    assert.strictEqual(r.families.ipv4.state,'noRoute');
    assert.strictEqual(r.families.ipv6.addressMatch,'same');
    assert.strictEqual(r.families.ipv6.state,'verified');
    const link={publicApn:{apn:'inactive'},backendDiagnostics:{dns:{state:'timeout'},necema:{}}};
    const summary=()=>I.summarize(r,link,{sections:{dns:{state:'empty'}}},d);
    assert.strictEqual(summary().verdict,'tlsOnly');assert.strictEqual(summary().sourceEvidence,'addressMatched');
    assert.strictEqual(summary().atmInternet,'unverified');
    assert(!/890000|db8|private/.test(JSON.stringify(summary())));
    const files=prepare({provisioning:{},history:[],connectivity:{internet:summary()}},{json:'{}',xml:'<xml/>'});
    assert(files.archive.includes('internet.json'));
    r.families.ipv6.lookup='resolved';assert.strictEqual(summary().verdict,'controlLookupOnly');
    link.backendDiagnostics.dns.ipv6=true;assert.strictEqual(summary().verdict,'tlsAndLookup');
    ({job,sockets}=fixture());
    sockets[0].emit('connect');sockets[0].authorized=false;sockets[0].emit('secureConnect');
    await pause(35);const fail=job.close();
    assert.strictEqual(fail.families.ipv4.state,'trust');assert.strictEqual(fail.families.ipv6.state,'timeout');
    assert.strictEqual(I.summarize(fail,link,{},{}).verdict,'tcpOnly');
    ({job,sockets}=fixture());job.close();sockets[0].emit('secureConnect');
    assert.strictEqual(job.close().families.ipv4.state,'cancelled');assert(sockets.every(s=>s.destroyed));
    const publicRoot=require('tls').rootCertificates[0];
    const rows=[{cert:publicRoot,validTo:1234},{certName:'private',cert:'garbage'}];
    const parsed=dates.summarize(rows,Date.now());
    assert.strictEqual(parsed.parsed,1);assert.strictEqual(parsed.declaredDates,1);
    assert.strictEqual(dates.summarize(rows,0).future,1);
    assert.strictEqual(dates.summarize(rows,Date.UTC(2200,0)).expired,1);
    assert(!JSON.stringify(parsed).includes('private'));
    assert.strictEqual(dates.summarize([],1).state,'empty');
    const obs=B.observe({watch:async()=>({error:'offline'}),certificateDates:async(active,reduce)=>reduce(rows)},false);
    await pause(10);assert.strictEqual(obs.close().certificateDates.parsed,1);
    console.log('Offline IPv4/IPv6 controls, DNS, timeout, cancellation, redaction, SIM ID and X.509 dates OK');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
