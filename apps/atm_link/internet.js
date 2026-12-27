'use strict';
// A single direct TLS handshake per family. No HTTP, DNS payload, path override or user-supplied target.
const target='cloudflare-dns.com';
const hosts={4:'1.1.1.1',6:'2606:4700:4700::1111'};
const errors={ENETUNREACH:'noRoute',EHOSTUNREACH:'hostUnreachable',EADDRNOTAVAIL:'noSource',
    EAFNOSUPPORT:'unsupported',EACCES:'denied',EPERM:'denied',ECONNREFUSED:'refused',
    ECONNRESET:'reset',ETIMEDOUT:'timeout',CERT_HAS_EXPIRED:'date',CERT_NOT_YET_VALID:'date',
    ERR_TLS_CERT_ALTNAME_INVALID:'identity',UNABLE_TO_VERIFY_LEAF_SIGNATURE:'trust',
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY:'trust',SELF_SIGNED_CERT_IN_CHAIN:'trust'};
function resolvers(personal){
    try{
        const list=require('dns').getServers();
        const out={state:'read',at:Date.now(),ipv4:0,ipv6:0,other:0,source:'MGU dns.getServers'};
        if(personal)personal.resolvers=list.filter(x=>typeof x==='string'&&x.length<=45&&!x.includes('%')&&require('net').isIP(x)).slice(0,16);
        for(const addr of list){
            const f=require('net').isIP(addr);
            out[f?'ipv'+f:'other']++;
        }
        return out;
    }catch(e){return {state:'unavailable'};}
}
function start(view,options){
    const opt=options||{},limit=opt.timeout||8500;
    const r={source:'MGU default network',target,port:443,timeoutMs:limit,startedAt:Date.now(),families:{}};
    const stops=[];
    for(const family of [4,6]){
        const row=r.families['ipv'+family]={state:'pending',tcp:false,tls:false,addressMatch:'unknown'};
        let socket,timer;
        // A second name distinguishes a general lookup failure from a BMW-only failure.
        row.lookup='pending';
        let dnsTimer;
        const lookupEnd=state=>{
            if(row.lookup!=='pending')return;
            row.lookup=state;clearTimeout(dnsTimer);
        };
        stops.push(()=>lookupEnd('cancelled'));
        dnsTimer=setTimeout(()=>lookupEnd('timeout'),limit);
        try{
            const lookup=opt.lookup||require('dns').lookup;
            lookup(target,{family,all:true},(err,addresses)=>{
                lookupEnd(err?'failed':Array.isArray(addresses)&&addresses.some(a=>
                    a&&require('net').isIP(a.address)===family)?'resolved':'empty');
            });
        }catch(e){lookupEnd('unsupported');}
        const finish=state=>{
            if(row.state!=='pending')return;
            row.state=state;row.elapsedMs=Math.max(0,Date.now()-r.startedAt);
            clearTimeout(timer);
            if(socket)socket.destroy();
        };
        stops.push(()=>finish('cancelled'));
        try{
            const connect=opt.connect||require('tls').connect;
            socket=connect({host:hosts[family],port:443,family,servername:target,rejectUnauthorized:true});
            socket.once('error',e=>finish(errors[e.code]||(row.tcp?'tlsError':'socketError')));
            socket.once('close',()=>finish('closed'));
            socket.once('connect',()=>{
                if(row.state!=='pending')return;
                row.tcp=true;row.connectedMs=Date.now()-r.startedAt;
                row.addressMatch=require('./connectivity').sourceMatch(view().ipSummary,socket.localAddress);
            });
            socket.once('secureConnect',()=>{
                if(row.state!=='pending')return;
                if(socket.authorized!==true)return finish('trust');
                row.tls=true;finish('verified');
            });
            timer=setTimeout(()=>finish('timeout'),limit);
        }catch(e){finish(errors[e.code]||'unsupported');}
    }
    return {pending:()=>Object.values(r.families).some(x=>x.state==='pending'||x.lookup==='pending'),
        close(){for(const stop of stops)stop();return r;}};
}
// Configured values, never interpreted as an active modem context or a route.
async function settings(channel,active,personal,status){
    const summary=status.networkSettings={source:'MGU Provisioning.getValue',attempts:[],apn:'notRead',nameserver:'notRead'};
    if(!channel.networkSetting)return;
    for(const [section,key] of [['gprs','apn'],['dns','nameserver']]){
        for(const sep of ['.','/']){
            if(!active())return;
            const expression=section+sep+key,attempt={expression,state:'pending',startedAt:Date.now()};
            summary.attempts.push(attempt);
            try{
                const r=await channel.networkSetting(expression);
                if(!active())return;
                attempt.at=Date.now();
                if(!r||![0,'NO_ERROR'].includes(r.errorInfo)){
                    attempt.state=r&&[1,'INVALID_EXPRESSION'].includes(r.errorInfo)?'invalidExpression':
                        r&&[2,'NOT_YET_AVAILABLE'].includes(r.errorInfo)?'notReady':'unavailable';
                }else if(r.value==null||r.value==='')attempt.state='empty';
                else if(typeof r.value!=='string'||r.value.length>512)attempt.state='format';
                else{
                    const s=r.value.trim();
                    const items=s.split(/[,;\s]+/);
                    const valid=key==='apn'?/^[a-z0-9][a-z0-9.-]{0,99}$/i.test(s)&&!require('net').isIP(s)&&
                        !/^(?:null|undefined|none)$/i.test(s):
                        items.length<=8&&items.every(x=>require('net').isIP(x)&&!x.includes('%'));
                    attempt.state=!s?'empty':valid?'received':'format';
                    if(valid){
                        if(!personal.settingReplies)personal.settingReplies=[];
                        personal.settingReplies.push({expression,at:attempt.at,errorInfo:r.errorInfo,value:r.value});
                        if(!personal.configuredValues)personal.configuredValues={};
                        personal.configuredValues[key]=key==='apn'?s:items;
                    }
                }
            }catch(e){if(!active())return;attempt.at=Date.now();attempt.state='unavailable';}
            summary[key]=attempt.state;
            if(!['empty','invalidExpression','format'].includes(attempt.state))break;
        }
    }
}
function identity(jobs){
    const field=(k,name)=>((jobs[k]||{}).STAT||{})[name];
    const value=(k,name)=>String(field(k,name)||'').replace(/[\x00 ]+$/g,'').replace(/f$/i,'');
    const a=value('d25f','STAT_EUICC_ID_TEXT'),b=value('d0ce','STAT_EUICC_ID_TEXT');
    const kind=x=>!x?'missing':/^(0+|f+)$/i.test(x)?'placeholder':/^\d{15,20}$/.test(x)?'present':'format';
    return {d25f:kind(a),d0ce:kind(b),comparison:kind(a)==='present'&&kind(b)==='present'?
        a===b?'same':'different':'unavailable',origin:'unverified'};
}
function summarize(test,link,provision,jobs,personal){
    const d=link.backendDiagnostics;
    const result={requested:!!test,atmInternet:'unverified',serviceApn:'unverified',
        packetRegistration:link.packetRegistration,data:link.data,acm:link.acm,
        observedAt:link.at,controlUtc:test&&test.startedAt?new Date(test.startedAt).toISOString():undefined,
        dns:d.dns.state,bmwLookup:d.dns,resolverCounts:resolvers(personal),publicApn:link.publicApn.apn,
        bmwTraffic:link.traffic&&link.traffic.bmw,simId:identity(jobs),
        certificateDates:d.certificateDates,backendCertificates:d.necema.validBackendCertificatesPresent,
        mguSettings:provision.networkSettings,mguSections:{},control:test||null,verdict:'notRequested'};
    for(const n of ['gprs','modem','dns'])result.mguSections[n]=((provision.sections||{})[n]||{}).state||'notRead';
    if(test){
        const list=Object.values(test.families);
        const dnsOk=d.dns.ipv4===true||d.dns.ipv6===true;
        result.sourceEvidence=list.some(x=>x.tls&&x.addressMatch==='same')?'addressMatched':
            list.some(x=>x.tls&&x.addressMatch==='different')?'addressDifferent':'unknown';
        result.verdict=list.some(x=>x.tls)?dnsOk?'tlsAndLookup':
            list.some(x=>x.lookup==='resolved')?'controlLookupOnly':'tlsOnly':
            list.some(x=>x.tcp)?'tcpOnly':list.every(x=>x.state==='unsupported')?'unsupported':
            list.every(x=>['noRoute','noSource'].includes(x.state))?'noLocalPath':'inconclusive';
    }
    return result;
}
module.exports={start,identity,summarize,settings};
