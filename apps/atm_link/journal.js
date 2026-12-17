'use strict';
const fs=require('fs');
const M=require('./model');
const limit=120;
const keys=M.cols.filter(k=>k!=='operator');
const maxima={sim:6,cs:10,ps:10,rat:8,rssi:31,data:3,profile:3,update:4,lsc:2,send:1,
    startable:1,testOTA:1,fStatus:65535,dealer:1,r360:1,finder:1};
function clean(v){
    const row={line:v.line===2?2:1};
    keys.forEach(k=>{
        const n=v[k];
        if(k==='code'||k==='date'){
            if(typeof n==='string'&&(k==='code'?/^\d{5,6}$/:/^\d\d\.\d\d\.20\d\d$/).test(n))row[k]=n;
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
        if(!v.counts['Telephone'+v.line] && !v.fields)return;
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
function report(v,saved,history,now){
    return {app:'ATM Link',version:'1.1.0',utc:new Date(now).toISOString(),
        current:stamped(v,v.at),saved:saved?stamped(saved,saved.at):null,
        available:Object.keys(v.counts).reduce((a,k)=>{if(/^(Telephone[12]|RemoteServices1|Provisioning1|DataCommunication1)$/.test(k)&&Number.isInteger(v.counts[k]))a[k]=v.counts[k];return a;},{}),
        history:history.slice(-limit).map(r=>stamped(r,r.at)),
        units:'at = Unix ms. cs/ps = SOME/IP registration states, not network reject causes. code = PLMN. data = MGU connection. Missing fields are unknown.'};
}
function compact(r){
    const obj={atm:r.version,utc:r.utc,now:clean(r.current)};
    const trail=[];
    for(const row of r.history.slice(-4).reverse()){
        const next=[row.line,row.code||null,row.ps,row.data];
        if(trail.length&&String(trail[0])===String(next))continue;
        trail.unshift(next);
        if(JSON.stringify(Object.assign({},obj,{recent:trail})).length>284){trail.shift();break;}
    }
    if(trail.length)obj.recent=trail;
    return JSON.stringify(obj);
}
module.exports={Journal,report,compact,stamp,clean};
