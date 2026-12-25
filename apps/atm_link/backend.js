'use strict';
// MGU only. No certificate bytes, VIN, binding data, headers or URLs are retained.
const diag='de.bmw.infotainment.systemfunctions.diagnostics.job.Security.DiagcertificateManagement';
const dumm='de.bmw.infotainment.telematic.dumm.DUMM';
const checks=['CERTIFICATES','BINDINGS','OTHER_BINDINGS','ONLINE_CERTIFICATES','ONLINE_BINDINGS'];
const codes=['UEBERPRUEFUNG_ERFOLGREICH','UEBERPRUEFUNG_NOCH_NICHT_DURCHGEFUEHRT',
    'EIN_FORMATFEHLER_IST_AUFGETRETEN','KEINE_DATEN_ZUR_PRUEFUNG_VORHANDEN','DATEN_SIND_NICHT_VOLLSTAENDIG',
    'SIGNATURPRUEFUNG_FEHLGESCHLAGEN','BINDINGS_PASSEN_NICHT_ZUR_VIN17','UEBERPRUEFUNG_LAEUFT'];
const scalar=x=>x&&typeof x==='object'?(x.value===undefined?x.name:x.value):x;
function status(reply,handle){
    if(!reply||scalar(reply.handleOut)!==handle)return {state:'format'};
    const err=scalar(reply.AppErrorType);
    if(err!==256&&err!=='DF_OK'){
        const known=[257,258,259,260,261,576];
        const names=['DF_E_INPUT_PARAMS_OUT_OF_RANGE','DF_E_CONDITIONS_NOT_CORRECT','DF_E_REQUEST_SEQUENCE_ERROR',
            'DF_E_APP_ERROR','DF_E_RID_NOT_SUPPORTED','DF_E_COMMUNICATION_ERROR'];
        const code=typeof err==='string'?known[names.indexOf(err)]:err;
        return known.includes(code)?{state:'rejected',code}:{state:'format'};
    }
    const result={state:'ok',checks:{}};
    for(const k of checks){
        const x=scalar(reply['STAT_'+k]);
        const n=x==='EIN_UNBEKANNTER_FEHLER_IST_AUFGETRETEN'?255:typeof x==='string'?codes.indexOf(x):x;
        if(Number.isInteger(n)&&(n===255||n>=0&&n<=7))result.checks[k]=n;
        else result.state='partial';
    }
    const count=scalar(reply.STAT_CERTIFICATE_COUNT_WERT);
    if(Number.isInteger(count)&&count>=0&&count<=255)result.countRaw=count;
    else result.state='partial';
    if(!Object.keys(result.checks).length)return {state:'format'};
    return result;
}
const errorNames=['NO_ERROR','TIMEOUT','TRANSFERID_UNKNOWN','CLIENT_ABORT','HTTP_ERROR'];
function outcome(o,code,err){
    const c=scalar(code),e=scalar(err);
    const n=typeof e==='string'?errorNames.indexOf(e):e;
    if(!Number.isInteger(c)||!(c===0||c>=100&&c<=599)||!Number.isInteger(n)||!errorNames[n]){
        o.invalid++;return;
    }
    o.total++;
    o.errors[errorNames[n]]=(o.errors[errorNames[n]]||0)+1;
    if(c)o.classes[Math.floor(c/100)]++;
    if(o.recent.length>=12)o.recent.shift();
    o.recent.push({at:Date.now(),http:c||null,result:errorNames[n]});
}
const fixedName='www.bmw.com';
function resolve(finish,lookup,ms){
    let stopped=false;
    const end=result=>{
        if(stopped)return;
        stopped=true;clearTimeout(timer);finish(Object.assign({target:fixedName,at:Date.now(),source:'MGU.lookup'},result));
    };
    const timer=setTimeout(()=>end({state:'timeout'}),ms||4000);
    try{
        const fn=lookup||require('dns').lookup;
        fn(fixedName,{all:true},(err,rows)=>{
            if(stopped)return;
            if(err)return end({state:'failed',error:['ENOTFOUND','EAI_AGAIN','ENODATA','EAI_FAIL','ETIMEOUT'].includes(err.code)?err.code:'other'});
            if(!Array.isArray(rows)||rows.length>128)return end({state:'format'});
            const families=new Set();
            for(const r of rows){
                if(!r||![4,6].includes(r.family)||typeof r.address!=='string'||require('net').isIP(r.address)!==r.family)
                    return end({state:'format'});
                families.add(r.family);
            }
            end({state:rows.length?'resolved':'empty',ipv4:families.has(4),ipv6:families.has(6)});
        });
    }catch(e){end({state:'unsupported'});}
    return ()=>{stopped=true;clearTimeout(timer);};
}
// One bounded observation per full report. Never start a certificate check or a transfer.
let next=0;
function observe(signals,withDns){
    const handle=++next;
    const http={source:'DUMM.transferFinished',instance:'1',selective:true,state:'pending',total:0,invalid:0,
        errors:{},classes:[0,0,0,0,0,0],recent:[]};
    const result={source:'MGU',startedAt:Date.now(),certificateCheck:{state:'pending'},http,dns:{state:withDns?'pending':'notRequested'}};
    let closed=false,timer,poll;
    const channels=[];
    const shutdown=ch=>{try{if(ch&&ch.shutdown)Promise.resolve(ch.shutdown()).catch(()=>{});}catch(e){}};
    const active=()=>!closed&&result.certificateCheck.state==='pending';
    const finish=r=>{
        if(!active())return;
        clearTimeout(timer);clearInterval(poll);
        result.certificateCheck=Object.assign({at:Date.now()},r);
    };
    const stopDns=withDns?resolve(r=>{if(!closed)result.dns=r;}):null;
    function open(iface,instance,opts,ready,fail){
        Promise.resolve().then(()=>closed?null:signals.watch(iface,instance,{},null,opts)).then(ch=>{
            if(closed)return shutdown(ch);
            if(!ch||ch.error){shutdown(ch);fail();return;}
            channels.push(ch);ready(ch);
        }).catch(()=>{if(!closed)fail();});
    }
    open(dumm,'1',{active:()=>!closed,outcome:(code,err)=>{if(!closed)outcome(http,code,err);}},
        ch=>{http.state=ch.listening?'subscribed':'unavailable';},()=>{http.state='unavailable';});
    timer=setTimeout(()=>finish({state:'timeout'}),5500);
    open(diag,'Inst1',{active},ch=>{
        if(!active())return;
        if(!ch.readCertificateStatus)return finish({state:'unavailable'});
        const read=()=>{
            if(!ch.available||!active())return;
            clearInterval(poll);
            Promise.resolve().then(()=>active()&&ch.readCertificateStatus(handle,active))
                .then(reply=>finish(status(reply,handle))).catch(()=>finish({state:'transport'}));
        };
        poll=setInterval(read,100);read();
    },()=>finish({state:'unavailable'}));
    return {
        pending:()=>!closed&&(active()||result.dns.state==='pending'),
        close(){
            if(!closed){
                closed=true;clearTimeout(timer);clearInterval(poll);if(stopDns)stopDns();
                for(const c of channels)shutdown(c);
                for(const key of ['http','dns','certificateCheck'])if(result[key].state==='pending')result[key].state='unfinished';
                result.finishedAt=Date.now();
            }
            return result;
        }
    };
}
module.exports={status,outcome,resolve,observe,checks,codes};

// Derive only fixed labels before the ordinary provisioning redaction pass.
function hints(section,tree){
    if(!tree||typeof tree!=='object'||!['necema','modem','prov','dns','routing_table','dumm'].includes(section))return;
    const out={};
    const has=(k)=>Object.prototype.hasOwnProperty.call(tree,k);
    const text=k=>has(k)&&typeof tree[k]==='string'&&tree[k].length<=1024?tree[k].trim():'';
    if(section==='necema'){
        const hub=text('hub');
        if(has('hub'))out.hub=['EMEA_RoW','North America','China'].includes(hub)?hub:'unknown';
        const cn=text('root_cname');
        if(has('root_cname')){
            const m=/^VehicleBackend-Root-(EMEA|NA|CN)-CA1$/i.exec(cn);
            out.rootRegion=m?m[1].toUpperCase():'unknown';
        }
    }
    if(section==='modem'&&has('ip_version')){
        const policy=text('ip_version').toLowerCase();
        out.ipVersion=['ipv4only','ipv6only','ipv6preferred'].includes(policy)?policy:'unknown';
    }
    for(const k of ['be_crl_url_hub','be_crl_url_root','be_crl_url_rsu','be_crl_url_tls','bocs_url','hub_cert_url','proxy_cfg_url','url']){
        if(!has(k))continue;
        const s=text(k);
        out[k]=/^https:\/\/[^/\s]+/i.test(s)?'https':/^http:\/\/[^/\s]+/i.test(s)?'http':
            tree[k]===''||tree[k]===null?'empty':'unknown';
    }
    if(section==='routing_table'){
        for(const k of ['net','net6']){
            if(!has(k))continue;
            const list=Array.isArray(tree[k])?tree[k]:[tree[k]];
            out[k+'Default']=list.some(x=>typeof x==='string'&&x.trim()===(k==='net'?'0.0.0.0/0':'::/0'))?'explicit':'notObserved';
        }
    }
    if(section==='dns'){
        const families=new Set();
        for(const v of Object.values(tree)){
            for(const x of Array.isArray(v)?v:[v]){
                if(typeof x!=='string'||x.length>80)continue;
                const f=require('net').isIP(x.trim());if(f)families.add(f);
            }
        }
        out.literalIPv4=families.has(4);out.literalIPv6=families.has(6);
    }
    if(Object.keys(out).length)return out;
}
function merge(parts){
    const summary={source:'MGU Provisioning',conflicts:[]};
    for(const name of ['necema','modem','prov','dns','routing_table','dumm']){
        const formats=parts[name]||{},group={};
        for(const f of ['json','xml','query','map']){
            const data=formats[f];
            if(!data)continue;
            for(const k of Object.keys(data)){
                if(group[k]===undefined)group[k]=data[k];
                else if(group[k]!==data[k]&&group[k]!=='conflict'){
                    group[k]='conflict';summary.conflicts.push(name+'.'+k);
                }
            }
        }
        if(Object.keys(group).length)summary[name]=group;
    }
    return summary;
}
function history(rows,v,now){
    const out={windowHours:24,observations:[],failureSeen:false};
    if(!v.home)return out;
    let last;
    for(const r of rows){
        if(r.line!==v.line||r.at>now||now-r.at>86400000)continue;
        if(r.home!==v.home){last=undefined;continue;}
        if(!Number.isInteger(r.update)||r.update<0||r.update>4||r.update===last)continue;
        last=r.update;
        const item={at:r.at,state:r.update,channel:r.data,ps:r.ps};
        if(last===3){out.failureSeen=true;out.lastFailure=item;}
        out.observations.push(item);
    }
    out.observations=out.observations.slice(-24);
    return out;
}
function summary(observations,v,prov,rows,now,link){
    const result=Object.assign({},observations);
    result.necema={validBackendCertificatesPresent:typeof v.backendCerts==='boolean'?v.backendCerts:null,
        validType1BindingsPresent:typeof v.type1Bindings==='boolean'?v.type1Bindings:null};
    result.ipSummary=v.ipSummary||null;
    result.provisioning=prov.networkHints||{source:'MGU Provisioning',conflicts:[]};
    result.updates=history(rows,v,now);
    if(link){
        const {snapshotRead,snapshotReason,storedIssues}=link.backend;
        result.atm2={source:'ATM2 03178A / 17F0',snapshotRead,snapshotReason,
            httpAndSslRecords:storedIssues.filter(x=>x.reason==='http'||x.reason==='ssl'||x.reason==='backendResponse')};
        result.routes={source:'MGU Provisioning',net:link.routes.net,net6:link.routes.net6,
            state:link.routes.state,disagreement:link.routes.disagreement};
    }
    result.coverage={myBMW:'unverified',tls:'unverified',runtimeRoutes:'unverified',dnsPath:'unverified'};
    return result;
}
Object.assign(module.exports,{hints,merge,history,summary});
