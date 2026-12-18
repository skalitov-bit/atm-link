'use strict';
// Separate the two registration enums, BMW environment conditions and RIL denial causes.
const N=require('./networks');
const M=require('./model');
const B=require('./b7f314');
const flags=['Последняя проверка выявила ошибку','Ошибка в этом цикле','Ожидает подтверждения','Подтверждена',
    'Тест не завершён после очистки','Ошибка после очистки','Тест не завершён в этом цикле','Запрошен индикатор'];
function faults(l){
    const res=[];
    for(const src of ['dtc','info']){
        const h=l[src];
        if(!h||h.state!=='ok')continue;
        for(const row of h.matches||[]){
            if(!['03178A','B7F314','610036'].includes(row.code))continue;
            const x={code:row.code,label:require('./localization').faults[row.code]};
            if(byte(row.status)){
                x.status=hex(row.status);
                if(byte(h.availability)){
                    x.mask=hex(h.availability);
                    x.flags=flags.filter((s,i)=>row.status&h.availability&(1<<i));
                }
            }
            res.push(x);
        }
    }
    return res;
}
function byte(n){return Number.isInteger(n)&&n>=0&&n<=255;}
const reasons=['Не определено','Нет сети','Нет соединения','Ошибка HTTP','Ошибка в ответе сервера',
    'Сбой вызова','Ошибка приложения','Сбой проверки SSL','Отказ регистрации','Нет снимков iCAM',
    'Ошибка iCAM','Сбой отправки SMS','Сброс SIM в авиарежиме','Сервис запрещён или прерван',
    'Сбой шифрования','Сбой декодирования','Сбой передачи IP','Сбой DTMF'];
const states=['—','Нет регистрации','В сети','Поиск','Отказ','Роуминг','Роуминг вне сети','Готовность SOS'];
function hex(n){return '0x'+('0'+n.toString(16).toUpperCase()).slice(-2);}
function stored(v){return Number.isInteger(v)&&v>=1&&v<=7?v+' · '+states[v]:'—';}
function analyze(v,localization,history){
    const l=localization||{},n=l.network||{},dtc=l.dtc||{};
    const out={b7f314:B.analyze(l),line:v.line===2?2:1,source:'Telephone.registerState',
        ims:{state:'notExposed'},rejectCause:{state:'notExposed'},
        sms:{state:'notExposed'},dlt:{state:'notExposed'}};
    for(const k of ['cs','ps'])if([0,1,2,3,4,5,10].includes(v[k]))out[k]=v[k];
    if(typeof v.code==='string'&&/^[1-9]\d{4,5}$/.test(v.code)){
        out.plmn=v.code;
        const rows=N.focus(v,history||[]).filter(r=>r.code===v.code&&[0,1,2,3,4,5,10].includes(r.ps));
        out.psFrames=rows.length;
        out.deniedFrames=rows.filter(r=>r.ps===3).length;
    }
    const b=out.bmw={dtc:'03178A',state:l.state||'idle',records:[]};
    out.liveLabels={ps:M.label(out,'ps'),cs:M.label(out,'cs')};
    function result(){
        out.russia=N.summarize(v,history,b);
        return out;
    }
    if(l.state==='reading'||l.state==='cancelled')return result();
    b.faults=faults(l);
    // B7F314 narrows the possible reasons in ATM2 018.003.020. Its domain
    // and time need not be those of any particular 03178A record.
    if(out.b7f314.state==='stored'){
        const codes=domain=>out.b7f314.possibleTriggers.filter(x=>x.domain===domain).map(x=>x.code);
        out.possibleReasons={basis:'B7F314',firmware:out.b7f314.referenceFirmware,ps:codes('PS'),cs:codes('CS')};
    }
    if(n.state){
        b.state=n.state;
        if(byte(n.nrc))b.nrc=hex(n.nrc);
        if(byte(n.snapshotStatus))b.snapshotStatus=hex(n.snapshotStatus);
        if(Number.isSafeInteger(n.at))b.readAt=n.at;
        if(n.state==='ok'){
            for(const r of n.records||[]){
                const x={record:r.record};
                if(Number.isInteger(r.cdReason)&&r.cdReason>=0&&r.cdReason<255)x.reason17F0=hex(r.cdReason);
                if(['PS','CS'].includes(r.domain))x.domain=r.domain;
                if(Number.isInteger(r.ps)&&Number.isInteger(r.cs)&&r.ps>=0&&r.ps<=15&&r.cs>=0&&r.cs<=15){
                    x.raw17F5=hex(r.cs*16+r.ps);
                    if(r.ps>=1&&r.ps<=7)x.ps=r.ps;
                    if(r.cs>=1&&r.cs<=7)x.cs=r.cs;
                }
                for(const k of ['mcc','mnc'])if(Number.isInteger(r[k])&&r[k]>0&&r[k]<=999)x[k]=r[k];
                const code=N.fromNumbers(x.mcc,x.mnc);
                if(code){x.plmn=code;if(N.name(code))x.name=N.name(code);}
                if(r.timeInvalid||r.eventTime&&r.eventTime.value==='2070-01-01T00:00')x.time17F1Invalid=true;
                else if(r.eventTime&&['text','packed'].includes(r.eventTime.encoding)&&/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(r.eventTime.value))
                    x.time17F1={encoding:r.eventTime.encoding,value:r.eventTime.value};
                if(byte(r.tech))x.tech17F3=r.tech;
                if(byte(r.rssiRaw))x.rssi17F4=r.rssiRaw;
                for(const k of ['info','task'])if(['PS','CS','data','freeze'].includes(r[k]))x[k]=r[k];
                if(r.labelConflict){x.labelConflict=true;delete x.domain;}
                b.records.push(x);
            }
            if(!b.records.length)b.state='noRecords';
        }
    }else if(dtc.state==='ok'){
        b.state=(dtc.matches||[]).some(x=>x.code==='03178A')?'noSnapshot':'noMatch';
    }else if(l.state&&l.state!=='idle'){
        b.state=dtc.state||'unavailable';
        if(byte(dtc.nrc))b.nrc=hex(dtc.nrc);
    }
    b.decoded=b.records.map(describe);
    return result();
}
const tags={PS:'PS · Данные',CS:'CS · Голос',data:'Соединение',freeze:'Зависание связи'};
function describe(x){
    return {record:x.record,reason:x.reason17F0?reasons[Number(x.reason17F0)]||'Неизвестный код':'—',
        domain:x.labelConflict?'Метки противоречат':tags[x.domain]||'Неизвестно',
        radio:N.radio[x.tech17F3]||'—',signal:byte(x.rssi17F4)&&![99,255].includes(x.rssi17F4)?String(x.rssi17F4):'—',
        ps:stored(x.ps),cs:stored(x.cs),info:tags[x.info]||'—',task:tags[x.task]||'—'};
}
module.exports={analyze,stored,reasons};
