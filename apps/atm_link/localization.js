'use strict';
// STATUS results in ATM02.prg, not D26E profile states or PS registration codes.
const snapshots=require('./snapshots');
const infoCodes=['610036','B7F314'];
const faults={
    '03178A':'Ошибка мобильной сети',
    '610036':'Сбой регистрации, авиарежим',
    B7F30E:'Загрузка профиля',
    B7F310:'Нет профиля ЭРА',
    B7F311:'Нет доступа к SIM',
    B7F313:'SIM заблокирована',
    B7F312:'Регистрация профиля',
    B7F314:'Статус активации SIM',
    B7F34E:'Нет связи с SIM',
    B7F34F:'Регистрация после возврата',
    B7F352:'Возврат профиля',
    B7F353:'Изменение состояния SUA'
};
function dtc(b,info){
    const offset=info?4:3;
    if(b.length<offset||(b.length-offset)%4!==0)return {state:'format'};
    const mask=b[offset-1],matches=[],seen=new Set();
    if(!(mask&12))return {state:'unsupportedMask'};
    for(let i=offset;i<b.length;i+=4){
        const code=b.toString('hex',i,i+3).toUpperCase(),status=b[i+3];
        if(!(status&mask&12)||seen.has(code))return {state:'format'};
        seen.add(code);
        if(Object.prototype.hasOwnProperty.call(faults,code)&&infoCodes.includes(code)===info)matches.push({code,status});
    }
    return {state:'ok',availability:mask,matches};
}
function positive(key,b){
    if(key==='dtc')return b[0]===0x59&&b[1]===2?dtc(b,false):null;
    if(key==='info')return b[0]===0x59&&b[1]===0x17&&b[2]===1?dtc(b,true):null;
    if(Object.prototype.hasOwnProperty.call(snapshots.codes,key))return snapshots.decode(key,b);
    const rid=key==='download'?0xef:key==='switch'?0xee:null;
    if(rid===null||b[0]!==0x71||b[1]!==3||b[2]!==0xa0||b[3]!==rid)return null;
    // RES_0XA0E{E,F}_R: variable, NUL-terminated string, then one status byte.
    // The switch identifier can be an ICCID. Never copy it into a result or log.
    const n=b.length-2;
    if(n<4||n>52||b.indexOf(0,4)!==n)return {state:'format'};
    for(let i=4;i<n;i++)if(b[i]<32||b[i]>126)return {state:'format'};
    const status=b[n+1];
    if(status===255)return {state:'invalid'};
    if(status>(key==='download'?4:6))return {state:'format'};
    const result={state:'ok',status};
    if(key==='download'){
        // Never export arbitrary names. The ERA marker is shared with the
        // commercial downloader and may survive a change of status.
        result.nameKind=n===4?'empty':'other';
        if(n===10&&b.toString('ascii',4,10)==='RUSSIA')result.nameKind='eraMarker';
        if(n===7){
            const name=b.toString('ascii',4,7);
            if(/^[1-9]\d\d$/.test(name)){
                result.nameKind='mcc';
                result.targetMcc=name;
            }
        }
    }
    return result;
}
const order=['download','switch','dtc','info'];
class Batch{
    constructor(signals,change){
        this.signals=signals;this.change=change;
        this.running=false;this.result={state:'idle'};this.last=null;
        this.observations=[];
    }
    observe(r){
        if(!r||r.state!=='ok'||!Number.isInteger(r.at)||!Number.isInteger(r.status)||r.status<0||r.status>4)return;
        if(!['empty','other','eraMarker','mcc'].includes(r.nameKind))return;
        const row={at:r.at,status:r.status,nameKind:r.nameKind};
        if(r.nameKind==='mcc'){
            if(typeof r.targetMcc!=='string'||!/^[1-9]\d\d$/.test(r.targetMcc))return;
            row.targetMcc=r.targetMcc;
        }
        this.observations=this.observations.concat(row).slice(-12);
    }
    start(){
        const now=Date.now();
        if(this.running||(this.last!==null&&now>=this.last&&now-this.last<10000))return false;
        this.running=true;this.last=now;this.result={state:'reading',at:now};
        this.queue=order.slice();this.step(0);return true;
    }
    step(index){
        if(!this.running)return;
        const key=this.queue[index],Reader=require('./d26e').Reader;
        const reader=this.reader=new Reader(this.signals,()=>{
            if(this.reader!==reader||!this.running)return;
            this.result[key]=reader.result;
            if(reader.job){this.change();return;}
            if(key==='download')this.observe(reader.result);
            this.reader=null;
            const state=reader.result.state;
            if(['offline','occupied','transport','noInterface','cancelled'].includes(state)){
                this.end();return;
            }
            // Negative RoutineControl answers do not echo the routine identifier.
            // Avoid attributing a late negative response to the next routine.
            if(key==='download'&&state==='timeout'){
                this.result.switch={state:'skipped'};
                index++;
            }
            if(key==='dtc'&&state==='ok'){
                for(const k of Object.keys(snapshots.codes)){
                    if(reader.result.matches.some(v=>v.code===snapshots.codes[k]))this.queue.push(k);
                }
            }
            if((state==='timeout'&&index>=2)||index+1===this.queue.length){this.end();return;}
            this.timer=setTimeout(()=>this.step(index+1),350);
            this.change();
        },key);
        reader.start();
    }
    end(){
        clearTimeout(this.timer);
        this.running=false;
        const ok=this.queue.filter(k=>this.result[k]&&this.result[k].state==='ok').length;
        this.result.state=ok===this.queue.length?'ok':ok?'partial':'failed';
        this.change();
    }
    cancel(){
        if(!this.running)return;
        clearTimeout(this.timer);this.running=false;
        if(this.reader){
            const r=this.reader;this.reader=null;
            r.cancel();this.result[r.key]=r.result;
        }
        this.result.state='cancelled';this.change();
    }
    reset(){this.cancel();this.result={state:'idle'};}
}
module.exports={Batch,positive,faults};
