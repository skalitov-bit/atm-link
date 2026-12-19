'use strict';
const fs=require('fs');
const M=require('./model');
const limit=120;
const keys=M.cols.filter(k=>k!=='operator').concat(['home']);
const maxima={sim:6,cs:10,ps:10,rat:8,rssi:31,data:3,profile:3,update:4,lsc:2,send:1,
    startable:1,testOTA:1,fStatus:65535,dealer:1,r360:1,finder:1};
function clean(v){
    const row={line:v.line===2?2:1};
    keys.forEach(k=>{
        const n=v[k];
        if(k==='home'||k==='code'||k==='date'){
            if(typeof n==='string'&&(k!=='date'?/^\d{5,6}$/:/^\d\d\.\d\d\.20\d\d$/).test(n))row[k]=n;
        }else if(Number.isInteger(n)&&n>=0&&n<=maxima[k])row[k]=n;
    });
    return row;
}
function stamped(v,t){
    const r=clean(v);
    if(Number.isSafeInteger(t)&&t>0&&t<8640000000000000)r.at=t;
    return r;
}
function load(file){
    try{
        if(fs.statSync(file).size>65536)return [];
        const a=JSON.parse(fs.readFileSync(file,'utf8'));
        return a.slice(-limit).map(o=>stamped(o,o.at)).filter(o=>o.at);
    }catch(e){return [];}
}
function stamp(t){
    const d=new Date(t);
    return M.formatDate(t)+':'+M.pad(d.getSeconds());
}
class Journal{
    constructor(file){
        this.file=file;this.rows=load(file);this.last={};this.changed=false;
        this.written=0;this.failed=false;
    }
    reset(){this.last={};}
    observe(v,now){
        if(!v.home&&!v.counts['Telephone'+v.line]&&!v.fields)return;
        const row=stamped(v,now);
        if(!row.at||Object.keys(row).length<=2)return;
        const prev=this.last[row.line];
        // Ignore signal jitter. Keep complete frames, including a return to a previous network.
        const diff=keys.filter(k=>k!=='rssi'&&(!prev||row[k]!==prev[k]));
        if(prev&&!diff.length)return;
        const old=this.rows[this.rows.length-1];
        // Combine partial initial callbacks, but never erase a known registration transition.
        if(old===prev && prev && now>=prev.at && now-prev.at<1000 &&
            diff.every(k=>!M.ok(prev[k])&&M.ok(row[k])))this.rows.pop();
        this.rows.push(row);this.last[row.line]=row;
        if(this.rows.length>limit)this.rows.shift();
        this.changed=true;
    }
    flush(now,force){
        if(!this.changed||(!force&&this.written&&now>=this.written&&now-this.written<15000))return;
        this.written=now;
        try{
            const tmp=this.file+'.tmp';
            fs.writeFileSync(tmp,JSON.stringify(this.rows),{mode:384});
            fs.renameSync(tmp,this.file);this.changed=false;this.failed=false;
        }catch(e){this.failed=true;}
    }
    clear(){
        for(const f of [this.file,this.file+'.tmp'])if(fs.existsSync(f))fs.unlinkSync(f);
        this.rows=[];this.changed=false;this.failed=false;
    }
}
function events(rows){
    const prev={},result=[];
    for(const row of rows){
        const p=prev[row.line]||(prev[row.line]={});
        for(const k of ['home','sim','profile','date','update','startable','lsc','r360']){
            if(row[k]===undefined)continue;
            if(row[k]!==p[k]&&(p[k]!==undefined||(k==='sim'&&row[k]===6)||(k==='update'&&row[k]===3))){
                const e={line:row.line,at:row.at,key:k,to:row[k]};
                if(p[k]!==undefined)e.from=p[k];
                result.push(e);
            }
            p[k]=row[k];
        }
    }
    return result;
}
function report(v,saved,history,now,d26e,localization,subscription,inbox,ntrm,atm){
    const rows=history.slice(-limit).map(r=>stamped(r,r.at));
    return {app:'ATM Link',version:'1.15.0',utc:new Date(now).toISOString(),
        simEvidence:require('./sim-evidence').analyze(v,d26e,atm,now),
        current:stamped(v,v.at),d26e:d26e||{state:'idle'},events:events(rows),esim:v.esim||null,saved:saved?stamped(saved,saved.at):null,
        localization:localization||{state:'idle'},
        registration:require('./registration').analyze(v,localization,rows),
        ntrm:ntrm||require('./ntrm').summary('idle'),
        inbox:inbox||{live:{state:'notExposed'},content:{state:'notExposed'},mguTrace:{state:'idle'}},
        subscription:subscription||{state:'idle'},
        available:Object.keys(v.counts).reduce((a,k)=>{if(/^(Telephone[12]|RemoteServices1|Provisioning1|DataCommunication1)$/.test(k)&&Number.isInteger(v.counts[k]))a[k]=v.counts[k];return a;},{}),
        history:rows,
        units:'simEvidence compares selected NAD with ATM data. Codes are MCC + zero-padded MNC. same means equal reported values, not proof of installed hardware. Times measure local reads, not SIM refresh. at = Unix ms. cs/ps = SOME/IP registration states, not network reject causes. code = observed PLMN. home = SMCC + SMNC. events compare known readings by line. notExposed = unavailable through these MGU interfaces. inbox.mguTrace is head unit trace status only. ntrm.catalog compares the local SOME/IP definitions to the reviewed ID7 file. No ATM2 trace was read. registration.bmw records are historical, readAt is query time. registration.b7f314 shows a stored IS entry, supported status bits and possible triggers from reference firmware only. cycle refers to the diagnostic operation cycle. No inferred modem cause or network attribution. Frames count observations, not attempts. russia.live groups by selected line, reported home and PLMN. russia.stored groups ATM records by their own MCC/MNC only, without SIM attribution. Only 17F0=08 counts as denial. 17F1 has no known time zone. 17F4 is raw RSSI. 17F5 is a PRG interpretation, unreliable as a denial domain. info/task are known tags from 17F6/17F7. localization: A0EF download and A0EE switch result codes 0 unknown, 1 running, 2 complete, 3 error, 4 not started, 5 unknown profile, 6 waiting for parking. downloadReadings holds up to 12 successful A0EF reads in this app session. Times are read times. Code 4 also follows resets. nameKind describes the reply only. eraMarker is the literal RUSSIA, other names are withheld. targetMcc is a numeric name only. No download or activation can be inferred from the name. dtc and info are filtered FS and IS records (mask 0x0C). network/fallback/sua are stored snapshots only. cdReason is BMW 17F0, not a modem reject cause. Snapshot PS and CS use PRG codes. NRC is a diagnostic refusal. subscription is the MGU provider view. listMatch compares the returned list to observed line 1 MCC at request time. cacheMatch and download use reads within 5 minutes. voiceGate refers to the voice condition only, not a trigger. fullVoiceSeen covers only logged frames on that MCC. Missing values are unknown. D26E is one cached ATM read (04=active). data = MGU connection. Missing fields are unknown. esim.selector is cSIM only, not a D26E inventory. Profile status 0=enabled, 1=disabled. Indices are local to this list. Proxy and modem are separate sources.'};
}
module.exports={Journal,report,stamp,clean,events};
