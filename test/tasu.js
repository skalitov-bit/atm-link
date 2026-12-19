'use strict';
const assert=require('assert'),path=require('path');
const base=path.resolve('dist/atm_link/source/javascript');
const {Reader}=require(path.join(base,'d26e'));
const observer=require(path.join(base,'tasu-observer'));
function reply(hex,bytes=Buffer.alloc(0)){
    const b=Buffer.concat([Buffer.from('f0f271000000610000'+hex,'hex'),bytes]);
    b.writeUInt16BE(b.length-9,7);
    return {udsResponse:b,udsResponseLength:b.length,errorCode:0};
}
const sensitive='TESTCAR1234567890',d3=reply('62d0d3',Buffer.from(sensitive+' '.repeat(29)+'\0'));
const pending=reply('7f2278');
const short={udsResponse:d3.udsResponse.slice(0,20),udsResponseLength:20};
const tail={udsResponse:d3.udsResponse.slice(20)};
async function exercise(events,key='d0d3',timeout=false){
    let cb,closed=0,calls=0;
    const reader=new Reader({atmStatusChannel:async(fn,online)=>{
        online(true);cb=fn;
        return {close(){closed++;},read(k){assert.strictEqual(k,key);calls++;for(const v of events)fn(v);}};
    }},()=>{},key);
    assert(reader.start());await new Promise(r=>setImmediate(r));
    if(timeout){assert(reader.job);reader.job.finish({state:'timeout'});}
    assert(!reader.job);assert.strictEqual(closed,1);assert.strictEqual(calls,1);
    const json=JSON.stringify(reader.result);
    cb(d3);assert.strictEqual(JSON.stringify(reader.result),json);
    assert(!json.includes(sensitive)&&!json.includes('udsResponse')&&!json.includes('Buffer'));
    return reader.result;
}
async function run(){
    const multi=await exercise([{errorCode:'REQUEST_PENDING'},pending,pending,d3]);
    assert.strictEqual(multi.state,'ok');assert.strictEqual(multi.tasu.pending,2);
    assert.strictEqual(multi.tasu.transportPending,1);assert.strictEqual(multi.tasu.complete,1);
    assert.strictEqual(multi.tasu.samples[3].lengthBasis,'frame');
    const chunk=await exercise([short,tail],'d0d3',true);
    assert.strictEqual(chunk.tasu.shortFrames,1);assert.strictEqual(chunk.state,'timeout');
    assert.strictEqual(chunk.tasu.complete,0);
    const recovered=await exercise([short,tail,d3]);
    assert.strictEqual(recovered.state,'ok');assert.strictEqual(recovered.tasu.shortFrames,1);
    const negative=await exercise([pending,reply('7f2231')]);
    assert.strictEqual(negative.state,'rejected');assert.strictEqual(negative.nrc,49);
    const wrong=reply('62d0d3');wrong.udsResponse[6]=98;
    const skipped=await exercise([wrong,reply('62d0ce'),d3]);
    assert.strictEqual(skipped.tasu.other,2);assert.strictEqual(skipped.tasu.complete,1);
    const payload={udsResponse:{data:[...d3.udsResponse]},udsResponseLength:50};
    assert.strictEqual((await exercise([payload])).tasu.samples[0].lengthBasis,'payload');
    const extra=await exercise([{udsResponse:Buffer.concat([d3.udsResponse,d3.udsResponse])}]);
    assert.strictEqual(extra.state,'format');assert.strictEqual(extra.tasu.extraBytes,1);
    for(const n of [4096,4097,65535,65536]){
        const large=await exercise([reply('62d0ce',Buffer.alloc(n-12,65))],'d0ce');
        assert.strictEqual(large.state,'format');
        if(n<=observer.limit){assert.strictEqual(large.payloadLength,n-12);assert.strictEqual(large.tasu.maxBytes,n);}
        else assert.strictEqual(large.tasu.invalid,1);
    }
    const repeated=await exercise([...Array(32).fill(pending),d3]);
    assert.strictEqual(repeated.tasu.samples.length,12);assert.strictEqual(repeated.tasu.omitted,21);
    assert.strictEqual(repeated.tasu.samples[11].kind,'positive');
    console.log('TASU: pending, partial then complete, missing, oversized, malformed, unrelated and privacy tests OK');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
