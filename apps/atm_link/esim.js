'use strict';
// Project each callback before it enters the model. Never keep raw cards, metadata or NAD records.
const enums=require('./schema').enums;
const has=(o,k)=>o && typeof o==='object' && Object.prototype.hasOwnProperty.call(o,k);
function unwrap(o,k){
    for(let i=0;i<6 && o && typeof o==='object'&&!Array.isArray(o);i++){
        if(k&&has(o,k))o=o[k];
        else if(has(o,'value'))o=o.value;
        else if(has(o,'data'))o=o.data;
        else if(has(o,'name'))o=o.name;
        else break;
    }
    return o;
}
function num(v,lo,hi){
    v=unwrap(v);
    if(typeof v==='string' && /^-?\d{1,5}$/.test(v))v=Number(v);
    return Number.isInteger(v)&&v>=lo&&v<=hi?v:null;
}
function flag(v){
    v=unwrap(v);
    return v===true||v==='true'||v===1||v==='1'?true:
        v===false||v==='false'||v===0||v==='0'?false:null;
}
function code(key,v){
    const t=enums[key];
    v=unwrap(v);
    if(typeof v==='string'&&has(t,v))return t[v];
    const n=num(v,0,255);
    return Object.keys(t).some(k=>t[k]===n)?n:null;
}
function card(entry,i){
    const p=unwrap(entry,'CSimProfile')||{};
    return {index:i+1,status:code('CSimProfileStatus',p.profileStatus),locked:flag(p.lockStatus),
        pinRetries:num(p.currentPinRetries,0,254),pukRetries:num(p.currentPukRetries,0,254)};
}
function modem(v){
    const p=unwrap(v,'nadInfoStructure');
    if(!p||typeof p!=='object')return null;
    const out={};
    // Only the two short network codes and strictly formatted version text may pass.
    for(const k of ['smcc','smnc','firmwareVersion','manufacturerIdentification']){
        const raw=unwrap(p[k]);
        if(typeof raw!=='string')continue;
        const s=raw.replace(/\0+$/,'').trim();
        if(k==='smcc' && /^\d{3}$/.test(s))out.smcc=s;
        if(k==='smnc' && /^\d{2,3}$/.test(s))out.smnc=s;
        if(k==='firmwareVersion' && /^v?\d{1,3}([.-]\d{1,3}){1,3}$/i.test(s))out.version=s;
        if(k==='manufacturerIdentification' && /^(peiker|qualcomm|continental|harman|quectel|telit|sierra wireless|ublox|u-blox|thales|gemalto|bmw)$/i.test(s))out.vendor=s;
    }
    const sub=unwrap(p.imsi);
    require('./sim-evidence').nad(out,sub,unwrap(p.imei));
    return Object.keys(out).length||typeof sub==='string'||typeof p.imei==='string'?out:null;
}
function parse(field,raw){
    const v=unwrap(raw,field);
    switch(field){
    case 'profiles':
        if(!Array.isArray(v)||v.length>255||v.some(x=>!x||typeof x!=='object'||Array.isArray(x)))return null;
        return Array.from(v,card);
    case 'nadInfo':return modem(v);
    case 'status':return code('ProfileStatus',v);
    case 'lockStatus':return code('ProfileLockReason',unwrap(v,'lockReason'));
    case 'signalStrength':return num(v,-32768,32767);
    case 'dataEnabled':case 'roamingEnabled':case 'telephonyEnabled':return flag(v);
    default:return null;
    }
}
function extra(s,f){return f==='nadInfo'||s.name==='SimProfileSelector'||s.name==='EsimProxy';}
function source(rows,health,now,ttl){
    const result={state:'waiting'};
    let expired=false,bad=false;
    for(const key of Object.keys(rows)){
        const row=rows[key];
        if(now<row.t||now-row.t>ttl){expired=true;continue;}
        if(row.v===null){bad=true;continue;}
        result[key]=row.v;
        result.at=Math.max(result.at||0,row.t);
    }
    result.state=result.at!==undefined?'ok':health==='offline'?'offline':health==='failed'?'unavailable':
        bad?'unknown':expired?'stale':'waiting';
    return result;
}
function collect(list,bins,health,now,ttl){
    const result={modems:{}};
    for(const s of list){
        const b=bins[s.key],h=health[s.key];
        if(s.name==='Telephone'){
            result.modems[s.instance]=source(b.nadInfo?{nadInfo:b.nadInfo}:{},h,now,ttl);
        }else if(s.name==='SimProfileSelector'){
            const selector=source(b,h,now,ttl);
            if(selector.profiles){
                selector.count=selector.profiles.length;
                selector.enabled=selector.profiles.filter(p=>p.status===0).map(p=>p.index);
                if(!selector.count)selector.state='empty';
                else if(selector.profiles.some(p=>p.status===null))selector.state='partial';
            }
            result.selector=selector;
        }else if(s.name==='EsimProxy')result.proxy=source(b,h,now,ttl);
        const info=s.name==='Telephone'?result.modems[s.instance]:s.name==='EsimProxy'?result.proxy:
            s.name==='SimProfileSelector'?result.selector:null;
        if(!info)continue;
        const errors=s.fields.filter(f=>health[s.key+'#'+f]==='error');
        if(errors.length){
            info.failedFields=errors;
            if(info.state==='waiting')info.state='readError';
        }else if(info.state==='waiting'&&h==='ready')info.state='noValue';
    }
    return result;
}
module.exports={parse,extra,collect};
