'use strict';
const fs=require('fs'),ip=require('./ip-tools');
const limit=64;
const labels=['UNKNOWN','NOT_AVAILABLE','DAS','OTA'];
const known=x=>x===2||x===3;
const timestamp=n=>Number.isSafeInteger(n)&&n>0&&n<8640000000000000;
const date=s=>typeof s==='string'&&/^\d\d\.\d\d\.20\d\d$/.test(s);
const valid=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
const keys={profile:3,update:4,startable:1};
const params=['http_response_timeout','http_request_processing_timeout','parallel_transfers'];
function clean(row){
    const out={};
    for(const k of Object.keys(keys))if(valid(row[k],keys[k]))out[k]=row[k];
    if(date(row.date))out.date=row.date;
    return out;
}
function event(row){
    if(!row||!timestamp(row.at)||!['initial','switch','state','date','failure','availability'].includes(row.kind))return;
    const item=Object.assign({at:row.at,kind:row.kind},clean(row));
    if(known(row.from))item.from=row.from;
    if(date(row.previousDate))item.previousDate=row.previousDate;
    if(row.inferred===true)item.inferred=true;
    return item;
}
function snapshot(s){
    if(!s||!timestamp(s.at)||!valid(s.net,4096)||!valid(s.net6,4096))return null;
    const value=Object.assign({at:s.at,net:s.net,net6:s.net6},clean(s));
    for(const k of params)if(valid(s[k],999999))value[k]=s[k];
    if([1,2].includes(s.line)&&/^\d{6}$/.test(s.home)&&/^\d{5,6}$/.test(s.plmn)){
        value.line=s.line;value.home=String(s.home);value.plmn=String(s.plmn);
        const b=s.bmw;
        if(b&&timestamp(s.counterAt)&&s.counterAt<=s.at&&valid(b.records,100)&&b.records>0&&
            [b.rx,b.tx].every(n=>valid(n,b.records*4294967295))){
            value.counterAt=s.counterAt;value.bmw={rx:b.rx,tx:b.tx,records:b.records};
        }
    }
    return value;
}
function summarize(rows){
    const events=rows.map(row=>{
        const item=Object.assign({},row);
        if(item.profile!==undefined)item.source=labels[item.profile];
        if(known(item.from))item.fromSource=labels[item.from];
        return item;
    });
    const direct=events.filter(r=>!r.inferred&&r.kind==='switch');
    return {source:'MGU Provisioning',limit,events,switches:direct.length,
        lastSwitch:direct[direct.length-1],lastFailure:events.filter(r=>r.kind==='failure').pop()};
}
class Timeline{
    constructor(file,legacy){
        this.file=file;this.rows=[];this.baseline=null;this.dirty=false;this.failed=false;
        this.capture=new (require('./route-capture').RouteCapture)(()=>{this.dirty=true;if(this.changed)this.changed();},()=>this.key);
        this.reset();
        try{
            if(fs.existsSync(file)){
                if(fs.statSync(file).size>32768)throw Error();
                const saved=JSON.parse(fs.readFileSync(file,'utf8'));
                if(saved.version!==1||!Array.isArray(saved.events))throw Error();
                this.rows=saved.events.slice(-limit).map(event).filter(Boolean);
                this.baseline=snapshot(saved.previous);
                this.capture.load(saved.captures);
                if(typeof saved.key==='string'&&/^[0-9a-f]{64}$/.test(saved.key)){
                    this.key=saved.key;
                    for(const k of ['net','net6'])if(this.baseline&&typeof saved.previous[k+'Tag']==='string'&&/^[0-9a-f]{64}$/.test(saved.previous[k+'Tag']))
                        this.baseline[k+'Tag']=saved.previous[k+'Tag'];
                }
            }else if(legacy){
                // Old frames have no session markers. Keep them separate from direct observations.
                for(const row of legacy)if(row.line===1&&timestamp(row.at))this.observe(row.at,clean(row),true);
                this.reset();
            }
        }catch(e){this.failed=true;}
        if(!this.key)this.newKey();
    }
    newKey(){
        try{this.key=require('crypto').randomBytes(32).toString('hex');}catch(e){this.key=null;}
    }
    reset(){this.capture.cancel();this.last={};this.lastAt=0;}
    observe(at,values,inferred){
        if(!timestamp(at))return;
        if(at<this.lastAt||at-this.lastAt>45000)this.reset();
        const change=clean(values);
        if(!Object.keys(change).length)return;
        this.lastAt=at;
        const old=this.last,current=Object.assign({},old,change);
        this.last=current;
        const add=(kind,extra)=>{
            const row=Object.assign({kind,at},current,extra);
            if(inferred)row.inferred=true;
            if(!inferred&&this.reader){
                if(kind==='state')this.capture.cancel('offline');
                else if(kind==='initial'||kind==='switch')this.capture.capture(row,this.reader);
            }
            this.rows.push(row);
            if(this.rows.length>limit)this.rows.shift();
            this.dirty=true;
        };
        if(change.profile!==undefined&&old.profile!==current.profile){
            if(known(current.profile)&&known(old.profile))add('switch',{from:old.profile});
            else add(known(current.profile)?'initial':'state');
        }
        if(change.date&&change.date!==old.date)add('date',old.date?{previousDate:old.date}:{});
        if(change.update===3&&old.update!==3)add('failure');
        if(change.startable!==undefined&&old.startable!==undefined&&change.startable!==old.startable)add('availability');
    }
    compare(routes,v,now,after){
        const a=routes.analysis||{},prev=this.baseline;
        const out={source:'MGU Provisioning',state:'incomplete',previous:snapshot(prev)};
        if(routes.disagreement||(a.conflicts||[]).length){out.state='conflict';return out;}
        if(!a.net||!a.net6||routes.state!=='received'||a.net.total!==routes.net||a.net6.total!==routes.net6)return out;
        const next=snapshot(Object.assign({},routes.dumm,clean(v),{
            at:now,net:routes.net,net6:routes.net6,line:v.line,home:v.home,plmn:v.code,
            counterAt:after&&after.at,bmw:after&&after.bmw}));
        if(!next)return out;
        out.current=snapshot(next);
        out.state=prev&&prev.at<=now?'compared':'baseline';
        for(const k of ['net','net6']){
            const tag=ip.signature(a[k]);
            if(tag)next[k+'Tag']=tag;
            if(out.state==='compared'){
                const delta=next[k]-prev[k];
                out[k]={delta,contents:delta!==0?'different':tag&&prev[k+'Tag']?
                    (tag===prev[k+'Tag']?'same':'different'):'unverified'};
            }
        }
        if(out.state==='compared')out.dummChanges=params.filter(k=>prev[k]!=null&&next[k]!=null&&prev[k]!==next[k]);
        this.baseline=next;this.dirty=true;
        return out;
    }
    flush(now,force){
        if(!this.dirty||!force&&this.written&&now>=this.written&&now-this.written<5000)return;
        this.written=now;
        try{
            const data={version:1,key:this.key,events:this.rows,previous:this.baseline,captures:this.capture.rows};
            fs.writeFileSync(this.file+'.tmp',JSON.stringify(data),{mode:384});
            fs.renameSync(this.file+'.tmp',this.file);this.dirty=false;this.failed=false;
        }catch(e){this.failed=true;}
    }
    clear(){
        for(const f of [this.file,this.file+'.tmp'])if(fs.existsSync(f))fs.unlinkSync(f);
        this.capture.clear();this.rows=[];this.baseline=null;this.reset();this.newKey();this.dirty=false;this.failed=false;
    }
    summary(){return Object.assign(summarize(this.rows),{saveFailed:this.failed,routeCaptures:this.capture.summary()});}
}
module.exports={Timeline};
