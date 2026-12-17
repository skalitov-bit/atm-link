'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),Module=require('module'),assert=require('assert');
const base=path.resolve('dist/atm_link/source/javascript'),{Inbox,decode}=require(path.join(base,'inbox'));
const wait=n=>new Promise(r=>setTimeout(r,n));
const reply=(v,handleOut=1)=>({handleOut,AppErrorType:'DF_OK',STAT_INTERNAL_TRACE:v,STAT_IP_ADDRESS_INST_1_TEXT:'PRIVATE'});
for(const code of [0,1,2,3,4])assert.deepStrictEqual(decode(reply(code),1),{state:'ok',code});
assert.strictEqual(decode(reply({value:255}),1).state,'invalid');
assert.strictEqual(decode(reply(6),1).state,'format');
assert.strictEqual(decode(reply(1,2),1).state,'format');
assert.strictEqual(decode({...reply(3),AppErrorType:258},1).state,'rejected');
const calls=[];
let available,late,hold=false;
const p={init:async()=>{},isAvailable:()=>true,subscribeToAvailability(fn){available=fn;fn(true);},
    async callMethod(method,args,timeout){
        calls.push([method,args.handleIn,timeout]);
        if(hold)return new Promise(resolve=>{late=resolve;});
        return reply('AKTIVIERT',args.handleIn);
    }};
const file=path.join(base,'kit/signals.js'),mod={exports:{}};
const imports={fs:{readFileSync(){return '{"fields":{}}';}},path,someip:{buildProxy:async(cfg,instance)=>{
    assert.strictEqual(instance,'Inst1');return p;
}}};
vm.runInNewContext(Module.wrap(fs.readFileSync(file,'utf8')),{setImmediate})(mod.exports,k=>imports[k],mod,file,path.dirname(file));
async function main(){
    const t=new Inbox(mod.exports,()=>{});
    assert.strictEqual(t.summary().live.state,'notExposed');
    assert(t.start());assert(!t.start());
    for(let i=0;t.job&&i<50;i++)await wait(10);
    assert.deepStrictEqual(calls,[['StatusInternalTrace',1,2500]]);
    assert.strictEqual(t.summary().mguTrace.code,3);
    assert.strictEqual(t.summary().content.state,'notExposed');
    assert(!JSON.stringify(t.summary()).includes('PRIVATE'));
    assert(!t.start());
    t.last=null;hold=true;assert(t.start());
    for(let i=0;!late&&i<50;i++)await wait(10);
    t.reset();late(reply(4,2));await wait(10);
    assert.strictEqual(t.summary().mguTrace.state,'idle');
    const no=new Inbox({watch:async()=>({})},()=>{});
    no.start();await wait(10);assert.strictEqual(no.trace.state,'noInterface');
    let deadline;
    const fake={exports:{}};
    vm.runInNewContext(fs.readFileSync(path.join(base,'inbox.js'),'utf8'),{module:fake,
        setTimeout(fn,ms){assert.strictEqual(ms,6000);deadline=fn;},clearTimeout(){},clearInterval(){},setInterval(){}});
    const slow=new fake.exports.Inbox({watch:async()=>new Promise(()=>{})},()=>{});
    slow.start();deadline();assert.strictEqual(slow.trace.state,'timeout');
    console.log('Inbox: trace status only, correlated reply, cancellation, unavailable feed and privacy OK');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
