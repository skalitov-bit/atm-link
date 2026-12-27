'use strict';
// Five fixed ReadDataByIdentifier requests. No EDIABAS runtime on ID7.
const keys=['d0d3','d0ce','d26e','d25f','d035'];
const digests=new WeakMap();
function euicc(b){
    const text=b.toString('latin1').replace(/[\x00\xff ]+$/g,'').trim();
    const placeholder=!text||/^(0+|[fF]+)$/.test(text);
    const digits=/^\d+$/.test(text);
    const padded=/^\d{19}f$/i.test(text);
    return {state:placeholder?'empty':digits||padded?'ok':'format',payloadLength:b.length,padded,
        textLength:text.length,digits,placeholder};
}
function hex(b){return b.toString('hex').toUpperCase().replace(/(..)(?=.)/g,'$1 ');}
function fields(key,b,r,full){
    const out={},layout=[];
    function add(name,start,end,value,visible){
        layout.push({name,offset:start+3,bytes:end-start});
        out[name]=visible||full?value:'[redacted]';
    }
    const str=(name,p,q,visible)=>add('STAT_'+name+'_TEXT',p,q,b.toString('latin1',p,q),visible);
    if((key==='d0ce'||key==='d0d3')&&r.state==='ok'){
        str('VIN',0,17);
        str('CURRENT_PROV_ID',17,46,!!r.currentProvId);
        if(key==='d0d3')add('STAT_PROVISIONING',46,47,b[46],true);
        else{
            str('SMCC',46,49,true);str('SMNC',49,52,true);
            let pos=52;
            for(const name of ['ECU','HW_PU','SW_PU','SW_VERSION','EUICC_ID','ICC_ID','IMEI','SERIAL_NUMBER']){
                const end=b.indexOf(0,pos);
                if(end<0)break;
                str(name,pos,end,name==='ECU');pos=end+1;
            }
            add('STAT_HMI_VERSION',b.length-1,b.length,b[b.length-1],true);
        }
    }
    if(key==='d035'&&r.state==='ok'){
        const end=b.indexOf(0,1),n=b.length;
        add('STAT_SIM_STATUS',0,1,r.status,true);
        str('IP_ADRESSE',1,end);
        str('AKTUELLES_NETZ',end+1,n-2,true);
        str('SIGNAL_STAERKE',n-2,n-1,true);
        add('STAT_NETZTECHNOLOGIE',n-1,n,r.technology,true);
    }
    if(key==='d25f'&&r.state!=='format')str('EUICC_ID',0,r.textLength);
    return {STAT:out,layout};
}
function record(key,r,reply,full){
    const did=key.toUpperCase(),sent=!!r.tasu;
    const valid=reply&&reply.length>=3,negative=valid&&reply[0]===0x7f;
    const raw=valid&&(full||negative);
    const row={argument:'ID;0x'+did,at:r.at,state:r.state,
        _REQUEST:sent?'22 '+did.slice(0,2)+' '+did.slice(2):null,
        _RESPONSE:raw?hex(reply):null,responseBytes:valid?reply.length:null,
        responseState:raw?'included':valid?'private':'notReceived',
        JOB_STATUS:negative?'NRC_'+reply[2].toString(16).padStart(2,'0').toUpperCase():
            valid?'POSITIVE':String(r.state).toUpperCase(),
        nrc:r.nrc,RES:null,STAT:{},layout:[]};
    if(valid&&!negative){
        Object.assign(row,fields(key,reply.slice(3),r,full));
        if(key==='d26e'){
            row.profiles=r.slots||[];
            if(full&&r.slots&&r.slots.length){
                const b=reply.slice(3);
                let pos=0;
                for(let slot=1;slot<=3&&pos<b.length;slot++){
                    if(!r.slots.some(s=>s.slot>=slot))break;
                    const entry={slot};
                    for(const k of ['name','iccIdField','imsiField']){
                        const end=b.indexOf(0,pos);
                        if(end<0)break;
                        entry[k]=b.toString('latin1',pos,end);
                        pos=end+1;
                        if(k==='name')entry.status=b[pos++];
                    }
                    if(r.slots.some(s=>s.slot===slot)){
                        if(!row.decodedSlots)row.decodedSlots=[];
                        row.decodedSlots.push(entry);
                    }
                }
            }
        }
        if(key==='d035'&&r.state==='ok')row.decoded={registration:r.registration,ip:r.ip,radio:r.radio};
        if(key==='d25f')row.euicc={padded:r.padded,digits:r.digits,placeholder:r.placeholder,textLength:r.textLength};
    }
    if(r.tasu)row.transport=r.tasu;
    if(!full)digests.set(r,row);
    return row;
}
function summary(results,evidence,raw){
    const jobs={},codes=evidence.codes||{},match=[];
    for(const key of keys){
        const r=results[key]||{state:'notRead'};
        jobs[key.toUpperCase()]=(raw&&raw[key])||digests.get(r)||record(key,r,null,false);
    }
    for(const k of ['nad','subscriber','activeProfile','d0ce','mgu'])if(codes[k]==='310170')match.push(k);
    return {source:'ATM2 / InternalTasu',target:'0x61',protocol:'UDS 0x22',tool32Executed:false,
        privateData:!!raw,jobStatusSource:'ATM Link / UDS, not EDIABAS',
        resultNote:'RES_* unavailable over InternalTasu. STAT fields decoded locally. Byte offsets start at UDS SID (0).',
        jobs,network310170:{seenIn:match,codes,active:evidence.active,activeSlot:evidence.activeSlot,
            commonSource:'NAD and D0CE use NetworkRegistrationDataset',physicalSim:'unverified'}};
}
function safeReport(d26e,pair,evidence){
    return summary(Object.assign({d26e},pair),evidence);
}
function blocked(r){
    return ['occupied','timeout','transport','offline','noInterface','cancelled'].includes(r.state);
}
class StatusReads{
    constructor(signals,change,done){
        this.signals=signals;this.change=change;this.done=done;this.last=null;this.reset();
    }
    reset(){this.cancel();this.status={state:'idle',rows:{}};}
    cancel(){
        const j=this.job;
        if(!j)return;
        this.job=null;clearTimeout(j.timer);
        if(j.reader)j.reader.cancel();
        j.raw=null;this.status={state:'cancelled',rows:{}};this.change();
    }
    start(full){
        const now=Date.now();
        if(this.job||(this.last!==null&&now>=this.last&&now-this.last<10000))return false;
        this.last=now;
        const j=this.job={raw:full?{}:null,results:{}};
        const status=this.status={state:'reading',privateData:!!full,rows:{}};
        const next=i=>{
            if(this.job!==j)return;
            if(i===keys.length){
                this.job=null;status.state='done';
                this.done(j.results,j.raw);j.raw=null;return;
            }
            const key=keys[i];
            status.key=key;
            const reader=j.reader=new (require('./d26e').Reader)(this.signals,()=>{
                if(this.job!==j||j.reader!==reader)return;
                if(reader.job){this.change();return;}
                j.reader=null;
                const r=j.results[key]=reader.result;
                status.rows[key]=r.state;
                let follow=i+1;
                // The tester status must be read before getProvParameter clears its result flag.
                if(blocked(r)||r.writeState==='active')follow=keys.length;
                else if(key==='d0d3'&&r.state!=='ok'&&!(r.state==='rejected'&&[17,49].includes(r.nrc)))follow=2;
                for(let k=i+1;k<follow;k++){
                    j.results[keys[k]]={state:'skipped'};status.rows[keys[k]]='skipped';
                }
                this.change();
                j.timer=setTimeout(()=>next(follow),follow===keys.length?0:350);
            },key,full?row=>{if(this.job===j)j.raw[key]=row;}:null);
            reader.start();
        };
        next(0);return true;
    }
}
module.exports={euicc,record,summary,safeReport,blocked,StatusReads};
