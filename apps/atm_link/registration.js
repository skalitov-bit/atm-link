'use strict';
// Separate the two registration enums, BMW environment conditions and RIL denial causes.
const reasons=['Не определено','Нет сети','Нет соединения','Ошибка HTTP','Ответ сервера',
    'Сбой вызова','Ошибка приложения','Сертификат SSL','Отказ регистрации','Нет снимков iCAM',
    'Ошибка iCAM','Сбой отправки SMS','Сброс SIM в авиарежиме','Сервис недоступен',
    'Сбой шифрования','Сбой декодирования','Сбой передачи IP','Сбой DTMF'];
const states=['—','Нет регистрации','В сети','Поиск','Отказ','Роуминг','Роуминг вне сети','Готовность SOS'];
function hex(n){return '0x'+('0'+n.toString(16).toUpperCase()).slice(-2);}
function stored(v){return Number.isInteger(v)&&v>=1&&v<=7?v+' · '+states[v]:'—';}
function analyze(v,localization,history){
    const l=localization||{},n=l.network||{},dtc=l.dtc||{};
    const out={line:v.line===2?2:1,source:'Telephone.registerState',
        ims:{state:'notExposed'},rejectCause:{state:'notExposed'},
        sms:{state:'notExposed'},dlt:{state:'notExposed'}};
    for(const k of ['cs','ps'])if([0,1,2,3,4,5,10].includes(v[k]))out[k]=v[k];
    if(typeof v.code==='string'&&/^[1-9]\d{4,5}$/.test(v.code)){
        out.plmn=v.code;
        const rows=(history||[]).filter(r=>r.line===out.line&&r.code===v.code&&[0,1,2,3,4,5,10].includes(r.ps));
        out.psFrames=rows.length;
        out.deniedFrames=rows.filter(r=>r.ps===3).length;
    }
    const b=out.bmw={dtc:'03178A',state:l.state||'idle',records:[]};
    if(l.state==='reading'||l.state==='cancelled')return out;
    // B7F314 narrows the possible reasons in ATM2 018.003.020. Its domain
    // and time need not be those of any particular 03178A record.
    if(l.info&&l.info.state==='ok'&&(l.info.matches||[]).some(e=>e.code==='B7F314')){
        out.possibleReasons={basis:'B7F314',firmware:'018.003.020',ps:[7,8],cs:[2]};
    }
    if(n.state){
        b.state=n.state;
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
                b.records.push(x);
            }
            if(!b.records.length)b.state='noRecords';
        }
    }else if(dtc.state==='ok'){
        b.state=(dtc.matches||[]).some(x=>x.code==='03178A')?'noSnapshot':'noMatch';
    }else if(l.state&&l.state!=='idle')b.state=dtc.state||'unavailable';
    return out;
}
module.exports={analyze,stored,reasons};
