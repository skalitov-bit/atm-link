'use strict';
/**
 * signals.js - read live vehicle signals over SOME/IP.
 *
 * Interface configs come from the app's own oap_<uid>/someipInterfaces/,
 * which the installer generates from the app's manifest.json with BMW's own
 * generator (kit/tools/oapgen) against the unit's master catalog
 * /etc/oap/someip/someip-interfaces.json - exactly what MainApp does when it
 * installs an app. So any interface/field listed in app.json "signals" is
 * reachable, not just the trimmed MainApp subset.
 *
 *   const sub = await signals.watch('de.bmw.infotainment.vehicle.CDS', '1', {
 *       statusEngineSpeed2: (v) => rpm = v.actualValueRPMEngineCrankshaft,
 *   });
 *   sub.available  // true once the provider (the car) answers
 */
const fs = require('fs');
const path = require('path');

let someip = null;
try { someip = require('someip'); } catch (e) { /* host preview / not installed */ }

const APP_ROOT = path.resolve(__dirname, '..', '..', '..');
const DIRS = [path.join(APP_ROOT, 'someipInterfaces'), path.join(__dirname, '..', '..', 'someipdefs')];

// The native binding deadlocks (main thread stuck on a futex) when buildProxy/
// init run inline inside the app's promise chains next to the SDK's own SOME/IP
// traffic. The SDK always calls them from a fresh setImmediate tick, one at a
// time - do the same.
// Two queues, still one call at a time: method calls and the set-up of a proxy for them (proxy, on, onAvailable:
// the diagnostic link) go before the watch() set-ups waiting. An app that watches ten interfaces queues ~40 of
// those at start, and every UDS request used to wait behind all of them. After URGENT_RUN urgent calls in a row a
// set-up waiting goes next: an app with several UDS readers going at once (Live Data's engine page, Redline's
// knock, gearbox and 12 V) can keep the urgent lane busy without a break, and its signals (rpm, gear) would start
// late or never.
const lanes = [[], []];         // [urgent, set-up]
const URGENT_RUN = 4;
let running = false, urgentRun = 0;
function pump() {
    if (running) return;
    const setup = lanes[1].length > 0 && (!lanes[0].length || urgentRun >= URGENT_RUN);
    const job = setup ? lanes[1].shift() : lanes[0].shift();
    if (!job) return;
    urgentRun = setup ? 0 : urgentRun + 1;
    running = true;
    setImmediate(() => {
        let p;
        try { p = Promise.resolve(job.fn()); } catch (e) { p = Promise.reject(e); }
        p.then(job.resolve, job.reject).then(() => { running = false; pump(); });
    });
}
function nativeTick(fn, urgent) {
    return new Promise((resolve, reject) => { lanes[urgent ? 0 : 1].push({ fn, resolve, reject }); pump(); });
}

function loadConfig(iface) {
    const f = iface.replace(/\./g, '_') + '.json';
    for (const d of DIRS) {
        try { return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch (e) { /* next */ }
    }
    throw new Error('no SOME/IP config for ' + iface + ' (add it to app.json "signals")');
}

/**
 * Build a proxy and subscribe to fields. handlers = { fieldName: fn(value) }.
 * Also does an initial getValue() for fields that have a getter, so values
 * show up without waiting for the next change.
 * opts.pollMs: also re-read those fields that often while the provider is available - for
 * fields a car may not notify (BMW's x_call only ever reads TPMS, it never subscribes).
 */
// Only individual leaves, never a document or a filter change. The expression
// syntax is not specified in the ID7 catalog. Try the bounded formats in order.
const prefixes=['','/','/bmwprovsigned/bmwprov/set/data/','/bmwprov/set/data/','$.',''];
const leaves=['subscription_settings/mcc_info/mcc','subscription_settings/number_profile_download_retries',
    'subscription_settings/timer_profile_download','modem/networkRegistrationTimerNAD','subscription_settings/mcc'];
function readSubscription(p,index,scalar,active,single){
    if(!Number.isInteger(index)||index<0||index>=prefixes.length)throw Error('Unknown expression');
    const paths=leaves.map(s=>prefixes[index]+(index>=4?s.replace(/\//g,'.'):s));
    const method=scalar?'getValue':'getValueJSON';
    return nativeTick(()=>{
        if(!active())return null;
        return p.callMethod(method,{expression:scalar?paths[0]:single?[paths[0]]:paths},2200);
    });
}
async function watch(iface, instance, handlers, log, opts) {
    const res = { iface, available: false, proxy: null, error: null, shutdown: () => Promise.resolve() };
    if (!someip) { res.error = 'someip native module not available'; return res; }
    try {
        const cfg = loadConfig(iface);
        const p = await nativeTick(() => someip.buildProxy(cfg, String(instance)).then((px) => px.init().then(() => px)));
        res.proxy = p;
        res.shutdown = () => Promise.resolve().then(() => p.shutdown && p.shutdown()).catch(() => {});
        if(iface==='de.bmw.infotainment.systemfunctions.diagnostics.job.Security.DiagcertificateManagement'&&String(instance)==='Inst1'){
            res.readCertificateStatus=(handle,active)=>nativeTick(()=>{
                if(!active())throw Error('cancelled');
                return p.callMethod('StatusCertificateManagementReadoutStatus',{handleIn:handle},2500);
            });
        }
        if(iface==='de.bmw.infotainment.telematic.dumm.DUMM'&&String(instance)==='1'&&opts&&opts.outcome){
            await nativeTick(()=>p.subscribe({name:'transferFinished',onReceive:(event,app,response)=>{
                if(!opts.active())return;
                // Do not pass names, headers, paths or contents to the application.
                const p=response||(Array.isArray(event)?event[2]:event&&event.responseParameter);
                if(p)opts.outcome(p.httpResponseCode,p.errorCode,p.downloadedBytes,p.uploadedBytes);
            }}));
            res.listening=true;
        }
        if(iface==='de.bmw.infotainment.telematic.acm.ACM'&&String(instance)==='1'){
            res.transferCounts=active=>nativeTick(()=>{
                if(!active())throw Error('cancelled');
                return p.callMethod('getTransferCount',{},1600);
            });
        }
        if(iface==='de.bmw.infotainment.telematic.provisioning.Provisioning'&&String(instance)==='1'){
            // Keep the existing provider and avoid mutating the section filter.
            res.readRouteSnapshot=dispatch=>nativeTick(()=>{
                if(!dispatch())return null;
                return p.callMethod('getValueJSON',{expression:['routing_table','dumm']},1800);
            },true);
            if(opts&&opts.routeReader)opts.routeReader(res.readRouteSnapshot);
            res.readProvisioningMeta=(key,active)=>nativeTick(()=>{
                if(!active()||!['otaID','provisioningAttributes'].includes(key))throw Error('inactive');
                return p.getValue(key,1600);
            });
            res.readSubscription=(index,scalar,active,single)=>readSubscription(p,index,scalar,active,single);
            res.readOtaGate=active=>nativeTick(async()=>{
                const out={};
                for(const key of ['isTestOTA','updateStartable','provisioningUpdateState']){
                    if(!active()||!online(p,res.available))throw Error('offline');
                    out[key]=await p.getValue(key,1600);
                }
                return out;
            },true);
            res.requestUserUpdate=dispatch=>requestUserUpdate(p,cfg,45152,11,()=>res.available,dispatch);
        }
        if(iface==='de.bmw.infotainment.systemfunctions.diagnostics.job.SysInfra.DiagSysInfraLogTrace'&&String(instance)==='Inst1'){
            res.traceStatus=(handle,active)=>nativeTick(()=>{
                if(!active())throw Error('cancelled');
                return p.callMethod('StatusInternalTrace',{handleIn:handle},2500);
            });
        }
        const fields = Object.keys(handlers || {});
        let epoch = 0;
        const seq = Object.create(null);
        const fetchAll = () => fields.forEach((f) => {
            if (opts && opts.active && !opts.active()) return;
            const id = epoch, ticket = seq[f] = (seq[f] || 0) + 1;
            if (cfg.fields && cfg.fields[f] && cfg.fields[f].getter) {
                try { Promise.resolve(p.getValue(f, 3000)).then((v) => {
                    if (id === epoch && seq[f] === ticket && (!opts || !opts.active || opts.active())) handlers[f](v);
                }).catch(() => {
                    if(id===epoch&&seq[f]===ticket&&opts&&opts.readError)opts.readError(f);
                }); } catch (e) {if(opts&&opts.readError)opts.readError(f);}
            }
        });
        await nativeTick(() => {
            try { return p.subscribeToAvailability((a) => { epoch++; res.available = !!a; if (opts && opts.availability) opts.availability(!!a); if (a) setImmediate(fetchAll); }); } catch (e) { return null; /* older binding */ }
        });
        for (const f of fields) {
            try {
                await nativeTick(() => p.subscribe({ name: f, onReceive: (v) => { try { seq[f] = (seq[f] || 0) + 1; handlers[f](v); } catch (e) { if (log) log.warn(iface + '.' + f + ': ' + e); } } }));
            } catch (e) {
                if (log) log.warn('subscribe ' + iface + '.' + f + ': ' + e);
            }
        }
        res.refresh = () => {
            if (!p.isAvailable || p.isAvailable() || res.available) setImmediate(fetchAll);
        };
        res.invalidate = () => { epoch++; };
        if (p.isAvailable && p.isAvailable()) { res.available = true; fetchAll(); }
        else if (!p.isAvailable) setImmediate(fetchAll);
    } catch (e) {
        res.error = "interface unavailable";
        if (log) log.warn("signals unavailable " + iface);
    }
    return res;
}
// Fixed ATM2 reads only. InternalTasu expects all bytes after SID in udsData.
function atmRead(key){
    switch(key){
    case 'd0d3':return [0x22,0xd0,0xd3];
    case 'd0ce':return [0x22,0xd0,0xce];
    case 'd035':return [0x22,0xd0,0x35];
    case 'e405':return [0x22,0xe4,0x05];
    case 'd25f':return [0x22,0xd2,0x5f];
    case 'd26e':return [0x22,0xd2,0x6e];
    case 'download':return [0x31,0x03,0xa0,0xef]; // requestRoutineResults only
    case 'switch':return [0x31,0x03,0xa0,0xee];
    case 'dtc':return [0x19,0x02,0x0c]; // FS_LESEN, pending or confirmed
    case 'info':return [0x19,0x17,0x0c,0x01]; // IS_LESEN
    case 'network':return [0x19,0x04,0x03,0x17,0x8a,0xff];
    case 'fallback':return [0x19,0x04,0xb7,0xf3,0x52,0xff];
    case 'sua':return [0x19,0x04,0xb7,0xf3,0x53,0xff];
    default:throw Error('Unsupported ATM2 read');
    }
}
async function atmStatusChannel(onResponse,onAvailability){
    if (!someip) throw Error('unavailable');
    const config=loadConfig('com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu');
    const p=await nativeTick(async()=>{
        const proxy=await someip.buildProxy(config,'SystemFunctionsInternalTasuInst1');
        await proxy.init();
        return proxy;
    });
    let active=true;
    const close=()=>{
        if(!active)return;
        active=false;
        nativeTick(()=>p.shutdown&&p.shutdown()).catch(()=>{});
    };
    try{
        await nativeTick(()=>p.subscribe({name:'sendTasuResponse',onReceive:v=>{if(active)onResponse(v);}}));
        await nativeTick(()=>p.subscribeToAvailability(v=>{if(active)onAvailability(!!v);}));
        if(p.isAvailable&&p.isAvailable())onAvailability(true);
        return {close,read:key=>nativeTick(()=>{
            if(!active)throw Error('closed');
            const bytes=atmRead(key);
            return p.callMethod('sendTasuRequest',{sourceAddress:0xf2,targetAddress:0x61,
                serviceID:bytes[0],subroutineID:0,udsDataLength:bytes.length-1,udsData:Buffer.from(bytes.slice(1)),deadlockTime:0},3500);
        })};
    }catch(e){close();throw e;}
}
// A separate proxy owns the selective event filters for one foreground report.
// Never change the SDK's or the subscription probe's filter.
async function provisioningChannel(onData,active){
    if(!someip)throw Error('unavailable');
    const config=loadConfig('de.bmw.infotainment.telematic.provisioning.Provisioning');
    const p=await nativeTick(async()=>{
        if(!active())throw Error('cancelled');
        const proxy=await someip.buildProxy(config,'1');
        try{await proxy.init();return proxy;}
        catch(e){if(proxy.shutdown)await proxy.shutdown();throw e;}
    });
    let closed=false;
    const valid=()=>!closed&&active();
    const call=fn=>nativeTick(()=>{if(!valid())throw Error('cancelled');return fn();});
    function close(){
        if(closed)return;
        closed=true;
        nativeTick(()=>p.shutdown&&p.shutdown()).catch(()=>{});
    }
    const formats={};
    try{
        // A newly initialized proxy can briefly be waiting for service discovery.
        for(let i=0;i<12&&valid()&&p.isAvailable&&!p.isAvailable();i++)
            await new Promise(resolve=>setTimeout(resolve,100));
        for(const format of ['XML','JSON','Map']){
            const name='provisioningData'+format,key=format.toLowerCase();
            try{
                await call(()=>p.subscribe({name,onReceive:(event,data)=>{
                    if(!valid())return;
                    try{
                        const o=typeof event==='string'?{section:event,data}:Array.isArray(event)?
                            {section:event[0],data:event[1]}:event;
                        if(o)onData(key,o.section,o.data);
                    }catch(e){/* Never log event data. */}
                }}));
                formats[key]=true;
            }catch(e){formats[key]=false;}
        }
        if(!valid())throw Error('cancelled');
        return {formats,close,
            meta:key=>call(()=>{
                if(key!=='otaID'&&key!=='provisioningAttributes')throw Error('unknown');
                return p.getValue(key,1600);
            }),
            networkSetting:expression=>call(()=>{
                if(!['gprs.apn','gprs/apn','dns.nameserver','dns/nameserver'].includes(expression))throw Error('unknown');
                return p.callMethod('getValue',{expression},1300);
            }),
            filter:section=>call(()=>p.callMethod('setFilterForProvisioningData',{section},2000)),
            query:expression=>call(()=>p.callMethod('getValueJSON',{expression},2200))};
    }catch(e){close();throw e;}
}
// Discovery only. No business methods, reads or writes on this proxy.
function online(p,seen){
    return (typeof p.isAvailable==='function'?p.isAvailable():seen)===true;
}
// Both catalogues use USER_UPDATE = 0. No method, payload or cause from the UI.
// Inspect only this invocation's typed result. All three inspected ID7 contracts
// have zero outputs. An untyped payload, another event or a local IP is not proof.
function updateReceipt(cfg,service,method,reply){
    const empty=reply==null||typeof reply==='object'&&Object.keys(reply).length===0;
    const contract=cfg&&cfg.methods&&cfg.methods.updateProvisioning;
    const out=contract&&contract.outputs;
    const summary={shape:empty?'empty':'unverified',outputCount:null};
    if(!contract||cfg.serviceId!==service||contract.methodId!==method||!Array.isArray(out))return summary;
    summary.outputCount=out.length;
    // Fail closed on existing ID7. Only a typed, explicit, single egress name
    // on the call itself could be used by a provider extending the contract.
    if(out.length!==1||!out[0]||out[0].name!=='egressInterfaceName'||out[0].dataRef!=='Utf8D'||
        out[0].dimension||!reply||typeof reply!=='object'||Array.isArray(reply)||
        Object.keys(reply).length!==1||!Object.prototype.hasOwnProperty.call(reply,out[0].name))return summary;
    const name=reply[out[0].name];
    if(typeof name==='string'&&/^(?:wlan|vlan|eth|rmnet_data|ncm)[0-9]{1,3}(?:\.[0-9]{1,4})?$/.test(name))
        return {shape:'directEgress',outputCount:1,name};
    return summary;
}
function requestUserUpdate(p,cfg,service,method,seen,dispatch){
    return nativeTick(()=>{
        if(!online(p,seen())||typeof p.callMethod!=='function'||!dispatch())throw Error('inactive');
        return p.callMethod('updateProvisioning',{cause:0},4500);
    },true).then(reply=>updateReceipt(cfg,service,method,reply));
}
async function telematicAvailability(active,retain){
    if(!someip)return 'noRuntime';
    let cfg;
    try{cfg=loadConfig('de.bmw.infotainment.telematic.ecall.ProvisioningTelematicECU');}
    catch(e){return 'noConfig';}
    let p,seen=null,kept=false;
    try{
        await nativeTick(async()=>{
            if(!active())return;
            p=await someip.buildProxy(cfg,'1');
            if(active())await p.init();
        });
        if(!active()||!p)return 'cancelled';
        if(typeof p.subscribeToAvailability==='function'){
            try{await nativeTick(()=>active()&&p.subscribeToAvailability(v=>{
                if(active()&&typeof v==='boolean')seen=v;
            }));}catch(e){/* older runtime may support only isAvailable */}
        }
        for(let i=0;i<16&&active();i++){
            if(typeof p.isAvailable==='function'){
                const v=await nativeTick(()=>active()?p.isAvailable():null);
                if(typeof v==='boolean')seen=v;
            }
            if(seen===true&&active()){
                if(!retain)return 'available';
                kept=true;
                return {requestUserUpdate:dispatch=>requestUserUpdate(p,cfg,45212,1,()=>seen,()=>kept&&active()&&dispatch()),
                    close(){if(kept){kept=false;nativeTick(()=>p.shutdown&&p.shutdown()).catch(()=>{});}}};
            }
            if(!p.isAvailable&&!p.subscribeToAvailability)break;
            if(i<15)await new Promise(resolve=>setTimeout(resolve,100));
        }
        return seen===false?'notSeen':'unknown';
    }catch(e){return 'error';}
    finally{if(!kept&&p&&p.shutdown)nativeTick(()=>p.shutdown()).catch(()=>{});}
}
const openTelematicUpdate=active=>telematicAvailability(active,true);
// One read per collection. Do not retain or log certificate material.
async function certificateDates(active,reduce){
    if(!someip)return {state:'noRuntime'};
    let p;
    try{
        const cfg=loadConfig('de.bmw.infotainment.telematic.certificatemanager.CertificateManager');
        await nativeTick(async()=>{
            if(!active())return;
            p=await someip.buildProxy(cfg,'1');
            if(active())await p.init();
        });
        if(!active()||!p)return {state:'cancelled'};
        if(p.isAvailable){
            let seen=false;
            for(let i=0;i<10&&active();i++){
                if(await nativeTick(()=>active()&&p.isAvailable())){seen=true;break;}
                await new Promise(resolve=>setTimeout(resolve,100));
            }
            if(!seen)return {state:'notSeen'};
        }
        const data=await nativeTick(()=>active()?p.getValue('allCertificates',2200):null);
        return active()?reduce(data):{state:'cancelled'};
    }catch(e){return {state:'unavailable'};}
    finally{if(p&&p.shutdown)nativeTick(()=>p.shutdown()).catch(()=>{});}
}
module.exports = { certificateDates, watch, atmStatusChannel, provisioningChannel, telematicAvailability, openTelematicUpdate };
