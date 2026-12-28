'use strict';
// Manual, foreground-only request. The MGU status is never an acknowledgement from ATM2.
const fs=require('fs');
const {parse}=require('./model');
const {Pair,identifier}=require('./atm-provisioning');
const cooldown=120000;
function snapshot(pair){
    const atm=pair.d0ce||{},mgu=pair.mgu||{};
    return {at:pair.finishedAt,atm:identifier(atm.currentProvId),mgu:identifier(mgu.currentProvId),
        ota:identifier(mgu.otaID),smcc:/^\d{3}$/.test(atm.smcc)?atm.smcc:undefined,
        write:(pair.d0d3||{}).writeState};
}
function difference(a,b){
    return !a||!b?'unknown':a.toLowerCase()===b.toLowerCase()?'same':'changed';
}
function gate(raw){
    const data={};
    for(const k of ['provisioningUpdateState','updateStartable','isTestOTA'])
        Object.assign(data,parse(k,raw[k]));
    if(data.update===2)return {reason:'active'};
    if(![1,3,4].includes(data.update)||![0,1].includes(data.testOTA)||![0,1].includes(data.startable))
        return {reason:'noStatus'};
    if(data.testOTA)return {reason:'testMode'};
    if(!data.startable)return {reason:'disabled'};
    return {update:data.update};
}
class Ota{
    constructor(signals,watch,change,file,PairType,catalog){
        this.history=new (require('./ota-history').History)(catalog);
        this.signals=signals;this.watch=watch;this.change=change;this.file=file;
        this.PairType=PairType||Pair;this.target='ATM2';this.result={phase:'idle'};
        this.lastRequest=null;this.lastCheck=null;this.job=null;this.lastSent=0;
        try{
            const last=Number(fs.readFileSync(file,'utf8'));
            if(Number.isSafeInteger(last)&&last>0)this.lastSent=last;
        }catch(e){/* first use */}
    }
    remaining(now){return Math.max(0,Math.ceil((this.lastSent+cooldown-now)/1000));}
    view(now){
        return {target:this.target,result:this.result,cooldown:this.remaining(now),
            seconds:this.job?Math.max(0,Math.ceil((this.job.until-now)/1000)):0};
    }
    report(){
        if(!this.lastRequest&&!this.lastCheck)return;
        return JSON.parse(JSON.stringify({lastRequest:this.lastRequest,lastCheck:this.lastCheck,history:this.history.report()}));
    }
    release(j){
        if(j.targetProxy){j.targetProxy.close();j.targetProxy=null;}
    }
    finish(j,reason){
        if(!j||this.job!==j)return;
        this.job=null;
        if(j.pair)j.pair.cancel();
        this.release(j);
        const r=this.result;
        r.phase=r.sentAt?'finished':'blocked';
        r.reason=reason;r.finishedAt=Date.now();
        if(r.rpc==='calling')r.rpc='unknown';
        this.history.update(j.record,r);
        this.lastCheck=r.sentAt?null:r;
        this.change();
    }
    leave(){
        if(this.job)this.finish(this.job,this.result.sentAt?'observationStopped':'cancelled');
    }
    select(){
        if(this.job&&this.result.phase!=='confirm')return;
        this.leave();
        this.target=this.target==='ATM2'?'MGU':'ATM2';
        this.result={phase:'idle'};this.change();
    }
    async prepare(){
        if(this.job)return;
        const now=Date.now(),target=this.target;
        const j=this.job={until:now+30000,watch:this.watch()};
        const r=this.result={target,phase:'checking',startedAt:now,serviceId:target==='ATM2'?45212:45152};
        this.change();
        if(this.remaining(now))return this.finish(j,'cooldown');
        const active=()=>this.job===j&&Date.now()<j.until;
        try{
            if(!j.watch||!j.watch.readOtaGate)return this.finish(j,'noStatus');
            const check=gate(await j.watch.readOtaGate(active));
            if(!active())return;
            r.gate=check.reason||'ready';
            if(check.reason==='active'||check.reason==='noStatus')return this.finish(j,check.reason);
            if(target==='ATM2'){
                const p=await this.signals.openTelematicUpdate(active);
                if(!active()){if(p&&p.close)p.close();return;}
                if(p&&typeof p.requestUserUpdate==='function')j.targetProxy=p;
                r.available=!!j.targetProxy;
            }else r.available=typeof j.watch.requestUserUpdate==='function';
            this.read(j,'before',()=>{
                if(!r.available)return this.finish(j,'unavailable');
                if(check.reason)return this.finish(j,check.reason);
                if(!r.before.write||r.before.write==='undefined')return this.finish(j,'noStatus');
                if(r.before.write==='active')return this.finish(j,'active');
                if(target==='ATM2'&&!r.before.atm)return this.finish(j,'noId');
                j.ready=Date.now();j.until=j.ready+15000;r.phase='confirm';this.change();
            });
        }catch(e){this.finish(j,'noStatus');}
    }
    read(j,key,done){
        const r=this.result;
        const p=j.pair=new this.PairType(this.signals,()=>{
            if(this.job!==j||j.pair!==p||p.job)return;
            j.pair=null;
            r[key]=snapshot(p.result);
            done();
        });
        if(!p.start(null,j.watch))this.finish(j,'noStatus');
    }
    async confirm(){
        const j=this.job,r=this.result;
        if(!j||r.phase!=='confirm'||Date.now()-j.ready<1000)return;
        if(Date.now()>=j.until)return this.finish(j,'expired');
        r.phase='sending';this.change();
        const active=()=>this.job===j&&Date.now()<j.until;
        try{
            const check=gate(await j.watch.readOtaGate(active));
            if(!active())return;
            if(check.reason)return this.finish(j,check.reason);
            const target=r.target==='ATM2'?j.targetProxy:j.watch;
            const receipt=await target.requestUserUpdate(()=>{
                const now=Date.now();
                if(!active()||r.sentAt||this.remaining(now)||r.target!==this.target)return false;
                // Record before handing the single request to the native runtime. Never retry a timeout.
                try{fs.writeFileSync(this.file,String(now),{mode:384});}
                catch(e){this.finish(j,'storage');return false;}
                this.lastSent=now;j.until=now+120000;
                r.sentAt=now;r.rpc='calling';r.phase='monitor';r.initialState=check.update;
                this.lastRequest=r;this.lastCheck=null;
                j.record=this.history.begin(r);
                return true;
            });
            if(this.job!==j)return;
            if(!r.sentAt)return this.finish(j,'unavailable');
            r.rpc='returned';
            this.history.update(j.record,r,receipt);
        }catch(e){
            if(this.job!==j)return;
            if(!r.sentAt)return this.finish(j,'unavailable');
            r.rpc='unknown';
            this.history.update(j.record,r);
        }finally{
            this.release(j);this.change();
        }
    }
    observe(update){
        const r=this.result,j=this.job;
        if(!j||![1,2,3,4].includes(update))return;
        if(update===2&&(!r.sentAt||r.phase==='verifying'))return this.finish(j,r.sentAt?'stillActive':'active');
        if(r.phase!=='monitor')return;
        r.observedState=update;
        if(update===2){r.activeSeen=true;delete r.terminal;}
        if((update===3||update===4)&&(r.activeSeen||update!==r.initialState))
            r.terminal=update;
        this.change();
    }
    offline(){
        if(this.job&&!this.result.sentAt)this.finish(this.job,'unavailable');
    }
    changedGate(item){
        if(!this.job||this.result.sentAt||!['confirm','sending'].includes(this.result.phase))return;
        if(item.startable===0||item.testOTA===1)this.finish(this.job,item.startable===0?'disabled':'testMode');
    }
    tick(now){
        const j=this.job,r=this.result;
        if(!j)return;
        if(r.phase==='monitor'){
            if(now<j.until&&(!r.terminal||now-r.sentAt<10000))return;
            r.phase='verifying';j.until=now+25000;this.change();
            this.verify(j);return;
        }
        if(now>=j.until||now<r.startedAt)this.finish(j,r.phase==='confirm'?'expired':'timeout');
    }
    async verify(j){
        const r=this.result;
        try{
            const raw=await j.watch.readOtaGate(()=>this.job===j);
            if(this.job!==j)return;
            const update=parse('provisioningUpdateState',raw.provisioningUpdateState).update;
            if(update===2)return this.finish(j,'stillActive');
            if(![1,3,4].includes(update))return this.finish(j,'noStatus');
            r.finalState=update;
            this.read(j,'after',()=>{
                r.atmChange=difference(r.before.atm,r.after.atm);
                r.mguChange=difference(r.before.mgu,r.after.mgu);
                r.otaChange=difference(r.before.ota,r.after.ota);
                this.finish(j,'observed');
            });
        }catch(e){this.finish(j,'noStatus');}
    }
}
module.exports={Ota,gate,difference};
