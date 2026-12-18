'use strict';
// A numeric Russian MNC in a BMW snapshot loses leading zeros. Preserve the
// observed string separately and never manufacture a PLMN for unknown MCC/MNC.
const labels={'25001':'МТС','25002':'МегаФон','25011':'Yota','25020':'t2','25099':'Билайн'};
const radio=['—','GSM','GSM Compact','3G','EDGE','HSDPA','HSUPA','HSPA','LTE'];
const liveRadio=['GSM','GSM Compact','3G','EDGE','HSDPA','HSUPA','HSPA','LTE','5G'];
const labelsByField={'Paket Switch':'PS','Voice Switch':'CS','Circuit Switch':'CS',
    'Data Connection':'data','Connection Freeze':'freeze'};
function name(code){return Object.prototype.hasOwnProperty.call(labels,code)?labels[code]:undefined;}
function fromNumbers(mcc,mnc){
    if(mcc!==250||!Number.isInteger(mnc)||mnc<1||mnc>999)return undefined;
    return '250'+(mnc<10?'0':'')+mnc;
}
function ru(s){
    if(typeof s!=='string'||!/^250\d{2,3}$/.test(s))return undefined;
    // Keep an explicit three-digit MNC distinct from an observed two-digit one.
    if(Number(s.slice(3))===0)return undefined;
    return s;
}
function home(s){return typeof s==='string'&&/^[1-9]\d{4,5}$/.test(s)?s:undefined;}
function focus(v,rows){
    const line=v.line===2?2:1,own=home(v.home);
    return rows.filter(x=>x.line===line&&home(x.home)===own);
}
function tally(){
    return {frames:0,psKnown:0,psDenied:0,psRegistered:0,csKnown:0,csDenied:0,csSos:0,csRegistered:0,radio:[]};
}
function summarize(v,history,bmw){
    const pool=new Map(),rows=focus(v,history||[]);
    const out={line:v.line===2?2:1,memory:bmw.state,unassigned:0,networks:[]};
    if(home(v.home))out.home=v.home;
    function entry(code){
        if(!pool.has(code))pool.set(code,{plmn:code,live:tally(),stored:{knownReasons:0,ps:0,cs:0,unknown:0,resets:0,records:[]}});
        if(name(code))pool.get(code).name=name(code);
        return pool.get(code);
    }
    for(const r of rows){
        const code=ru(r.code);
        if(!code)continue;
        const t=entry(code).live;
        t.frames++;
        if(Number.isSafeInteger(r.at)&&r.at>0){
            if(!t.firstAt)t.firstAt=r.at;
            t.lastAt=r.at;
        }
        for(const k of ['ps','cs']){
            if(![0,1,2,3,4,5,10].includes(r[k]))continue;
            t[k+'Known']++;
            if(r[k]===3){
                t[k+'Denied']++;
                if(Number.isSafeInteger(r.at)&&r.at>0)t[k+'LastDeniedAt']=r.at;
            }
            if(r[k]===1||r[k]===4)t[k+'Registered']++;
        }
        if(r.cs===10)t.csSos++;
        if(Number.isInteger(r.rat)&&liveRadio[r.rat]&&!t.radio.includes(liveRadio[r.rat]))t.radio.push(liveRadio[r.rat]);
        if(Number.isInteger(r.rssi)&&r.rssi>=0&&r.rssi<=31){
            if(t.minSignal===undefined||r.rssi<t.minSignal)t.minSignal=r.rssi;
            if(t.maxSignal===undefined||r.rssi>t.maxSignal)t.maxSignal=r.rssi;
        }
    }
    if(bmw.state==='ok')for(const x of bmw.records){
        const code=fromNumbers(x.mcc,x.mnc);
        if(!code){if(x.reason17F0==='0x08'&&(!x.mcc||x.mcc===250))out.unassigned++;continue;}
        const t=entry(code).stored;
        t.records.push(x.record);
        if(x.reason17F0&&Number(x.reason17F0)>=1&&Number(x.reason17F0)<=17)t.knownReasons++;
        if(x.reason17F0==='0x08')t[x.domain==='PS'?'ps':x.domain==='CS'?'cs':'unknown']++;
        if(x.reason17F0==='0x0C')t.resets++;
    }
    out.networks=Array.from(pool.values()).sort((a,b)=>a.plmn<b.plmn?-1:1);
    return out;
}
module.exports={name,fromNumbers,ru,home,focus,summarize,radio,labelsByField};
