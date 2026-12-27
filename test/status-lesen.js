'use strict';
const assert=require('assert');
const API=require('../apps/atm_link/status-lesen');
const wait=t=>new Promise(r=>setTimeout(r,t));
const vin='TESTCAR1234567890',id='20210120-0900-9999-9999-00007',sim='89123456789012345678';
const buf=s=>Buffer.from(s,'latin1');
const payload={
    d0ce:buf(vin+id+'310170ATM02\0HW\0SW\0VER\0'+sim+'\0'+sim+'\0MODEM\0DEMO-SERIAL-98\0\xff'),
    d0d3:buf(vin+id+'\0'),
    d26e:buf('1\0\x04'+sim+'\0'+'310170123456789\0'),
    d25f:buf(sim+'\0'),
    d035:buf('\x01192.0.2.98\x002500025\x06')
};
const uds=k=>Buffer.concat([Buffer.from('62'+k,'hex'),payload[k]]);
function frame(b){
    const h=Buffer.from('f0f271000000610000','hex');h.writeUInt16BE(b.length,7);
    return {udsResponse:Buffer.concat([h,b]),errorCode:0};
}
async function run(mode,full){
    let result,active=0;
    const sent=[];
    const c=new API.StatusReads({atmStatusChannel:async(receive,connected)=>{
        active++;assert.strictEqual(active,1);connected(true);
        return {close(){active--;},read(k){
            sent.push(k);
            if(mode==='cancel')return;
            if(mode==='occupied')return {TasuErrorEnum:'EXCLUSIVE_MODE_ACTIVE'};
            receive(frame(Buffer.from('62dd0000','hex')));
            receive(frame(Buffer.from('7f2278','hex')));
            if(mode==='writing')return receive(frame(Buffer.concat([Buffer.from('62d0d3','hex'),buf(vin+id+'\x01')])));
            if(k==='d25f'&&mode==='reject')return receive(frame(Buffer.from('7f2231','hex')));
            receive(frame(uds(k)));
        }};
    }},()=>{},(rows,raw)=>{result=API.summary(rows,{codes:{nad:'310170',activeProfile:'310170',d0ce:'310170'}},raw);});
    assert(c.start(full));assert(!c.start(full));
    if(mode==='cancel'){await wait(30);c.cancel();}
    for(let i=0;c.job&&i<200;i++)await wait(15);
    assert(!c.job);assert(!c.start(full));assert.strictEqual(active,0);
    if(['writing','cancel','occupied'].includes(mode)){
        assert.deepStrictEqual(sent,['d0d3']);
        if(mode==='cancel')assert(!result);
        else assert.strictEqual(result.jobs.D0CE._REQUEST,null);
        return;
    }
    assert.deepStrictEqual(sent,['d0d3','d0ce','d26e','d25f','d035']);
    assert(!JSON.stringify(c.status).includes(sim));
    assert.strictEqual(result.jobs.D035.STAT.STAT_IP_ADRESSE_TEXT,full?'192.0.2.98':'[redacted]');
    assert.strictEqual(result.jobs.D035.decoded.radio,'LTE');
    assert.strictEqual(result.jobs.D0CE.layout.find(f=>f.name==='STAT_SMCC_TEXT').offset,49);
    assert.strictEqual(result.jobs.D0CE.layout.find(f=>f.name==='STAT_SMNC_TEXT').offset,52);
    assert.strictEqual(result.jobs.D0CE.STAT.STAT_SMNC_TEXT,'170');
    for(const k of sent){
        const row=result.jobs[k.toUpperCase()];
        assert.strictEqual(row._REQUEST.replace(/ /g,'').toLowerCase(),'22'+k);
        assert.strictEqual(row.transport.pending,1);
        if(k==='d25f'&&mode==='reject'){
            assert.strictEqual(row.JOB_STATUS,'NRC_31');assert.strictEqual(row._RESPONSE,'7F 22 31');continue;
        }
        if(full)assert.deepStrictEqual(Buffer.from(row._RESPONSE.replace(/ /g,''),'hex'),uds(k));
        else assert.strictEqual(row._RESPONSE,null);
    }
    if(full)assert.strictEqual(result.jobs.D26E.decodedSlots[0].imsiField,'310170123456789');
    if(!full)for(const x of [vin,sim,'310170123456789','DEMO-SERIAL-98',buf(vin).toString('hex')])
        assert(!JSON.stringify(result).includes(x));
}
(async()=>{
    await run('ok',true);await run('ok',false);await run('reject',false);
    for(const mode of ['writing','cancel','occupied'])await run(mode,true);
    assert.strictEqual(API.euicc(buf('0000000000')).state,'empty');
    assert.strictEqual(API.euicc(buf('ABCD')).state,'format');
    console.log('STATUS_LESEN: five UDS replies byte-for-byte, private fields, serial order, rejection and cancellation OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
