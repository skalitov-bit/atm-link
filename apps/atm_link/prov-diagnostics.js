'use strict';
// Consume only sanitized values. Do not infer the vehicle configuration from DAS defaults.
const formats=['xml','json','map','query'];
const norm=k=>k.replace(/[^a-z0-9]/gi,'').toLowerCase();
function field(values,name,kind){
    const sources=[], distinct=new Set();
    let hidden=false,invalid=false;
    function take(v,source){
        if(Array.isArray(v)){v.forEach(x=>take(x,source));return;}
        if(v&&typeof v==='object'){
            const k=['#text','value','@value'].find(k=>Object.prototype.hasOwnProperty.call(v,k));
            if(k)take(v[k],source);else invalid=true;
            return;
        }
        if(v==null||v==='')return;
        if(v==='[redacted]'){hidden=true;return;}
        let s=String(v).toLowerCase();
        if(kind==='flag'&&/^(true|false|1|0|on|off|enabled|disabled|yes|no)$/.test(s)){
            s=/^(true|1|on|enabled|yes)$/.test(s);
        }else if(kind==='mode'&&/^(joynr|pinguin|auto|manual|default|none|mqtt|http|https|disabled)$/.test(s)){
            // Mode is reported only when explicitly supplied in the prov section.
        }else if(kind!=='start'||!/^(autostart|manual|foreground|background)$/.test(s)){
            invalid=true;return;
        }
        distinct.add(s);if(!sources.includes(source))sources.push(source);
    }
    for(const f of formats){
        const obj=values&&values[f];
        if(!obj||typeof obj!=='object')continue;
        for(const k of Object.keys(obj))if(norm(k)===norm(name))take(obj[k],f);
    }
    const state=distinct.size>1?'conflict':distinct.size?'received':hidden?'redacted':invalid?'unrecognized':'missing';
    return {state,sources,value:state==='received'?Array.from(distinct)[0]:null};
}
function diagnose(status,values,availability){
    const counts={received:0,empty:0,noResponse:0,other:0};
    for(const name of Object.keys(status.sections)){
        const row=status.sections[name];
        if(row.extra)continue;
        counts[['received','empty','noResponse'].includes(row.state)?row.state:'other']++;
    }
    const formatsBySection={};
    for(const name of ['prov','trigger_service']){
        const r=status.sections[name];
        const section=formatsBySection[name]={state:r.state};
        for(const f of formats)section[f]=r[f]||(f==='query'?'notRun':status.formats[f]?'noEvent':'notSubscribed');
    }
    const t=values.trigger_service;
    const valid=['available','notSeen','unknown','noConfig','noRuntime','timeout','error','notChecked'];
    return {source:'MGU',counts,formatsBySection,
        prov:{ota_reception_mode:modeResult(status,values)},
        trigger_service:{enabled:field(t,'enabled','flag'),allowed:field(t,'allowed','flag'),
            appStartType:field(t,'appStartType','start'),userLoginRequired:field(t,'userLoginRequired','flag')},
        ProvisioningTelematicECU:{serviceId:45212,instance:'1',state:valid.includes(availability)?availability:'unknown',
            methodCalled:false}};
}
function modeResult(status,values){
    const fromSection=field(values.prov,'ota_reception_mode','mode');
    if(fromSection.state!=='missing'||!status.modeRead)return fromSection;
    return field({query:{ota_reception_mode:status.modeRead.value}},'ota_reception_mode','mode');
}
// Single-value fallback never promotes a scalar to a received section.
async function readMode(channel,active,status,values){
    if(field(values.prov,'ota_reception_mode','mode').state!=='missing')return;
    const attempts=[];
    status.modeRead={attempts,value:null};
    for(const expression of ['prov/ota_reception_mode','prov.ota_reception_mode']){
        if(!active())return;
        const attempt={expression,state:'pending'};
        attempts.push(attempt);
        try{
            const r=await channel.query([expression]);
            if(!active())return;
            if(!r||![0,'NO_ERROR'].includes(r.errorInfo)){
                attempt.state=r&&[1,'INVALID_EXPRESSION'].includes(r.errorInfo)?'invalidExpression':
                    r&&[2,'NOT_YET_AVAILABLE'].includes(r.errorInfo)?'notReady':'unavailable';
                if(attempt.state==='invalidExpression')continue;
                return;
            }
            if(!Array.isArray(r.value)||r.value.length!==1){attempt.state='format';return;}
            let v=r.value[0];
            if(v==null||v===''){attempt.state='empty';continue;}
            if(typeof v==='string'){
                if(v.length>1024){attempt.state='limit';return;}
                if(/^\s*(?:\{|\[|")/.test(v))v=JSON.parse(v);
            }
            if(v&&typeof v==='object'&&!Array.isArray(v))v=v.ota_reception_mode;
            const mode=typeof v==='string'?field({query:{ota_reception_mode:v.trim()}},'ota_reception_mode','mode'):null;
            attempt.state=mode&&mode.value?'received':'unrecognized';
            if(mode&&mode.value){status.modeRead.value=mode.value;return;}
        }catch(e){if(active())attempt.state='unavailable';return;}
    }
}
module.exports={diagnose,readMode};
