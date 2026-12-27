'use strict';
const modem=require('./modem');
const {diagnose,readMode}=require('./prov-diagnostics');
const {sanitize,xml}=require('./prov-format');
// ProvisioningAtm2 tag sets, DAS resources and ProvisioningJoynrHandler.
// The ID7 catalog has no method to enumerate sections or request an original file.
const sections=Object.freeze([
    'subscription_settings','modem','volte','gprs','proxy','joynr','necema','eCallLog','eCallAudio',
    'satelic','EraGlonass','encryption','lsc','lsc_otd','QoS_settings','remote_door_unlock',
    'remote_door_lock','vehicle_finder','remote_climate_timer','remote_climate_now','remote_light_flash',
    'remote_horn_blow','remote_charging_profile','remote_360','remote_engine_start','remote_valet_mode_control',
    'remote_observer','pinguin','carsharing_service','gps_xtra','mqtt_bridge','secure_time','ecall','push',
    'wifi','smart_connectivity_map','rtm','rs_play_protection','ews','wakeup_via_sos_button',
    'firewall','dns','Firewall_Log',
    'prov','trigger_service','main_app','routing_table','x_call','ts_diagnostic_service',
    'oapcontroller','oap-cdc-2018','cdc_jobmanager','dumm'
]);
const formats=['xml','json','map','query'];
const {identifier}=require('./atm-provisioning');
function collectMeta(meta,k,v){
    if(v&&typeof v==='object'&&Object.prototype.hasOwnProperty.call(v,'value'))v=v.value;
    if(k==='otaID')meta.otaID=identifier(v);
    else if(v&&typeof v==='object'){
        meta.attributesAt=Date.now();
        meta.currentProvId=identifier(v.currentProvId);
        if(typeof v.ecu==='string'){
            const ecu=v.ecu.replace(/[\0 ]+$/g,'').trim();
            if(/^[a-zA-Z][a-zA-Z0-9_.-]{0,11}$/.test(ecu))meta.ecu=ecu;
        }
        if(/^\d{3}$/.test(String(v.smcc)))meta.smcc=String(v.smcc);
        if(/^\d{2,3}$/.test(String(v.smnc)))meta.smnc=String(v.smnc);
    }
    meta[k+'State']=v===undefined||v===null||v===''?'empty':
        (k==='otaID'?meta.otaID:meta.currentProvId)?'received':'idUnavailable';
}
function documents(status,values,original){
    const filtered=!original;
    const json=Object.create(null),lines=['<?xml version="1.0" encoding="UTF-8"?>','<provisioning source="MGU" filtered="'+filtered+'">'];
    for(const name of Object.keys(values)){
        const v=values[name],row=status.sections[name];
        const fromXML=row.xmlSource,fromJSON=row.jsonSource;
        json[name]={source:fromJSON,data:v[fromJSON]};
        lines.push('  <section name="'+name+'" source="'+fromXML+'">'+xml(v[fromXML])+'</section>');
    }
    lines.push('</provisioning>');
    const details=JSON.stringify({source:'MGU',filtered,originalDocument:false,xmlText:original&&original.xmlText,
        diagnostics:status.diagnostics,networkHints:status.networkHints,sections:status.sections,formats:values});
    return {details,xml:lines.join('\n')+'\n',json:JSON.stringify({source:'MGU',filtered,sections:json})+'\n'};
}
class Collector{
    constructor(signals,change,timing,routeKey,context){
        this.context=context;
        this.routeKey=routeKey;
        this.signals=signals;this.change=change;this.last=null;
        this.timing=timing||{limit:24000,windows:[6500,4000]};
        this.reset();
    }
    reset(){this.cancel();this.result={state:'idle'};this.docs=null;}
    cancel(){if(this.job)this.job.finish('cancelled');}
    start(personal){
        if(this.job)return false;
        this.last=Date.now();this.docs=null;
        const s=this.result={state:'reading',at:this.last,source:'MGU',filtered:true,originalDocument:false,
            enumeration:'knownSectionsOnly',known:sections.length,received:0,redacted:0,formats:{},metadata:{},
            groups:[],sections:Object.create(null)};
        for(const n of sections)s.sections[n]={state:'noResponse'};
        const job=this.job={},trace={observations:[]};
        const active=()=>this.job===job;
        let channel,used=0,events=0,availability='notChecked';
        const metrics=Object.create(null),hints=Object.create(null),values=Object.create(null),counts=Object.create(null);
        const finish=job.finish=reason=>{
            if(!active())return;
            this.job=null;
            clearTimeout(job.deadline);clearTimeout(job.window);
            if(job.wake)job.wake();
            if(channel)channel.close();
            if(reason==='cancelled'){this.result={state:reason};this.docs=null;return;}
            s.finishedAt=Date.now();s.stop=reason;
            if(s.networkSettings)for(const a of s.networkSettings.attempts)if(a.state==='pending')a.state='unfinished';
            let knownReceived=0,usable=0;
            for(const name of Object.keys(values)){
                const entry=s.sections[name],v=values[name];
                const has=k=>Object.prototype.hasOwnProperty.call(v,k);
                entry.xmlSource=['xml','json','query','map'].find(has);
                entry.jsonSource=['json','query','xml','map'].find(has);
                entry.kept=entry.redacted=0;
                for(const key of new Set([entry.xmlSource,entry.jsonSource])){
                    const tally=counts[name][key];
                    entry.kept+=tally.kept;entry.redacted+=tally.hidden;
                }
                s.redacted+=entry.redacted;
                if(sections.includes(name))knownReceived++;
                if(entry.kept>0||name==='routing_table'&&Object.values(metrics).some(group=>
                    Object.values(group).some(f=>f.recognized>0)))usable++;
            }
            s.knownReceived=knownReceived;s.usable=usable;
            s.state=s.received?(knownReceived===s.known&&usable===s.received&&!s.limited?'ok':'partial'):
                reason==='complete'?'noData':reason;
            s.diagnostics=diagnose(s,values,availability);
            s.networkHints=require('./backend').merge(hints);
            s.routes=require('./connectivity').routes(values,s.sections);
            s.routes.analysis=require('./ip-tools').combine(metrics);
            s.modem=modem.finish(trace,values,s.routes,s.networkHints);
            this.docs=documents(s,values);
            this.change();
        };
        const context=this.context;
        const routeKey=this.routeKey&&this.routeKey();
        function receive(fmt,n,raw){
            if(!active()||!formats.includes(fmt)||typeof n!=='string')return;
            if(++events>400){s.limited=true;return;}
            if(!s.sections[n]){
                // Only accept additional named sections actually delivered by the provider.
                if(!/^[A-Za-z][A-Za-z_]{0,47}$/.test(n)||Object.keys(s.sections).length>=64)return;
                s.sections[n]={state:'noResponse',extra:true};
            }
            const entry=s.sections[n];
            if(fmt==='query'&&values[n]&&values[n].json!==undefined)return;
            let obj;
            try{obj=sanitize(fmt,raw,n,routeKey,!!personal);}catch(e){obj={state:'format'};}
            if(obj.state==='received'){
                const size=Buffer.byteLength(JSON.stringify(obj.value));
                if(size>65536||used+size>524288){s.limited=true;obj={state:'limit'};}
                else{
                    if(personal)personal.section(n,fmt,obj.tree,raw);
                    used+=size;
                    if(!values[n]){values[n]=Object.create(null);counts[n]=Object.create(null);s.received++;}
                    values[n][fmt]=obj.value;
                    if(!hints[n])hints[n]=Object.create(null);
                    hints[n][fmt]=obj.hints;
                    if(obj.metrics)metrics[fmt]=obj.metrics;
                    modem.received(trace,n,fmt,obj,context&&context());
                    counts[n][fmt]={kept:obj.kept,hidden:obj.hidden};
                    entry.state='received';
                }
            }
            if(obj.state==='limit')s.limited=true;
            if(entry.state!=='received')entry.state=obj.state;
            if(entry[fmt]!=='received')entry[fmt]=obj.state;
        }
        job.deadline=setTimeout(()=>finish('timeout'),this.timing.limit);
        const discover=async()=>{
            if(!this.signals||typeof this.signals.telematicAvailability!=='function')return;
            let pending=true,timer;
            availability='timeout';
            try{
                const result=await Promise.race([
                    this.signals.telematicAvailability(()=>active()&&pending),
                    new Promise(resolve=>{timer=setTimeout(()=>resolve('timeout'),2800);})
                ]);
                if(active())availability=result;
            }catch(e){availability='error';}
            finally{pending=false;clearTimeout(timer);}
        };
        const run=async()=>{
            if(!this.signals||typeof this.signals.provisioningChannel!=='function')return 'noInterface';
            channel=await this.signals.provisioningChannel(receive,active);
            if(!active()){channel.close();return;}
            s.formats=channel.formats;
            for(const k of ['otaID','provisioningAttributes']){
                try{const x=await channel.meta(k);if(active()){collectMeta(s.metadata,k,x);if(personal)personal.meta(k,x);}}
                catch(e){if(active())s.metadata[k+'State']='unavailable';}
                if(!active())return;
            }
            const retry=[];
            for(let i=0;i<sections.length&&active();i+=40){
                const names=sections.slice(i,i+40),g={first:i,count:names.length,filter:'pending'};
                s.groups.push(g);
                try{await channel.filter(names);if(active())g.filter='sent';}
                catch(e){if(active())g.filter='unconfirmed';}
                if(!active())return;
                if(Object.keys(s.formats).some(k=>s.formats[k])){
                    await new Promise(resolve=>{
                        job.wake=resolve;
                        job.window=setTimeout(resolve,this.timing.windows[i/40]);
                    });
                }
                if(!active())return;
                // Some units only send change events. Try the known section names as expressions.
                const missing=names.filter(n=>!values[n]||values[n].json===undefined);
                if(!missing.length)continue;
                g.expressions=missing.length;
                try{
                    const r=await channel.query(missing);
                    if(!active())return;
                    if(!r||![0,'NO_ERROR'].includes(r.errorInfo)){
                        g.query=r&&[1,'INVALID_EXPRESSION'].includes(r.errorInfo)?'invalidExpression':
                            r&&[2,'NOT_YET_AVAILABLE'].includes(r.errorInfo)?'notReady':'unavailable';
                        if(g.query==='invalidExpression'&&missing.length>1)retry.push(...missing.filter(n=>!values[n]));
                    }else if(!Array.isArray(r.value)||r.value.length!==missing.length)g.query='format';
                    else{g.query='answered';missing.forEach((name,k)=>receive('query',name,r.value[k]));}
                }catch(e){if(active())g.query='unavailable';}
            }
            // An unsupported expression can invalidate an entire batch. Only retry
            // missing sections after both filters, within the same overall deadline.
            await readMode(channel,active,s,values);
            if(active())await modem.probe(channel,active,values,trace,routeKey,context);
            if(active()&&personal)await require('./internet').settings(channel,active,personal,s);
            for(const name of retry){
                if(!active())return;
                if(values[name])continue;
                const row=s.sections[name];
                try{
                    const r=await channel.query([name]);
                    if(!active())return;
                    if(r&&[0,'NO_ERROR'].includes(r.errorInfo)&&Array.isArray(r.value)&&r.value.length===1)
                        receive('query',name,r.value[0]);
                    else if(r&&[1,'INVALID_EXPRESSION'].includes(r.errorInfo))row.query='invalidExpression';
                    else{row.query='unavailable';break;}
                }catch(e){if(active())row.query='unavailable';break;}
            }
            return 'complete';
        };
        Promise.all([run().catch(()=>'unavailable'),discover()]).then(result=>finish(result[0]));
        return true;
    }
}
module.exports={sections,Collector,collectMeta,documents};
