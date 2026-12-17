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
async function watch(iface, instance, handlers, log, opts) {
    const res = { iface, available: false, proxy: null, error: null, shutdown: () => Promise.resolve() };
    if (!someip) { res.error = 'someip native module not available'; return res; }
    try {
        const cfg = loadConfig(iface);
        const p = await nativeTick(() => someip.buildProxy(cfg, String(instance)).then((px) => px.init().then(() => px)));
        res.proxy = p;
        res.shutdown = () => Promise.resolve().then(() => p.shutdown && p.shutdown()).catch(() => {});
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
// Only the ATM2 profile-status read is exposed to the UI. No generic request API.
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
        return {close,read:()=>nativeTick(()=>{
            if(!active)throw Error('closed');
            return p.callMethod('sendTasuRequest',{sourceAddress:0xf2,targetAddress:0x61,
                serviceID:0x22,subroutineID:0,udsDataLength:2,udsData:Buffer.from([0xd2,0x6e]),deadlockTime:0},3500);
        })};
    }catch(e){close();throw e;}
}
module.exports = { watch, atmStatusChannel };
