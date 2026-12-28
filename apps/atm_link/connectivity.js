'use strict';
// Deliberately separate modem/ACM, MGU configuration and observations of BMW services.
// No requests to network destinations and no use of supplied addresses as targets.
const net=require('net');
const ipReadings=new WeakMap();
const names=new WeakMap(),localAddresses=new WeakMap();
function sourceMatch(summary,s){
    const set=localAddresses.get(summary),f=typeof s==='string'?net.isIP(s):0;
    if(!set||!set.size||!f)return 'unknown';
    return set.has(require('./ip-tools').bytes(s,f).join('.'))?'same':'different';
}
function family(text){
    if(typeof text!=='string'||text.length>80)return 'invalid';
    const s=text.trim().toLowerCase();
    if(!s||s==='----'||s==='0.0.0.0'||s==='::'||s==='0:0:0:0:0:0:0:0')return 'empty';
    return {4:'ipv4',6:'ipv6'}[net.isIP(s)]||'invalid';
}
function addresses(value){
    for(let i=0;i<4&&value&&!Array.isArray(value);i++)value=value.value||value.data;
    if(!Array.isArray(value)||!value.length||value.length>4)return;
    const out={ipv4:0,ipv6:0,empty:0,invalid:0};
    const set=new Set();
    localAddresses.set(out,set);
    const list=[];
    ipReadings.set(out,list);
    for(let row of value){
        for(let i=0;i<6&&row&&typeof row==='object'&&row.iPAddress===undefined;i++)
            row=row.iPAddressStructure||row.value||row.data;
        let s=row&&row.iPAddress;
        if(s&&typeof s==='object')s=s.value;
        const kind=family(s);
        if(row&&row.iPProtocolVersion!==undefined){
            const declared=out.declared||(out.declared={ipv4:0,ipv6:0,noConnection:0,unknown:0,invalid:0,mismatch:0});
            let value=row.iPProtocolVersion;
            if(value&&typeof value==='object')value=value.value===undefined?value.name:value.value;
            const key=[0,'IPV4'].includes(value)?'ipv4':[1,'IPV6'].includes(value)?'ipv6':
                [2,'NO_IP_CONNECTION'].includes(value)?'noConnection':[3,'UNKNOWN'].includes(value)?'unknown':'invalid';
            declared[key]++;
            if((kind==='ipv4'||kind==='ipv6')&&['ipv4','ipv6','noConnection'].includes(key)&&key!==kind)declared.mismatch++;
        }
        if(kind==='ipv4'||kind==='ipv6'){
            const tools=require('./ip-tools');
            tools.count(out,s.trim());
            if(!s.includes('%'))list.push(s.trim());
            set.add(tools.bytes(s.trim(),net.isIP(s.trim())).join('.'));
        }
        else out[kind]++;
    }
    return out;
}
function decodeAPN(b){
    // DiagDataRead.statusPublicAPN: name NUL, public IP NUL.
    const end=b.indexOf(0),bad={state:'format'};
    if(end<0||end>128||b.length>end+82||b.length<end+2||b.indexOf(0,end+1)!==b.length-1)return bad;
    const n=b.toString('latin1',0,end).trim(),ip=family(b.toString('latin1',end+1,b.length-1));
    if(ip==='invalid')return bad;
    const inactive=n==='Public APN not active!';
    const displayable=/^[a-z0-9][a-z0-9.-]{0,62}$/i.test(n)&&!/\d{6}/.test(n)&&!net.isIP(n);
    const out={state:'ok',apn:inactive?'inactive':!n?'empty':displayable?'named':'hidden',ip};
    if(displayable)names.set(out,n); // never serialized, retained only for local display
    return out;
}
function displayName(row){return names.get(row);}
function routes(values,sections){
    const src=values.routing_table||{},byFormat={};
    for(const f of ['json','xml','query','map']){
        const v=src[f];
        if(!v||typeof v!=='object')continue;
        const counts={};
        for(const k of ['net','net6']){
            if(!Object.prototype.hasOwnProperty.call(v,k))continue;
            counts[k]=Array.isArray(v[k])?v[k].length:v[k]==null||v[k]===''?0:1;
        }
        if(Object.keys(counts).length)byFormat[f]=counts;
    }
    const source=Object.keys(byFormat)[0],counts=byFormat[source]||{};
    const g=values.gprs||{},gprs=g.json||g.xml||g.query||g.map||{};
    const fromSim=String(gprs.usefromsim).toLowerCase();
    const gprsHint={useFromSim:['true','1'].includes(fromSim)?true:['false','0'].includes(fromSim)?false:null,
        apnKey:Object.prototype.hasOwnProperty.call(gprs,'apn')};
    const state=k=>(sections[k]||{}).state||'unavailable';
    const d=values.dumm||{},policy=d.json||d.xml||d.query||d.map||{},limits={};
    for(const k of ['http_response_timeout','http_request_processing_timeout','parallel_transfers']){
        if(/^\d{1,6}$/.test(String(policy[k]))&&['number','string'].includes(typeof policy[k]))limits[k]=Number(policy[k]);
    }
    return {source:'MGU Provisioning',runtimeRoutesRead:false,state:state('routing_table'),sourceFormat:source,
        net:counts.net,net6:counts.net6,byFormat,disagreement:new Set(Object.values(byFormat).map(x=>JSON.stringify(x))).size>1,
        dumm:limits,gprsHint,sections:{modem:state('modem'),gprs:state('gprs'),dns:state('dns'),proxy:state('proxy')}};
}
const issues={2:'connection',3:'http',4:'backendResponse',7:'ssl',13:'service',14:'encryption',15:'decoding',16:'ipTransfer'};
function analyze(v,pair,prov,batch,rows,now){
    const a=pair.e405||{state:'notRead'},logs=(batch.network||{}).records||[];
    const memories=logs.filter(r=>issues[r.cdReason]).map(r=>({record:r.record,reason:issues[r.cdReason],
        code:r.cdReason,ecuTime:(r.eventTime||{}).value}));
    const sequence=[];
    // Accept only recent entries on this line since the last change of home code.
    for(let i=rows.length-1;v.home&&i>=0;i--){
        const r=rows[i];
        if(r.line!==v.line)continue;
        if(r.at>now||now-r.at>900000||r.home!==v.home)break;
        if(Number.isInteger(r.update)&&(!sequence.length||sequence[0].state!==r.update))
            sequence.unshift({state:r.update,at:r.at});
    }
    const changes=sequence.slice(-12);
    const connection=({0:'unknown',1:'noDevice',2:'disconnected',3:'connected',4:'ecall'})[v.acmStatus]||'unavailable';
    const device=({0:'BMW',1:'customer'})[v.acmDevice]||'unavailable';
    const backend={reachability:'unverified',activeProbe:false,remoteServices:'unverified',certificatesPresent:v.backendCerts,
        update:v.update,startable:v.startable,updateHistory:changes,storedIssues:memories,
        snapshotRead:(batch.network||{}).state||'notRead',
        snapshotReason:batch.network?batch.network.state:batch.dtc&&batch.dtc.state==='ok'&&Array.isArray(batch.dtc.matches)&&
            !batch.dtc.matches.some(r=>r.code==='03178A')?'noMatchingDtc':'notRead',
        lastStateCall:{permission:v.lsc,send:v.send,fStatus:v.fStatus}};
    const check=v.ps===3?'registrationDenied':v.data===0?'dataDisconnected':
        device==='BMW'&&connection==='disconnected'?'bmwChannelDisconnected':
        v.backendCerts===false?'noValidCertificatesReported':v.update===3?'updateFailed':
        v.update===2?'updating':v.update===4?'updateSuccessReported':v.data===2?'dataOnly':'unknown';
    return {at:now,line:v.line,home:v.home,plmn:v.code,check,packetRegistration:v.ps,data:v.data,
        ipSummary:v.ipSummary,acm:{device,connection,technology:v.acmTech},
        publicApn:{source:'ATM2 E405',state:a.state,at:a.at,nrc:a.nrc,apn:a.apn,ip:a.ip},
        serviceApn:'unverified',routes:prov.routes||{state:'notRead',runtimeRoutesRead:false},backend};
}
module.exports={ipReadings:summary=>(ipReadings.get(summary)||[]).slice(),sourceMatch,decodeAPN,displayName,addresses,routes,analyze};

// Row keys stay in memory only. Do not put even pseudonymous app names in the report.
const series=new WeakMap();
function sameSeries(a,b){
    const x=series.get(a),y=series.get(b);
    if(a===b||!x||!y)return true; // Older exports only have device totals.
    if(x.size!==a.bmw.records||y.size!==b.bmw.records||x.size!==y.size)return false;
    for(const [key,r] of x){
        const end=y.get(key);
        if(!end||end.rx<r.rx||end.tx<r.tx)return false;
    }
    return true;
}
module.exports.sameSeries=sameSeries;
function counters(reply){
    const rows=Array.isArray(reply)?reply:reply&&reply.transferCounts;
    if(!Array.isArray(rows)||rows.length>100)return {state:'format'};
    const totals={state:rows.length?'ok':'empty'};
    const names=new Map();
    for(const row of rows){
        const d=row&&row.deviceType;
        const key=d===0||d==='BMW'?'bmw':d===1||d==='CUSTOMER'?'customer':null;
        if(!key||![row.downloadedBytes,row.uploadedBytes].every(x=>Number.isInteger(x)&&x>=0&&x<=4294967295))
            return {state:'format'};
        const x=totals[key]||(totals[key]={records:0,rx:0,tx:0});
        if(key==='bmw'){
            const id=typeof row.appName==='string'?row.appName:'';
            names.set(id,{rx:row.downloadedBytes,tx:row.uploadedBytes});
        }
        x.records++;x.rx+=row.downloadedBytes;x.tx+=row.uploadedBytes;
    }
    series.set(totals,names);
    return totals;
}
function sample(watch,active,limit){
    const out={state:'pending'};
    if(!watch||!watch.transferCounts){out.state='unavailable';return out;}
    const valid=()=>active()&&out.state==='pending';
    function done(result){
        if(!valid())return;
        clearTimeout(timer);
        if(series.has(result))series.set(out,series.get(result));
        Object.assign(out,result,{at:Date.now()});
    }
    const timer=setTimeout(()=>done({state:'timeout'}),limit||2000);
    Promise.resolve().then(()=>valid()&&watch.transferCounts(valid))
        .then(reply=>done(counters(reply))).catch(()=>done({state:'unavailable'}));
    return out;
}
function traffic(before,after){
    const t={source:'ACM.getTransferCount',before,after,scope:'deviceTotals'};
    for(const k of ['bmw','customer']){
        const x=before&&before[k],y=after&&after[k];
        if(!x||!y)continue;
        t[k]=(k==='bmw'&&!sameSeries(before,after))||x.records!==y.records||x.rx>y.rx||x.tx>y.tx||after.at<before.at?
            {state:'notComparable'}:{state:'difference',receivedBytes:y.rx-x.rx,sentBytes:y.tx-x.tx};
    }
    return t;
}
module.exports.counters=counters;
module.exports.sample=sample;
module.exports.traffic=traffic;
