'use strict';
// Capture the MGU provider's view, never kernel routes. Preserve the time of the
// source notification separately from dispatch and receipt of the actual read.
const {sanitize}=require('./prov-format'),ip=require('./ip-tools');
const {routes}=require('./connectivity');
const limit=16;
const fields=['http_response_timeout','http_request_processing_timeout','parallel_transfers'];
const states=['pending','received','partial','empty','timeout','superseded','offline','interrupted',
    'unavailable','invalidExpression','notReady','format','limited','clockChanged'];
const valid=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
const label=n=>n===2?'DAS':n===3?'OTA':undefined;
function clean(x,local){
    if(!x||!valid(x.at,8640000000000000)||!x.at||!label(x.profile)||
        !['initial','switch'].includes(x.kind)||!states.includes(x.state))return;
    if(x.kind==='switch'&&(!label(x.from)||x.from===x.profile))return;
    const r={at:x.at,kind:x.kind,profile:x.profile,state:x.state};
    if(x.kind==='switch')r.from=x.from;
    for(const k of ['requestedAt','finishedAt'])if(valid(x[k],8640000000000000)&&x[k]>=x.at)r[k]=x[k];
    if(['received','partial'].includes(x.state)){
        for(const k of ['net','net6']){
            if(valid(x[k],4096))r[k]=x[k];
            const tag=x[k+'Tag'];
            if(local&&typeof tag==='string'&&/^[a-f0-9]{64}$/.test(tag))r[k+'Tag']=tag;
        }
        if(r.net==null||r.net6==null)r.state='partial';
        r.dumm={};
        for(const k of fields)if(x.dumm&&valid(x.dumm[k],999999))r.dumm[k]=x.dumm[k];
    }
    return r;
}
function decode(reply,key){
    if(!reply||![0,'NO_ERROR'].includes(reply.errorInfo))return {state:reply&&[1,'INVALID_EXPRESSION'].includes(reply.errorInfo)?
        'invalidExpression':reply&&[2,'NOT_YET_AVAILABLE'].includes(reply.errorInfo)?'notReady':'unavailable'};
    if(!Array.isArray(reply.value)||reply.value.length!==2)return {state:'format'};
    const table=sanitize('query',reply.value[0],'routing_table',key);
    if(table.state!=='received')return {state:table.state==='empty'?'empty':'format'};
    const out={state:'partial',dumm:{}};
    for(const k of ['net','net6']){
        const metric=(table.metrics||{})[k];
        if(!metric)continue;
        out[k]=metric.total;
        const tag=ip.signature(metric);
        if(tag)out[k+'Tag']=tag;
    }
    if(out.net!=null&&out.net6!=null)out.state='received';
    try{
        const data=sanitize('query',reply.value[1],'dumm');
        out.dumm=routes({dumm:{query:data.value}},{}).dumm;
    }catch(e){/* DUMM may be absent even when both route lists were returned. */}
    return out;
}
function compare(a,b){
    const c={previousAt:a.at,previousSource:label(a.profile),dummChanges:[]};
    for(const k of ['net','net6']){
        const delta=b[k]-a[k],tag=k+'Tag';
        c[k]={delta,contents:delta?'different':a[tag]&&b[tag]?(a[tag]===b[tag]?'same':'different'):'unverified'};
    }
    c.dummChanges=fields.filter(k=>a.dumm[k]!=null&&b.dumm[k]!=null&&a.dumm[k]!==b.dumm[k]);
    return c;
}
class RouteCapture{
    constructor(change,key,timeout){
        this.change=change;this.key=key;this.timeout=timeout||2600;
        this.rows=[];this.recent=[];this.job=null;
    }
    load(rows){
        if(!Array.isArray(rows))return;
        this.rows=rows.slice(-limit).map(x=>clean(x,true)).filter(Boolean);
        for(const r of this.rows)if(r.state==='pending')r.state='interrupted';
    }
    cancel(state){
        if(this.job)this.job.finish({state:state||'interrupted'});
    }
    clear(){this.cancel();this.rows=[];this.recent=[];}
    capture(event,read){
        if(event.inferred||!['initial','switch'].includes(event.kind)||!label(event.profile))return;
        this.cancel('superseded');
        const row=clean(Object.assign({},event,{state:'pending'}),true);
        if(!row)return;
        this.rows.push(row);
        if(this.rows.length>limit)this.rows.shift();
        this.change();
        const job=this.job={};
        const active=()=>this.job===job;
        const finish=job.finish=result=>{
            if(!active())return;
            this.job=null;clearTimeout(job.timer);
            const now=Date.now();
            if(now<(row.requestedAt||row.at))result={state:'clockChanged'};
            else if(now-row.at>=this.timeout&&['received','partial'].includes(result.state))result={state:'timeout'};
            Object.assign(row,result,{finishedAt:now});
            this.change();
        };
        this.recent=this.recent.filter(t=>row.at>=t&&row.at-t<10000);
        if(this.recent.length>=8)return finish({state:'limited'});
        if(typeof read!=='function')return finish({state:'unavailable'});
        this.recent.push(row.at);
        job.timer=setTimeout(()=>finish({state:'timeout'}),this.timeout);
        const dispatch=()=>{
            if(!active())return false;
            const now=Date.now();
            if(now<row.at||now-row.at>=this.timeout){finish({state:now<row.at?'clockChanged':'timeout'});return false;}
            row.requestedAt=now;
            return true;
        };
        try{
            Promise.resolve(read(dispatch)).then(reply=>{
                if(!active())return;
                if(row.requestedAt==null)return finish({state:'unavailable'});
                try{finish(decode(reply,this.key()));}catch(e){finish({state:'format'});}
            },()=>finish({state:'unavailable'}));
        }catch(e){finish({state:'unavailable'});}
    }
    summary(){
        let previous=null;
        const records=this.rows.map(r=>{
            const item=clean(r,false);
            item.source=label(r.profile);
            if(r.from)item.fromSource=label(r.from);
            if(item.finishedAt!=null)item.elapsedMs=item.finishedAt-r.at;
            if(item.state==='received'){
                if(previous&&previous.at<=r.at)item.comparison=compare(previous,r);
                previous=r;
            }
            return item;
        });
        return {source:'MGU Provisioning.getValueJSON',runtimeRoutesRead:false,limit,records,
            switches:records.filter(r=>r.kind==='switch').length,
            capturedSwitches:records.filter(r=>r.kind==='switch'&&r.state==='received').length};
    }
}
module.exports={RouteCapture};
