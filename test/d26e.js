'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert'),Module=require('module');
const {Reader,decode,receive}=require('../apps/atm_link/d26e');
const M=require('../apps/atm_link/model'),J=require('../apps/atm_link/journal');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const id='89123456789012345678',subscriber='310170987654321';
function record(name,status,a=id,b=subscriber){
    return Buffer.concat([Buffer.from(name),Buffer.from([0,status]),Buffer.from(a+'\0'+b+'\0')]);
}
function response(data,addr=0x61){
    const header=Buffer.from([240,242,113,0,0,0,addr,0,0]);
    header.writeUInt16BE(data.length,7);
    return {udsResponse:Buffer.concat([header,data]),udsResponseLength:9+data.length,errorCode:0};
}
const slots=Buffer.concat([record('1',4),record('2',2,'',''),Buffer.alloc(4)]);
const ok=response(Buffer.concat([Buffer.from([0x62,0xd2,0x6e]),slots]));
const pending=response(Buffer.from([0x7f,0x22,0x78]));
assert.deepStrictEqual(decode(slots),{state:'ok',slots:[{slot:1,status:4,mcc:'310'},{slot:2,status:2}]});
assert.strictEqual(decode(Buffer.alloc(12)).state,'noRecords');
assert.strictEqual(decode(Buffer.from('1\0')).state,'format');
assert.strictEqual(decode(Buffer.concat([slots,Buffer.from([12])])).state,'format');
assert.strictEqual(decode(record('1',255)).state,'partial');
assert.strictEqual(decode(record('1',0)).slots[0].status,0);
assert.strictEqual(decode(record('Busy on other command',0)).state,'busy');
assert.strictEqual(decode(record('Sim profiles not available',0)).state,'unavailable');
assert.strictEqual(decode(Buffer.concat([record('1',0),record('2',1),record('3',3)])).slots.length,3);
assert.strictEqual(receive(pending),null);
assert.strictEqual(receive(response(Buffer.from([0x62,0xd2,0x6d]))),null);
assert.strictEqual(receive(response(Buffer.from([0x62,0xd2,0x6e]),0x12)),null);
assert.strictEqual(receive({errorCode:'EXCLUSIVE_MODE_ACTIVE'}).state,'occupied');
assert.deepStrictEqual(receive(response(Buffer.from([0x7f,0x22,0x31]))),{state:'rejected',nrc:49});
assert(!JSON.stringify(receive(ok)).includes(subscriber));
const m=new M.Model(),phone=m.list[0],sel=m.list.find(s=>s.name==='SimProfileSelector');
const home=val=>m.put(phone,'nadInfo',{nadInfoStructure:{smcc:val,smnc:'01',imsi:subscriber}},100);
home('262');
const first=m.view(100,1);
assert.strictEqual(first.home,'26201');
home('250');
const next=m.view(101,1);
assert.strictEqual(next.home,'25001');
assert.strictEqual(m.view(101,2).home,undefined);
assert.strictEqual(m.view(101,1,{[sel.key+'#profiles']:'error'}).esim.selector.state,'readError');
assert.strictEqual(m.view(101,1,{[sel.key]:'ready'}).esim.selector.state,'noValue');
const rows=[{line:1,at:1,home:first.home,sim:0,update:1,lsc:0},{line:2,at:2,home:'310170'},
    {line:1,at:3},{line:1,at:4,home:next.home,sim:6,update:3,lsc:1},{line:1,at:5,sim:6}];
const result=J.report(next,null,rows,102,receive(ok));
assert.deepStrictEqual(result.events.map(x=>x.key),['home','sim','update','lsc']);
assert(!JSON.stringify(result).includes(id)&&!JSON.stringify(result).includes(subscriber));
assert.strictEqual(result.d26e.slots[0].status,4);
async function test(){
    let rx,availability,read=0,closed=0;
    const provider={init:async()=>{},isAvailable:()=>true,
        subscribe(o){assert.strictEqual(o.name,'sendTasuResponse');rx=o.onReceive;},
        subscribeToAvailability(fn){availability=fn;},
        shutdown(){closed++;},
        callMethod(method,args){
            read++;assert.strictEqual(method,'sendTasuRequest');
            assert.strictEqual(args.sourceAddress,242);assert.strictEqual(args.targetAddress,97);
            assert.strictEqual(args.serviceID,34);assert.strictEqual(args.subroutineID,0);
            assert.strictEqual(args.udsDataLength,2);
            assert.strictEqual(args.udsData.toString('hex'),'d26e');
            return {TasuErrorEnum:'NO_ERROR'};
        }};
    const src=path.resolve('dist/atm_link/source/javascript/kit/signals.js');
    const imports={path,fs:{readFileSync(){return '{}';}},someip:{buildProxy:async(c,i)=>{
        assert.strictEqual(i,'SystemFunctionsInternalTasuInst1');return provider;
    }}};
    const mod={exports:{}};
    vm.runInNewContext(Module.wrap(fs.readFileSync(src,'utf8')),{Buffer,setImmediate})(mod.exports,k=>imports[k],mod,src,path.dirname(src));
    const r=new Reader(mod.exports,()=>{});
    assert.strictEqual(read,0);
    r.start();assert.strictEqual(r.start(),false);
    for(let i=0;i<30&&!read;i++)await pause(10);
    assert.strictEqual(read,1);availability(true);rx(pending);assert.strictEqual(r.result.state,'reading');
    rx(ok);await pause(25);
    assert.strictEqual(r.result.state,'ok');assert.strictEqual(closed,1);assert.strictEqual(read,1);
    assert.strictEqual(r.start(),false);r.reset();rx(ok);assert.strictEqual(r.result.state,'idle');
    const late=new Reader({atmStatusChannel:async(fn,on)=>{on(true);return {read(){read++;},close(){closed++;}};}},()=>{});
    late.start();late.cancel();await pause(10);assert.strictEqual(read,1);assert.strictEqual(late.result.state,'cancelled');
    const none=new Reader({},()=>{});none.start();await pause(10);assert.strictEqual(none.result.state,'noInterface');
    const timerReader=new Reader({atmStatusChannel:async(fn,on)=>{on(true);return {read(){return {TasuErrorEnum:'TIMEOUT_ERROR'};},close(){}};}},()=>{});
    timerReader.start();await pause(15);assert.strictEqual(timerReader.result.state,'timeout');
    console.log('D26E: one fixed TASU read, pending, rejection, cancellation, privacy and history OK');
}
test().catch(e=>{console.error(e);process.exit(1);});
