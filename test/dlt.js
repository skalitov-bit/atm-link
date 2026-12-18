'use strict';
const fs=require('fs'),assert=require('assert'),vm=require('vm');
const html=fs.readFileSync('offline/ATM-Link-DLT.html','utf8');
assert(!/fetch\(|XMLHttpRequest|innerHTML|localStorage|https?:\/\//.test(html));
const elements={},document={getElementById(id){return elements[id]||(elements[id]={append(){}});},createElement(){return {};}};
const env={TextDecoder,document,Uint8Array};
vm.runInNewContext(html.split('<script>')[1].split('</script>')[0]+'\nglobalThis.parseLog=parse;',env);
const parse=b=>JSON.parse(JSON.stringify(env.parseLog(b)));
const ims=v=>['Current',' IMS states: ','NasVoiceSupport= ','VOICE_SUPPORT_IMS','; ImsRegistrationState= ',v,
    '; ImsSmsServiceState= ','IMS_SMS_FULL_SERVICE','; ImsVolteServiceState= ','IMS_VOLTE_LIMITED_SERVICE'];
const ps7='Data Registration Denied, Reason: GPRS services not allowed.';
const ps8='Data Registration Denied, Reason: GPRS services and non-GPRS services not allowed.';
const cs2='Voice Registration Denied, Reason: IMSI unknown in HLR.';
const sms='Received SMS message. Timestamp= ',text='Received Text SMS message. Ignore this SMS message.';
function frame(args,kind='reg',be=false){
    const pre=Buffer.alloc(16+4+12+10);
    pre.write('DLT\x01');pre.writeUInt32LE(1777777777,4);pre.write('ATM2',12);
    pre.write('ATM2',20);pre[16]=0x3d|(be?2:0);pre[32]=0x41;pre[33]=args.length;
    pre.write(kind==='reg'?'NTRMREG\0':kind==='sms'?'SMS\0RECV':'NTRMTECH',34);
    const out=Buffer.concat([pre,...args.map(s=>{
        if(Buffer.isBuffer(s))return s;
        const x=Buffer.from(s+'\0'),h=Buffer.alloc(6);
        h[be?'writeUInt32BE':'writeUInt32LE'](be?0x8200:0x200);
        h[be?'writeUInt16BE':'writeUInt16LE'](x.length,4);
        return Buffer.concat([h,x]);
    })]);
    out.writeUInt16BE(out.length-16,18);
    return out;
}
const secret='PRIVATE +123456789';
const sample=Buffer.concat([frame(ims('IMS_REGISTERED')),frame([ps7]),frame([ps8],'reg',true),
    frame([cs2]),frame([sms,secret],'sms'),frame([text],'sms'),frame([ps7],'other'),
    frame(['Last',...ims('IMS_NOT_REGISTERED').slice(1)]),frame([Buffer.alloc(10)])]);
const a=parse(sample);
assert.deepStrictEqual(a.ntrm,{source:'ATM2/NTRM/REG',PS7:1,PS8:1,CS2:1});
const otherUnit=frame([ps7]);otherUnit.write('HU01',20);
assert.strictEqual(parse(otherUnit).ntrm.PS7,0);
assert.strictEqual(parse(frame([ps8+' EXTRA'])).ntrm.PS8,0);
assert.strictEqual(parse(frame([cs2],'other')).ntrm.CS2,0);
assert.strictEqual(a.units,9);assert.strictEqual(a.eventCount,6);assert.strictEqual(a.unsupported,1);
assert.strictEqual(a.ims.state,'IMS_REGISTERED');assert(a.ims.utc.endsWith('Z'));
assert.strictEqual(a.ps.code,8);assert.strictEqual(a.cs.code,2);assert.strictEqual(a.events[1].code,7);
assert.strictEqual(a.smsReceivedRecords,1);assert.strictEqual(a.textIgnoredRecords,1);
assert(!JSON.stringify(a).includes('PRIVATE'));
for(const state of ['IMS_REGISTERED','IMS_NOT_REGISTERED','IMS_LIMITED_REGISTERED','IMS_REGISTERING']){
    assert.strictEqual(parse(frame(ims(state),'reg',true)).ims.state,state);
}
assert.strictEqual(parse(frame(ims('IMS_OTHER'))).ims,null);
assert.strictEqual(parse(sample.slice(0,-6)).truncated,true);
for(let n=4;n<250;n++)assert.doesNotThrow(()=>parse(sample.slice(0,n)));
const lines=['NTRM REG log info verbose 10 '+ims('IMS_LIMITED_REGISTERED').join(' '),'SMS RECV '+sms+secret,
    'NTRM REG '+ps7,'SMS/RECV '+text,'NTRM/REG Last '+ims('IMS_REGISTERED').slice(1).join(''),
    'SMS RECV '+ps8,'OTHER REG '+cs2,'NTRM REG 17F0 08','NTRM REG 03178A','NTRM REG regState: 8'];
const file=Buffer.from(lines.join('\r\n')),r=parse(file);
assert.deepStrictEqual(r.ntrm,{source:'textUnverified',PS7:1,PS8:0,CS2:0});
assert.strictEqual(parse(Buffer.from(('NTRM REG '+ps8+'\n').repeat(295))).ntrm.PS8,295);
assert.strictEqual(r.eventCount,4);assert.strictEqual(r.ims.state,'IMS_LIMITED_REGISTERED');
assert.strictEqual(r.ps.code,7);assert.strictEqual(r.cs,null);assert(!JSON.stringify(r).includes('PRIVATE'));
assert.strictEqual(parse(Buffer.from(('NTRM REG '+ps8+'\n').repeat(295))).events.length,256);
assert.throws(()=>parse(Buffer.from([0,2,3,4])));
(async()=>{
    elements.file.files=[{size:file.length,arrayBuffer:async()=>file}];
    await elements.file.onchange();
    assert.strictEqual(elements.results.hidden,false);
    assert(elements.rejects.textContent.includes('PS 7 — 1'));
    assert.strictEqual(elements.ps.textContent,'Код 7');
    assert.strictEqual(elements.cs.textContent,'Нет данных');
    elements.clear.onclick();assert.strictEqual(elements.results.hidden,true);
    console.log('DLT offline: v1 LE/BE, text, IMS, PS7/8, CS2, SMS counters, redaction, malformed frames, UI OK');
})().catch(e=>{console.error(e);process.exitCode=1;});

function smsFrame(dcs,raw,be){
    function arg(type,n,value){
        const x=Buffer.alloc(n+4);
        x[be?'writeUInt32BE':'writeUInt32LE'](type,0);
        if(n===4)x[be?'writeUInt32BE':'writeUInt32LE'](value,4);
        if(n===2)x[be?'writeUInt16BE':'writeUInt16LE'](value,4);
        return x;
    }
    const payload=Buffer.concat([arg(0x400,2,raw.length),Buffer.from(raw)]);
    return frame([sms,arg(0x24,8),' Originating Address= ',secret,' Class= ','CLASS_0',' dcs= ',arg(0x23,4,dcs),' Payload= ',payload],'sms',be);
}
for(const be of [true,false]){
    const summary=parse(smsFrame(0,secret,be));
    assert.strictEqual(summary.payloadRecords,1);
    assert.strictEqual(summary.lastSmsRecord.branch,'text');
    assert.strictEqual(parse(smsFrame(4,secret,be)).lastSmsRecord.branch,'data');
    assert.strictEqual(parse(smsFrame(8,secret,be)).lastSmsRecord.branch,'unknown');
    assert.strictEqual(parse(smsFrame(4,'',be)).lastSmsRecord.payload,'empty');
    assert(!JSON.stringify(summary).includes('PRIVATE'));
}

const foreign=smsFrame(0,secret,false);foreign.write('HU01',20);
assert.strictEqual(parse(foreign).foreignRecords,1);
assert.strictEqual(parse(foreign).eventCount,0);
