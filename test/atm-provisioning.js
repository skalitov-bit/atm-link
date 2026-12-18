'use strict';
const assert=require('assert'),path=require('path');
const base=path.resolve('dist/atm_link/source/javascript');
const P=require(path.join(base,'atm-provisioning'));
const {receive}=require(path.join(base,'d26e'));
const {collectMeta}=require(path.join(base,'provisioning'));
const vin='TESTCAR1234567890',privateText='89123456789012345678';
const id='20210120-0900-9999-9999-00007',uuid='20210120-0900-9999-9999-000076789012';
const make=(value,tail)=>Buffer.concat([Buffer.from(vin),Buffer.from(value),tail]);
const tail=Buffer.from('232003ATM02\0HW\0SW\0TEST\0'+privateText+'\0'+privateText+'\0IMEI\0SERIAL\0');
const params=make(id,Buffer.concat([tail,Buffer.from([195,255])]));
function status(n,name=' '.repeat(29)){return make(name,Buffer.from([n]));}
function frame(hex,b=Buffer.alloc(0),addr=97){
    const data=Buffer.concat([Buffer.from(hex,'hex'),b]),h=Buffer.from([240,242,113,0,0,0,addr,0,0]);
    h.writeUInt16BE(data.length,7);
    return {udsResponse:Buffer.concat([h,data])};
}
const ce=receive(frame('62d0ce',params),'d0ce');
assert.strictEqual(ce.ecu,'ATM02');assert.strictEqual(ce.smnc,'003');
assert.strictEqual(ce.dasIdMatch.index,7);assert.strictEqual(ce.currentProvId,id);
assert.strictEqual(P.reference(id.slice(0,-2)+'12'),undefined);
assert.strictEqual(P.identifier(uuid),uuid);assert.strictEqual(P.identifier(id+'\0 '),id);
assert(!P.identifier(privateText));assert(!P.identifier('00000000-0000-0000-0000-00000'));
assert.strictEqual(P.compare(id,id),'sameField');assert.strictEqual(P.compare(id,uuid),'prefixOnly');
assert.strictEqual(P.compare(id,id.slice(0,-1)+'8'),'different');
assert.strictEqual(P.compare(id,undefined),'unavailable');
assert.strictEqual(receive(frame('62d0d3',status(0)),'d0ce'),null);
assert.strictEqual(receive(frame('62d0ce',params,98),'d0ce'),null);
assert.strictEqual(receive(frame('62d26e',params),'d0ce'),null);
assert.strictEqual(receive(frame('7f2278'),'d0d3'),null);
assert.deepStrictEqual(receive(frame('7f2231'),'d0d3'),{state:'rejected',nrc:49});
assert.strictEqual(P.decode('d0ce',params.slice(0,59)).state,'format');
const wrong=Buffer.from(params);wrong[52]=0;
assert.strictEqual(P.decode('d0ce',wrong).state,'format');
const unknown=Buffer.from(params);unknown.fill(255,17,41);unknown.fill(32,41,46);
assert.strictEqual(P.decode('d0ce',unknown).idState,'empty');
assert.strictEqual(P.decode('d0d3',status(0).slice(1)).state,'format');
assert.strictEqual(P.decode('d0d3',status(7)).state,'format');
for(const [n,text] of [[0,'idle'],[1,'active'],[2,'success'],[3,'failed'],[255,'undefined']]){
    assert.strictEqual(P.decode('d0d3',status(n)).writeState,text);
}
assert.strictEqual(P.decode('d0d3',status(0)).idState,'empty');
assert.strictEqual(P.decode('d0d3',status(2,id)).currentProvId,id);
const meta={};collectMeta(meta,'otaID',uuid);
collectMeta(meta,'provisioningAttributes',{value:{ecu:'MGU',vin,currentProvId:id,smcc:'232',smnc:'003'}});
assert.strictEqual(meta.ecu,'MGU');assert.strictEqual(meta.currentProvId,id);
const wait=n=>new Promise(r=>setTimeout(r,n));
async function exercise(reply,cancel){
    const sent=[];
    const p=new P.Pair({atmStatusChannel:async(fn,online)=>{
        online(true);
        return {close(){},read(k){sent.push(k);fn(k==='d0ce'?frame('62d0ce',params):reply);}};
    }},()=>{});
    assert(p.start(null,{readProvisioningMeta:async key=>key==='otaID'?uuid:meta}));
    assert(!p.start());
    if(cancel){await wait(15);p.cancel();await wait(380);}
    for(let i=0;i<120&&p.job;i++)await wait(10);
    assert(!p.job);assert(!p.start());
    for(const text of [vin,privateText,'SERIAL','IMEI'])assert(!JSON.stringify(p.result).includes(text));
    return {r:p.result,sent};
}
async function run(){
    const a=await exercise(frame('62d0d3',status(0)));
    assert.deepStrictEqual(a.sent,['d0d3','d0ce']);assert.strictEqual(a.r.state,'ok');
    assert.deepStrictEqual(a.r.comparison,{current:'sameField',ota:'prefixOnly',tester:'unavailable'});
    const blocked=await exercise(frame('62d0d3',status(1)));
    assert.strictEqual(blocked.r.d0ce.reason,'writeActive');assert.deepStrictEqual(blocked.sent,['d0d3']);
    const denied=await exercise(frame('7f2222'));
    assert.strictEqual(denied.r.d0ce.state,'skipped');assert.strictEqual(denied.r.d0d3.nrc,34);
    const unsupported=await exercise(frame('7f2231'));
    assert.strictEqual(unsupported.r.d0ce.state,'ok');assert.strictEqual(unsupported.r.state,'partial');
    const interrupted=await exercise(frame('62d0d3',status(0)),true);
    assert.strictEqual(interrupted.r.state,'cancelled');assert.deepStrictEqual(interrupted.sent,['d0d3']);
    console.log('ATM provisioning: DID layouts, source, status-first, busy skip, no raw identifiers, prefix comparison and cancel OK');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
