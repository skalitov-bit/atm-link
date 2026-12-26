'use strict';
// MGU configuration and observations only. No raw fields or route signatures in the report.
const ip=require('./ip-tools');
const params=['http_response_timeout','http_request_processing_timeout','parallel_transfers'];
const own=(o,k)=>o&&Object.prototype.hasOwnProperty.call(o,k);
function policy(field,x){
    if(x&&typeof x==='object'){
        if(Array.isArray(x))return;
        if(own(x,field))x=x[field];
        if(field==='usefromsim'&&x&&typeof x==='object')x=own(x,'@enabled')?x['@enabled']:x.enabled;
    }
    if(!['boolean','number','string'].includes(typeof x))return;
    const value=String(x).trim().toLowerCase();
    if(field==='usefromsim')return ['1','true'].includes(value)?'sim':['0','false'].includes(value)?'provisioning':undefined;
    if(['ipv4only','ipv6only','ipv6preferred'].includes(value))return value;
}
function setting(section,field,formats){
    const row={section,field,sources:{},state:'missing'};
    for(const f of ['xml','json','map','query']){
        const x=(formats||{})[f];
        if(!x||!own(x,field))continue;
        row.sources[f]=policy(field,x[field])||'unrecognized';
    }
    const unique=Array.from(new Set(Object.values(row.sources).filter(x=>x!=='unrecognized')));
    if(unique.length>1)row.state='conflict';
    else if(unique.length){row.state='received';row.value=unique[0];}
    else if(Object.keys(row.sources).length)row.state='unrecognized';
    return row;
}
function response(r,n){
    if(!r||![0,'NO_ERROR'].includes(r.errorInfo))return r&&[1,'INVALID_EXPRESSION'].includes(r.errorInfo)?'invalidExpression':
        r&&[2,'NOT_YET_AVAILABLE'].includes(r.errorInfo)?'notReady':'unavailable';
    return Array.isArray(r.value)&&r.value.length===n?'ok':'format';
}
async function probe(channel,active,values,trace,key,context){
    const attempts=trace.attempts=[];
    // Query only policy flags, never APN strings or credentials.
    for(const [name,field] of [['gprs','usefromsim'],['modem','ip_version']]){
        const row=setting(name,field,values[name]);
        if(['received','conflict'].includes(row.state))continue;
        for(const sep of ['/','.']){
            if(!active())return;
            const expression=name+sep+field,attempt={expression,state:'pending'};
            attempts.push(attempt);
            try{
                const r=await channel.query([expression]);
                if(!active())return;
                attempt.state=response(r,1);
                if(attempt.state==='ok'){
                    let x=r.value[0];
                    if(typeof x==='string'&&x.length>1024){attempt.state='limit';break;}
                    if(typeof x==='string'&&/^\s*["{\[]/.test(x))x=JSON.parse(x);
                    const value=policy(field,x);
                    attempt.state=value?'received':x==null||x===''?'empty':'unrecognized';
                    if(value){attempt.value=value;break;}
                }
                if(!['invalidExpression','empty','unrecognized'].includes(attempt.state))break;
            }catch(e){if(active())attempt.state='unavailable';break;}
        }
    }
    if(!active())return;
    const repeated=trace.repeat={at:Date.now(),state:'pending'};
    try{
        const r=await channel.query(['routing_table','dumm']);
        if(!active())return;
        repeated.state=response(r,2);
        if(repeated.state!=='ok')return;
        const {sanitize}=require('./prov-format');
        const routes=sanitize('query',r.value[0],'routing_table',key);
        const dumm=sanitize('query',r.value[1],'dumm');
        const metrics=routes.metrics||{};
        repeated.at=Date.now();
        const current=context&&context();
        if(current&&[2,3].includes(current.profile))repeated.profile=current.profile;
        repeated.state=metrics.net&&metrics.net6?'received':'incomplete';
        repeated.dumm=require('./connectivity').routes({dumm:{query:dumm.value}},{}).dumm;
        for(const k of ['net','net6'])if(metrics[k])repeated[k]=metrics[k].total;
        // Kept only in this scope for comparing against the first response.
        trace.compare=first=>{
            for(const k of ['net','net6']){
                const a=first[k],b=metrics[k];
                if(a&&b)repeated[k+'Contents']=a.total!==b.total?'different':
                    ip.signature(a)&&ip.signature(b)?(ip.signature(a)===ip.signature(b)?'same':'different'):'unverified';
            }
        };
    }catch(e){if(active())repeated.state='unavailable';}
}
function finish(trace,values,routes,hints){
    const attempts=trace.attempts||[];
    const source=setting('gprs','usefromsim',values.gprs);
    const version=setting('modem','ip_version',{});
    const v=hints.modem&&hints.modem.ipVersion;
    if(v==='conflict')version.state='conflict';
    else if(policy('ip_version',v)){version.value=v;version.state='received';version.sources.section=v;}
    for(const row of [source,version]){
        const probe=attempts.find(a=>a.value&&a.expression.startsWith(row.section));
        if(probe){
            row.sources.point=probe.value;
            if(row.state==='conflict'||row.value&&row.value!==probe.value){row.state='conflict';delete row.value;}
            else{row.state='received';row.value=probe.value;}
        }
    }
    const repeat=trace.repeat||{state:'notRead'};
    if(trace.compare&&!routes.disagreement&&!routes.analysis.conflicts.length){
        trace.compare(routes.analysis);
        repeat.dummChanges=params.filter(k=>own(repeat.dumm,k)&&own(routes.dumm,k)&&repeat.dumm[k]!==routes.dumm[k]);
    }
    if(repeat.state==='pending')repeat.state='interrupted';
    for(const a of attempts)if(a.state==='pending')a.state='interrupted';
    routes.gprsHint.useFromSim=source.value?source.value==='sim':null;
    return {source:'MGU Provisioning',serviceApnRead:false,sourcePolicy:source,ipPolicy:version,attempts,repeat,
        observations:trace.observations,omitted:trace.omitted||0};
}
function received(trace,section,format,obj,current){
    if(!['routing_table','dumm'].includes(section))return;
    const row={at:Date.now(),section,format};
    if(current&&[2,3].includes(current.profile))row.profile=current.profile;
    if(section==='routing_table'){
        for(const k of ['net','net6'])if(obj.metrics&&obj.metrics[k])row[k]=obj.metrics[k].total;
    }else row.dumm=require('./connectivity').routes({dumm:{query:obj.value}},{}).dumm;
    if(trace.observations.length>=20){trace.observations.shift();trace.omitted=(trace.omitted||0)+1;}
    trace.observations.push(row);
}
function observe(log,v,at){
    const row={};
    for(const k of ['line','ps','rat','data','acmDevice','acmStatus','acmTech','phoneState','profile','update'])
        if(Number.isInteger(v[k])&&v[k]>=0&&v[k]<=255)row[k]=v[k];
    if(v.ipSummary){row.ipv4=v.ipSummary.ipv4;row.ipv6=v.ipSummary.ipv6;}
    const tag=JSON.stringify(row);
    if(log.last===tag)return;
    log.last=tag;
    if(log.events.length>=32){log.events.shift();log.omitted++;}
    log.events.push(Object.assign({at},row));
}
function report(log,link,prov,comparison,timeline){
    const p=prov.modem||{source:'MGU Provisioning',serviceApnRead:false};
    const current=link.traffic.after||{},prev=comparison.previous||{};
    const switches=timeline.events.filter(e=>!e.inferred&&e.kind==='switch'&&e.at>prev.at&&e.at<=link.at);
    const first=(p.observations||[]).find(e=>e.section==='routing_table'&&e.net!=null&&e.net6!=null);
    const repeat=p.repeat||{};
    const withinRead={state:'unverified'};
    if(first&&repeat.state==='received'&&first.at<=repeat.at){
        withinRead.from=first.at;withinRead.to=repeat.at;
        withinRead.netDelta=repeat.net-first.net;withinRead.net6Delta=repeat.net6-first.net6;
        withinRead.state=withinRead.netDelta||withinRead.net6Delta?'differentCounts':'sameCounts';
        if(first.profile&&repeat.profile)withinRead.sameSourceAtEndpoints=first.profile===repeat.profile;
    }
    const out={source:'MGU',withinRead,runtimeRoutesRead:false,activePdpRead:false,configuration:p,
        events:log.events,omitted:log.omitted,phoneState:(log.events[log.events.length-1]||{}).phoneState,
        sincePrevious:{state:comparison.state}};
    if(comparison.state==='compared'){
        const s=out.sincePrevious;
        s.from=prev.at;s.to=link.at;s.directSwitches=switches.length;
        s.profileBefore=prev.profile;s.profileNow=comparison.current.profile;
        s.dummChanges=comparison.dummChanges;s.net=comparison.net;s.net6=comparison.net6;
        s.sameNetwork=!!(link.home&&link.plmn&&prev.home&&prev.plmn)&&link.line===prev.line&&link.home===prev.home&&link.plmn===prev.plmn;
        if(s.sameNetwork&&prev.bmw&&current.bmw)s.bmw=require('./connectivity').traffic({at:prev.counterAt,bmw:prev.bmw},current).bmw;
        s.routeChange=[s.net,s.net6].some(x=>x.contents==='different')?'different':
            [s.net,s.net6].every(x=>x.contents==='same')?'same':'unverified';
        s.dummChanged=s.dummChanges.length>0;
        s.changeContext=s.routeChange!=='different'?'noConfirmedChange':s.directSwitches?'switchObserved':
            ![2,3].includes(s.profileBefore)||![2,3].includes(s.profileNow)?'sourceUnknown':
            s.profileBefore!==s.profileNow?'differentSources':'sameSourceAtEndpoints';
        s.cause='unverified';
    }
    return out;
}
module.exports={setting,policy,probe,finish,received,observe,report};
