'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs');
const dir=path.resolve('dist/atm_link/source/javascript');
const ip=require(path.join(dir,'ip-tools')),dns=require(path.join(dir,'dns-check'));
const {Timeline}=require(path.join(dir,'timeline'));
const {sanitize}=require(path.join(dir,'prov-format'));
const B=require(path.join(dir,'backend'));
const tmp=fs.mkdtempSync(path.join(require('os').tmpdir(),'atm-link-ip-')),file=path.join(tmp,'history.json');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function checks(){
    const run=fn=>new Promise(resolve=>dns.start(resolve,fn,{limit:20,pause:1}));
    const calls=[];
    let late;
    const r=await run((name,options,cb)=>{
        const n=calls.push(options.family);
        assert.strictEqual(name,'www.bmw.com');assert.strictEqual(options.all,true);
        if(n===1){late=cb;return;}
        if(n===3)return cb({code:'ENOTFOUND'});
        if(n===5)return cb({code:'private'});
        cb(null,[{family:6,address:'2001:db8::1'}]);cb({code:'private'});
    });
    late(null,[{family:4,address:'192.0.2.1'}]);
    assert.deepStrictEqual(calls,[4,6,4,6,4,6]);
    assert.strictEqual(r.state,'partial');assert(r.ipv6&&!r.ipv4);
    assert.deepStrictEqual(r.families.ipv4.attempts.map(x=>x.state),['timeout','failed','failed']);
    assert.strictEqual(r.families.ipv4.attempts[2].error,'other');
    assert.strictEqual(r.families.ipv6.successes,3);
    assert(!/private|db8|192\.0/.test(JSON.stringify(r)));
    const wrong=await run((host,o,cb)=>cb(null,[{family:4,address:'192.0.2.1'}]));
    assert.strictEqual(wrong.families.ipv6.state,'format');
    assert.strictEqual(wrong.families.ipv4.successes,3);
    const all=await run(()=>{});
    assert.strictEqual(all.state,'timeout');assert.strictEqual(all.families.ipv4.timeouts,3);
    assert.strictEqual((await run(()=>{throw Error('private');})).state,'unsupported');
    let after=0,ended=0;
    const d=dns.start(()=>ended++,()=>after++,{limit:10,pause:2});
    assert.strictEqual(d.progress().round,1);
    d.cancel();await sleep(35);
    assert.strictEqual(after,2);assert.strictEqual(ended,0);
    const system=require('dns'),lookup=system.lookup;
    try{
        let attempts=0;
        system.lookup=(host,o,cb)=>{attempts++;cb(null,[]);};
        const observer=B.observe({watch:async()=>({})},true);
        assert(observer.pending());await sleep(5);
        assert.strictEqual(observer.close().dns.state,'unfinished');assert.strictEqual(attempts,2);
        await sleep(5);assert(!observer.pending());
        const normal=B.observe({watch:async()=>({})},false);
        assert.strictEqual(normal.close().dns.state,'notRequested');assert.strictEqual(attempts,2);
    }finally{system.lookup=lookup;}
    const v4=['10.1.1.1','100.64.10.11','169.254.2.3','127.0.0.1'].map(iPAddress=>({iPAddress}));
    const addr=require(path.join(dir,'connectivity')).addresses(v4);
    assert.deepStrictEqual(addr.v4Scope,{private:1,shared:1,linkLocal:1,loopback:1,other:0});
    assert(!JSON.stringify(addr).includes('100.64'));
    const types=require(path.join(dir,'connectivity')).addresses([
        {iPAddressStructure:{iPAddress:'192.0.2.1',iPProtocolVersion:1}},
        {iPAddress:'::',iPProtocolVersion:{name:'NO_IP_CONNECTION'}},
        {iPAddress:'::1',iPProtocolVersion:'IPV6'},{iPAddress:'----',iPProtocolVersion:255}]);
    assert.deepStrictEqual(types.declared,{ipv4:0,ipv6:2,noConnection:1,unknown:0,invalid:1,mismatch:1});
    const t=new Timeline(file),at=100000;
    const metrics=ip.analyze({net:['0.0.0.0/0','192.0.2.1','192.0.2.0 255.255.255.0','192.0.2.0/24','::1','bad','10.10.0.1/8','10.0.0.0/33'],
        net6:['::/0','2001:db8::/32','2001:0db8:0:0:0:0:0:0/32','::ffff:192.0.2.1','::/129']},t.key);
    assert.deepStrictEqual([metrics.net.recognized,metrics.net.defaults,metrics.net.wrongFamily,metrics.net.unknown,
        metrics.net.duplicates,metrics.net.nonCanonical],[5,1,1,2,1,1]);
    assert.deepStrictEqual([metrics.net6.recognized,metrics.net6.defaults,metrics.net6.duplicates,metrics.net6.hosts],[4,1,1,1]);
    const v=sanitize('xml','<routing_table><net>192.0.2.0/24</net><net>192.0.2.1</net><net6>::/0</net6></routing_table>','routing_table',t.key);
    assert.strictEqual(v.metrics.net.total,2);assert.strictEqual(v.metrics.net6.defaults,1);
    assert(!JSON.stringify(v).includes('192.0.'));
    function routes(t,net,net6=['::/0']){
        return {state:'received',net:net.length,net6:net6.length,dumm:{parallel_transfers:3},
            analysis:ip.combine({json:ip.analyze({net,net6},t.key)})};
    }
    const rows=['192.0.2.1','192.0.2.0/24'];
    const first=t.compare(routes(t,rows),{profile:2},at);
    assert.strictEqual(first.state,'baseline');
    assert(!JSON.stringify(first).includes('Tag'));
    t.observe(at,{profile:2});t.observe(at+1,{date:'10.11.2021'});
    t.observe(at+2,{profile:2});t.observe(at+3,{update:3});t.observe(at+4,{update:3});
    t.observe(at+5,{profile:3});t.observe(at+5,{profile:2});
    t.observe(at+5,{profile:3});t.observe(at+6,{profile:0});t.observe(at+7,{profile:2});
    assert.strictEqual(t.summary().switches,3);assert.strictEqual(t.summary().lastFailure.at,at+3);
    t.reset();t.observe(at+8,{profile:3});t.observe(at+46000,{profile:2});
    assert.strictEqual(t.summary().switches,3);
    t.flush(at,true);assert(!t.failed);assert(!fs.readFileSync(file,'utf8').includes('192.0.'));
    const t2=new Timeline(file);t2.observe(at+46001,{profile:3});
    assert.strictEqual(t2.summary().switches,3);
    const same=t2.compare(routes(t2,rows.slice().reverse()),{},at+1);
    assert.strictEqual(same.net.contents,'same');
    assert(!JSON.stringify(same).includes(t2.key));
    const changed=t2.compare(routes(t2,['192.0.2.2',rows[1]]),{},at+2);
    assert.deepStrictEqual(changed.net,{delta:0,contents:'different'});
    const bad=routes(t2,rows);bad.disagreement=true;
    assert.strictEqual(t2.compare(bad,{},at+3).state,'conflict');
    assert.strictEqual(t2.compare({}, {},at+4).state,'incomplete');
    assert.strictEqual(t2.baseline.at,at+2);
    const more=routes(t2,['mask','mask','mask'],['hidden','hidden']);
    more.dumm.parallel_transfers=6;
    const diff=t2.compare(more,{},at+5);
    assert.strictEqual(diff.net.delta,1);assert.deepStrictEqual(diff.dummChanges,['parallel_transfers']);
    assert.strictEqual(t2.compare(more,{},at+6).net.contents,'unverified');
    const disagree=ip.combine({json:ip.analyze({net:rows},t2.key),xml:ip.analyze({net:['192.0.2.4',rows[1]]},t2.key)});
    assert.deepStrictEqual(disagree.conflicts,['net']);
    for(let i=0;i<100;i++)t2.observe(at+47000+i,{profile:2+(i%2)});
    assert.strictEqual(t2.summary().events.length,64);
    t2.clear();assert(!fs.existsSync(file));
    const old=new Timeline(file,[{at,line:1,profile:2},{at:at+10,line:1,profile:3,update:3}]);
    assert.strictEqual(old.summary().switches,0);assert(old.summary().lastFailure.inferred);
    console.log('IPv4, IPv6, DNS retries, route comparison, journal and privacy OK');
}
checks().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
    for(const f of [file,file+'.tmp'])if(fs.existsSync(f))fs.unlinkSync(f);
    fs.rmdirSync(tmp);
});
