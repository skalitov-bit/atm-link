'use strict';
const iface='de.bmw.infotainment.systemfunctions.diagnostics.job.SysInfra.DiagSysInfraLogTrace';
const names=['DEAKTIVIERT_DURCH_KILOMETERSTAND_ODER_SWT','VERFUEGBAR_NACH_KILOMETERSTAND_ABER_NICHT_AKTIVIERT',
    'VON_SWT_VERFUEGBAR_ABER_NICHT_AKTIVIERT','AKTIVIERT','LAEUFT_NICHT_ABER_TRACES_VERFUEGBAR'];
function value(o){
    if(o&&typeof o==='object')return o.value===undefined?o.name:o.value;
    return o;
}
function decode(reply,handle){
    if(!reply||value(reply.handleOut)!==handle)return {state:'format'};
    const err=value(reply.AppErrorType);
    if(err!==256&&err!=='DF_OK')return {state:err===undefined?'format':'rejected'};
    const v=value(reply.STAT_INTERNAL_TRACE);
    const code=typeof v==='string'?names.indexOf(v):v;
    if(v===255||v==='WERT_UNGUELTIG')return {state:'invalid'};
    return Number.isInteger(code)&&code>=0&&code<5?{state:'ok',code}:{state:'format'};
}
class Inbox{
    constructor(signals,change){
        this.signals=signals;this.change=change;this.trace={state:'idle'};this.job=null;this.last=null;this.handle=0;
    }
    start(){
        const at=Date.now();
        if(this.job||(this.last!==null&&at>=this.last&&at-this.last<10000))return false;
        this.last=at;
        const handle=++this.handle;
        const job=this.job={};this.trace={state:'reading',at};
        const active=()=>this.job===job;
        const finish=r=>{
            if(!active())return;
            this.job=null;clearTimeout(job.timer);clearInterval(job.poll);
            this.trace=Object.assign({at},r);this.change();
        };
        job.timer=setTimeout(()=>finish({state:'timeout'}),6000);
        job.cancel=()=>finish({state:'cancelled'});
        const run=async()=>{
            if(!this.channel||this.channel.error)this.channel=await this.signals.watch(iface,'Inst1',{},null,{});
            const ch=this.channel;
            if(!active())return;
            if(!ch||!ch.traceStatus)return finish({state:'noInterface'});
            const read=()=>{
                if(!active()||!ch.available)return;
                clearInterval(job.poll);
                Promise.resolve().then(()=>ch.traceStatus(handle,active)).then(reply=>finish(decode(reply,handle)))
                    .catch(()=>finish({state:'transport'}));
            };
            job.poll=setInterval(read,100);read();
        };
        run().catch(()=>finish({state:'noInterface'}));return true;
    }
    cancel(){if(this.job)this.job.cancel();}
    reset(){this.cancel();this.trace={state:'idle'};}
    summary(){
        return {source:'ATM2',live:{state:'notExposed'},content:{state:'notExposed'},mguTrace:this.trace};
    }
}
module.exports={Inbox,decode};
