'use strict';
// A provisioning read is an observation of the MGU provider, not a dump of ATM RAM.
const forms=['relative','root','signed','bmwprov','jsonPath','dot'];
const states={NO_ERROR:'ok',INVALID_EXPRESSION:'invalidExpression',NOT_YET_AVAILABLE:'notReady',
    0:'ok',1:'invalidExpression',2:'notReady'};
function field(value,name){
    if(typeof value==='string'){
        if(value.length>4096)return undefined;
        if(/^\s*[\[{"<]/.test(value)){
            if(value.startsWith('<'+name+'>')&&value.endsWith('</'+name+'>'))
                return value.slice(name.length+2,-name.length-3);
            try{value=JSON.parse(value);}catch(e){return undefined;}
        }
    }
    if(value&&typeof value==='object'&&!Array.isArray(value)){
        if(Object.keys(value).length!==1)return undefined;
        value=Object.prototype.hasOwnProperty.call(value,name)?value[name]:value.value;
    }
    if(Array.isArray(value)&&value.length===1)value=value[0];
    if(value===null)return '';
    return typeof value==='string'||Number.isSafeInteger(value)?String(value):undefined;
}
function list(value){
    const s=field(value,'mcc');
    if(s==='')return {state:'empty'};
    // Java compares exact tokens after split(","). Never trim or extract MCCs
    // from arbitrary strings, large numbers, nested documents or multiple sets.
    if(!s||!/^\d{3}(,\d{3}){0,255}$/.test(s))return {state:'format'};
    return {state:'ok',mccs:Array.from(new Set(s.split(','))).sort()};
}
function parse(reply,scalar,single){
    if(!reply||typeof reply!=='object')return {state:'format'};
    const code=reply.errorInfo;
    const state=Object.prototype.hasOwnProperty.call(states,code)?states[code]:'format';
    if(state!=='ok')return {state};
    if(scalar)return list(reply.value);
    const v=reply.value;
    if(single)return Array.isArray(v)&&v.length===1?list(v[0]):{state:'format'};
    if(!Array.isArray(v)||v.length!==5)return {state:'format'};
    const r=list(v[0]),direct=list(v[4]);
    const result={state:r.state};
    if(r.mccs)result.mccs=r.mccs;
    if(direct.mccs){
        if(r.mccs&&r.mccs.join()!==direct.mccs.join())return {state:'conflict'};
        if(!r.mccs){result.directMccs=direct.mccs;result.state='directOnly';}
    }
    for(const [index,name,key] of [[1,'number_profile_download_retries','retries'],
        [2,'timer_profile_download','timer'],[3,'networkRegistrationTimerNAD','control']]){
        const s=field(v[index],name);
        if(/^\d{1,6}$/.test(s))result[key]=key==='control'?true:Number(s);
    }
    return result;
}
function combine(multi,single){
    const out=Object.assign({},multi);
    if(single&&single.mccs){
        if(multi.state==='conflict'||[multi.mccs,multi.directMccs].some(a=>a&&a.join()!==single.mccs.join())){
            delete out.mccs;delete out.directMccs;out.state='conflict';
        }else{
            out.state='ok';out.mccs=single.mccs;delete out.directMccs;
        }
    }
    return out;
}
function assess(v,profiles,loc,at,history){
    const result={};
    if(v.line===1){
        if(/^[1-9]\d{4,5}$/.test(v.code))result.observedMcc=v.code.slice(0,3);
        if([0,1,2,3,4,5,10].includes(v.cs))result.cs=v.cs;
        if([0,1,2,3,4,5,10].includes(v.ps))result.ps=v.ps;
    }
    if([0,1,2,3].includes(v.profile))result.source=v.profile;
    if(result.cs!==undefined)result.voiceGate=[1,4,10].includes(result.cs)?'compatible':'imsUnknown';
    if(result.observedMcc&&Array.isArray(history)){
        const relevant=history.filter(x=>x.line===1&&x.at<=at&&typeof x.code==='string'&&
            x.code.slice(0,3)===result.observedMcc&&Number.isInteger(x.cs));
        if(relevant.length)result.history={frames:relevant.length,from:relevant[0].at,
            to:relevant[relevant.length-1].at,fullVoiceSeen:relevant.some(x=>x.cs===1||x.cs===4)};
    }
    const fresh=o=>o&&o.state==='ok'&&Number.isSafeInteger(o.at)&&o.at<=at&&at-o.at<=300000;
    const mcc=result.observedMcc;
    if(fresh(profiles)&&mcc&&Array.isArray(profiles.slots)&&profiles.slots.length){
        if(profiles.slots.some(o=>o.mcc===mcc))result.cacheMatch=true;
        else if(profiles.slots.every(o=>o.mcc))result.cacheMatch=false;
    }
    if(loc&&fresh(loc.download)){
        result.download=loc.download.status;
        if(/^[1-9]\d\d$/.test(loc.download.targetMcc))result.targetMcc=loc.download.targetMcc;
    }
    return result;
}
class Probe{
    constructor(change){
        this.change=change;this.last=null;this.job=null;this.result={state:'idle'};
    }
    start(channel,v,profiles,loc,history){
        const at=Date.now();
        if(this.job||(this.last!==null&&at>=this.last&&at-this.last<10000))return false;
        this.last=at;
        const job=this.job={};
        const context=assess(v,profiles,loc,at,history);
        this.result={state:'reading',at,context,attempts:[]};
        const active=()=>this.job===job;
        const finish=state=>{
            if(!active())return;
            clearTimeout(job.timer);this.job=null;this.result.state=state;
            this.result.finishedAt=Date.now();
            if(state==='ok'&&context.observedMcc)this.result.listMatch=this.result.mccs.includes(context.observedMcc);
            this.change();
        };
        job.finish=finish;
        job.timer=setTimeout(()=>finish('timeout'),15000);
        const run=async()=>{
            if(!channel||!channel.readSubscription)return finish('noInterface');
            if(channel.available===false)return finish('offline');
            const attempt=async(i,scalar,single)=>{
                let r;
                try{r=parse(await channel.readSubscription(i,scalar,active,single),scalar,single);}
                catch(e){r={state:'transport'};}
                if(active())this.result.attempts.push({form:forms[i],method:scalar?'getValue':'getValueJSON',fields:scalar||single?1:5,state:r.state});
                return r;
            };
            let last='invalidExpression';
            for(let i=0;i<forms.length;i++){
                if(!active())return;
                const m=await attempt(i,false);
                if(!active())return;
                if(m.state==='notReady')return finish('notReady');
                const s=await attempt(i,true);
                if(!active())return;
                let r=combine(m,s);
                // One unsupported companion field may invalidate a whole array.
                if((m.state==='invalidExpression'||m.state==='format')&&
                    s.state!=='ok'&&s.state!=='notReady'){
                    const first=await attempt(i,false,true);
                    if(!active())return;
                    if(first.state==='notReady')return finish('notReady');
                    if(first.state!=='invalidExpression')r=first;
                }
                if(r.control)this.result.control=true;
                if(r.timer!==undefined)this.result.timer=r.timer;
                if(r.retries!==undefined)this.result.retries=r.retries;
                if(r.state==='ok'||r.state==='conflict'){
                    this.result.form=forms[i];
                    if(this.result.directMccs&&r.mccs&&this.result.directMccs.join()!==r.mccs.join()){
                        delete this.result.directMccs;
                        return finish('conflict');
                    }
                    delete this.result.directMccs;
                    if(r.mccs)this.result.mccs=r.mccs;
                    return finish(r.state);
                }
                if(r.directMccs)this.result.directMccs=r.directMccs;
                if(s.state==='notReady')return finish('notReady');
                if(s.state==='transport'&&m.state==='transport')return finish('transport');
                for(const state of ['transport','format','empty','directOnly']){
                    if(m.state===state||s.state===state||r.state===state){
                        if(last==='invalidExpression'||state==='empty'||state==='directOnly')last=state;
                    }
                }
            }
            finish(this.result.directMccs?'directOnly':last);
        };
        run().catch(()=>finish('transport'));return true;
    }
    cancel(){if(this.job)this.job.finish('cancelled');}
    reset(){this.cancel();this.result={state:'idle'};}
}
module.exports={parse,combine,assess,Probe};
