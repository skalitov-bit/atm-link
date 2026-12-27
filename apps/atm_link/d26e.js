'use strict';
const transport=require('./tasu-observer');
// CacheValueManagement.buildSimProfileDataForEDIABAS (018.003.020).
// Consume both subscriber fields in memory. Do not retain bytes or text from the response.
function decode(b){
    if(!b.length||b.length>168)return {state:'format'};
    let offset=0;
    function field(){
        const end=b.indexOf(0,offset);
        if(end<0||end-offset>48)throw Error('field');
        const s=b.toString('latin1',offset,end);
        offset=end+1;
        if(!/^[\x20-\x7e]*$/.test(s))throw Error('encoding');
        return s.trim();
    }
    const slots=[];
    try{
        for(let i=1;i<=3;i++){
            if(offset===b.length)break;
            if(b.slice(offset).every(v=>v===0||v===255))break;
            const name=field();
            if(offset>=b.length)throw Error('status');
            const status=b[offset++];
            const first=field(),second=field();
            if(name==='Busy on other command')return {state:'busy'};
            if(name==='Sim profiles not available')return {state:'unavailable'};
            if(!name&&!first&&!second&&(status===0||status===255))continue;
            if(!name||!/^[a-f0-9]*$/i.test(first)||!/^[a-f0-9]*$/i.test(second))throw Error('layout');
            const valid=status<=4;
            const slot={slot:i,status:valid?status:null};
            if(valid&&/^[1-9]\d{13,14}$/.test(second))slot.mcc=second.slice(0,3);
            if(valid)require('./sim-evidence').capture(slot,second,first);
            slots.push(slot);
        }
        if(!b.slice(offset).every(v=>v===0||v===255))throw Error('trailing');
        if(!slots.length)return {state:'noRecords'};
        return {state:slots.some(s=>s.status===null)?'partial':'ok',slots};
    }catch(e){return {state:'format'};}
}
function errorState(code){
    if(code===undefined||[0,1,'0','1','NO_ERROR','REQUEST_PENDING'].indexOf(code)>=0)return null;
    if([3,'3','TIMEOUT_ERROR'].indexOf(code)>=0)return {state:'timeout'};
    if([7,9,10,11,12,'7','9','10','11','12','APP_REQUEST_TEMPORARILY_NOT_ACCEPTED',
        'EXCLUSIVE_MODE_REQUESTED','EXCLUSIVE_MODE_ACTIVE','EXCLUSIVE_MODE_OCCUPIED','EXCLUSIVE_MODE_PENDING'].indexOf(code)>=0)return {state:'occupied'};
    return {state:'transport'};
}
function receive(v,key){
    key=key||'d26e';
    const prov=key==='d0ce'||key==='d0d3';
    const sid=key==='d26e'||key==='d25f'||key==='e405'||key==='d035'||prov?0x22:(key==='download'||key==='switch')?0x31:0x19;
    if(!v)return null;
    const failure=errorState(v.errorCode);
    if(failure)return failure;
    const raw=v.udsResponse,bytes=raw&&raw.data?raw.data:raw;
    if(!bytes||!Number.isInteger(bytes.length)||bytes.length<9||bytes.length>(prov?transport.limit:4096))return null;
    const b=Buffer.from(bytes);
    if(b[0]!==0xf0||b[1]!==0xf2||b[2]!==0x71||b[6]!==0x61)return null;
    if(b.readUInt16BE(7)!==b.length-9||b.length<12)return {state:'format'};
    if(b[9]===0x7f&&b[10]===sid){
        if(b.length!==12)return {state:'format'};
        return b[11]===0x78?null:{state:'rejected',nrc:b[11]};
    }
    if(key==='d035'){
        if(b[9]!==0x62||b[10]!==0xd0||b[11]!==0x35)return null;
        return require('./last-connection').decode(b.slice(12));
    }
    if(key==='e405'){
        if(b[9]!==0x62||b[10]!==0xe4||b[11]!==0x05)return null;
        return require('./connectivity').decodeAPN(b.slice(12));
    }
    if(key==='d25f'){
        if(b[9]!==0x62||b[10]!==0xd2||b[11]!==0x5f)return null;
        return require('./status-lesen').euicc(b.slice(12));
    }
    if(prov){
        if(b[9]!==0x62||b[10]!==0xd0||b[11]!== (key==='d0ce'?0xce:0xd3))return null;
        return require('./atm-provisioning').decode(key,b.slice(12));
    }
    if(key!=='d26e'){
        const result=require('./localization').positive(key,b.slice(9));
        if(result&&result.state==='format')result.udsLength=b.length-9;
        return result;
    }
    if(b[9]!==0x62||b[10]!==0xd2||b[11]!==0x6e)return null;
    return decode(b.slice(12));
}
class Reader{
    constructor(signals,change,key,record){
        this.record=record;
        this.key=key||'d26e';
        this.signals=signals;this.change=change;
        this.result={state:'idle'};this.job=null;this.last=null;
    }
    start(personal){
        if(this.job)return false;
        const now=Date.now();
        if(this.last!==null&&now>=this.last&&now-this.last<10000)return false;
        this.last=now;
        const job=this.job={sent:false,available:false};
        const finish=r=>{
            if(this.job!==job)return;
            this.job=null;
            clearTimeout(job.timer);
            if(job.channel)job.channel.close();
            const at=Date.now();
            this.result=(this.key==='d0ce'||this.key==='e405')?Object.assign(r,{at}):Object.assign({at},r);
            if(job.tasu){
                job.tasu.elapsedMs=Math.max(0,at-job.begin);
                this.result.tasu=job.tasu;
            }
            if(job.tasu&&r.state!=='cancelled'){
                const row=require('./status-lesen').record(this.key,this.result,job.reply,!!this.record);
                if(this.record)this.record(row);
                if(personal)personal.jobs[this.key]=require('./status-lesen').record(this.key,this.result,job.reply,true);
            }
            job.reply=null;
            this.change();
        };
        const send=()=>{
            if(this.job!==job||!job.channel||job.sent||!job.available)return;
            job.sent=true;
            if(['d0ce','d0d3','d26e','d25f','d035','e405'].includes(this.key)){
                job.begin=Date.now();
                job.tasu=transport.start();
            }
            clearTimeout(job.timer);
            job.timer=setTimeout(()=>finish({state:'timeout'}),this.key==='d0ce'?9000:6500);
            this.result={state:'reading'};this.change();
            Promise.resolve().then(()=>this.job===job?job.channel.read(this.key):null).then(r=>{
                const error=errorState(r&&typeof r==='object'?r.TasuErrorEnum:r);
                if(error)finish(error);
            }).catch(()=>finish({state:'transport'}));
        };
        job.finish=finish;
        this.result={state:'connecting'};this.change();
        job.timer=setTimeout(()=>finish({state:'offline'}),5000);
        Promise.resolve().then(()=>this.signals.atmStatusChannel(v=>{
            if(this.job!==job||!job.sent)return;
            try{
                if(job.tasu){
                    const failure=errorState(v&&v.errorCode);
                    if(failure){finish(failure);return;}
                    const ms=Math.max(0,Date.now()-job.begin);
                    const action=transport.observe(job.tasu,this.key,v,ms);
                    if(action==='wait')return;
                    if(action==='format'){finish({state:'format'});return;}
                    if(action==='pending'){
                        if(!job.extended){
                            job.extended=true;
                            clearTimeout(job.timer);
                            job.timer=setTimeout(()=>finish({state:'timeout'}),Math.max(1,15000-ms));
                        }
                        return;
                    }
                }
                const r=receive(v,this.key);
                if(r){
                    if(job.tasu){
                        const raw=v.udsResponse;
                        job.reply=Buffer.from(raw.data||raw).slice(9);
                    }
                    if(personal&&this.key==='e405'&&r.state==='ok'){
                        const raw=v.udsResponse,b=Buffer.from(raw.data||raw).slice(12);
                        const end=b.indexOf(0);
                        personal.publicApn={name:b.toString('latin1',0,end),address:b.toString('latin1',end+1,b.length-1)};
                    }
                    finish(r);
                }
            }catch(e){finish({state:'format'});}
        },a=>{
            if(this.job!==job)return;
            job.available=a;
            if(!a&&job.sent)finish({state:'offline'});
            else send();
        })).then(ch=>{
            if(this.job!==job){ch.close();return;}
            job.channel=ch;send();
        }).catch(()=>finish({state:'noInterface'}));
        return true;
    }
    cancel(){if(this.job)this.job.finish({state:'cancelled'});}
    reset(){this.cancel();this.result={state:'idle'};}
}
module.exports={Reader,decode,receive};
