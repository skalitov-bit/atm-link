'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),Module=require('module'),assert=require('assert');
const base=path.resolve('dist/atm_link/source/javascript');
const S=require(path.join(base,'subscription'));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const id='89123456789012345678';
const one=(v,code=0)=>({errorInfo:code,value:v});
const multi=(m,alt='')=>one([m,'5','15','0',alt],'NO_ERROR');
const v={line:1,cs:10,ps:3,profile:3,code:'25001',imsi:id};
const at=Date.now();
const cache={at,state:'ok',slots:[{mcc:'310',status:4}]};
const loc={download:{at,state:'ok',status:4}};
assert.deepStrictEqual(S.parse(multi('250,262,250')),{
    state:'ok',mccs:['250','262'],control:true,timer:15,retries:5});
assert.deepStrictEqual(S.parse(one('000'),true),{state:'ok',mccs:['000']});
assert.strictEqual(S.parse(one(''),true).state,'empty');
assert.strictEqual(S.parse(multi('','250')).state,'directOnly');
assert.strictEqual(S.parse(multi('250','262')).state,'conflict');
assert.strictEqual(S.parse(one('250','INVALID_EXPRESSION'),true).state,'invalidExpression');
assert.strictEqual(S.parse(one('250',2),true).state,'notReady');
assert.strictEqual(S.parse(one('250',9),true).state,'format');
assert.strictEqual(S.parse(one(['250'])).state,'format');
assert.strictEqual(S.parse(multi('{"mcc":"250,310"}')).mccs.length,2);
assert.strictEqual(S.parse(one('<mcc>250</mcc>'),true).mccs[0],'250');
assert.strictEqual(S.combine(S.parse(multi('250')),S.parse(one('262'),true)).state,'conflict');
for(const raw of [id,'250, 262','250,','+250','2500','a250','["250","262"]',JSON.stringify({name:id,mcc:'250'})]){
    assert.strictEqual(S.parse(one(raw),true).state,'format');
}
assert.strictEqual(S.assess(v,cache,loc,at).cacheMatch,false);
assert.strictEqual(S.assess(v,cache,loc,at+300001).cacheMatch,undefined);
assert.strictEqual(S.assess(v,cache,loc,at-1).download,undefined);
assert.strictEqual(S.assess({...v,line:2},cache,loc,at).observedMcc,undefined);
assert.strictEqual(S.assess(v,{state:'ok',at,slots:[{status:2,mcc:'250'}]},loc,at).cacheMatch,true);
assert.strictEqual(S.assess(v,{state:'ok',at,slots:[{}]},loc,at).cacheMatch,undefined);
assert.strictEqual(S.assess(v,cache,loc,at,[{...v,at},{...v,at,cs:1,line:2}]).history.fullVoiceSeen,false);
const calls=[];
let mode='ok',avail;
const p={init:async()=>{},isAvailable:()=>true,subscribeToAvailability(fn){avail=fn;fn(true);},
    async callMethod(method,args,timeout){
        const e=args.expression;
        calls.push({method,e});
        assert.strictEqual(timeout,2200);
        const scalar=method==='getValue';
        assert(scalar||method==='getValueJSON');
        const paths=scalar?[e]:e;
        assert(scalar?paths.length===1:paths.length===1||paths.length===5);
        for(const s of paths){
            assert(s.length<=131&&/^(?:[./$a-zA-Z0-9_]+)$/.test(s));
            assert(/(?:mcc|number_profile_download_retries|timer_profile_download|networkRegistrationTimerNAD)$/.test(s));
        }
        if(mode==='single')return !scalar&&paths.length===1?one(['250']):one(id,1);
        if(mode==='alternate')return scalar?one('',1):paths[0][0]==='/'?multi('250'):multi('','310');
        if(mode==='throw')throw Error(id);
        if(mode==='notReady')return one(id,2);
        if(mode==='invalid')return one(id,1);
        if(mode==='blank')return scalar?one(''):multi('');
        if(mode==='scalar')return scalar?one('000'):one([],1);
        if(mode==='conflict')return scalar?one('250'):multi('310');
        if(!paths[0].startsWith('$.'))return one(id,'INVALID_EXPRESSION');
        return scalar?one('250,310'):multi('250,310');
    }};
const file=path.join(base,'kit/signals.js'),mod={exports:{}};
const imports={fs:{readFileSync(){return '{"fields":{}}';}},path,someip:{buildProxy:async()=>p}};
vm.runInNewContext(Module.wrap(fs.readFileSync(file,'utf8')),{setImmediate})(mod.exports,k=>imports[k],mod,file,path.dirname(file));
async function run(ch){
    const t=new S.Probe(()=>{});
    assert(t.start(ch,v,cache,loc));assert(!t.start(ch,v,cache,loc));
    for(let i=0;t.job&&i<80;i++)await wait(10);
    assert(!t.job);assert(!t.start(ch,v,cache,loc));
    assert(!JSON.stringify(t.result).includes(id));
    return t.result;
}
async function main(){
    const iface=require(path.join(base,'model')).services.Provisioning.iface;
    const ch=await mod.exports.watch(iface,'1',{},null,{});
    assert.strictEqual(calls.length,0);
    const ok=await run(ch);assert.strictEqual(ok.listMatch,true);assert.strictEqual(ok.form,'jsonPath');
    assert.strictEqual(calls.length,14);assert.strictEqual(ok.context.voiceGate,'compatible');
    assert.strictEqual(calls[0].e[0],'subscription_settings/mcc_info/mcc');
    mode='invalid';const inv=await run(ch);assert.strictEqual(inv.state,'invalidExpression');assert.strictEqual(inv.attempts.length,18);
    mode='single';assert.strictEqual((await run(ch)).listMatch,true);
    mode='blank';const blank=await run(ch);assert.strictEqual(blank.state,'empty');assert.strictEqual(blank.listMatch,undefined);
    mode='scalar';assert.strictEqual((await run(ch)).listMatch,false);
    mode='throw';assert.strictEqual((await run(ch)).state,'transport');
    mode='conflict';assert.strictEqual((await run(ch)).state,'conflict');
    mode='alternate';assert.strictEqual((await run(ch)).state,'conflict');
    mode='notReady';assert.strictEqual((await run(ch)).state,'notReady');
    avail(false);assert.strictEqual((await run(ch)).state,'offline');
    assert.strictEqual((await run(null)).state,'noInterface');
    let done;
    const probe=new S.Probe(()=>{});
    probe.start({readSubscription(){return new Promise(resolve=>{done=resolve;});}},v,cache,loc);
    probe.cancel();assert.strictEqual(probe.result.state,'cancelled');
    probe.reset();done(multi('250'));await wait(20);assert.deepStrictEqual(probe.result,{state:'idle'});
    let expire,late;
    const testModule={exports:{}};
    vm.runInNewContext(fs.readFileSync(path.join(base,'subscription.js'),'utf8'),{
        module:testModule,setTimeout(fn,ms){assert.strictEqual(ms,15000);expire=fn;},clearTimeout(){}});
    const slow=new testModule.exports.Probe(()=>{});
    slow.start({readSubscription(){return new Promise(resolve=>{late=resolve;});}},v,cache,loc);
    expire();late(multi('250'));await wait(10);
    assert.strictEqual(slow.result.state,'timeout');
    assert.strictEqual(slow.result.listMatch,undefined);
    assert.strictEqual(slow.result.attempts.length,0);
    console.log('Subscription: fixed reads, controls, exact MCC, 000, invalid, offline, cancellation, freshness, privacy OK');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
