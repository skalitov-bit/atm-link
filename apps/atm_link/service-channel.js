'use strict';
// MGU ACM counts bytes by device class. It does not expose a modem CID or peer.
const C=require('./connectivity');
const interval=5000,extended=60000;
function direction(rx,tx){
    return rx>0?(tx>0?'both':'rxOnly'):(tx>0?'txOnly':'idle');
}
function delta(a,b){
    if(!a||!b||a.state!=='ok'||b.state!=='ok'||!a.bmw||!b.bmw)return {state:'missing'};
    if(!Number.isSafeInteger(a.at)||!Number.isSafeInteger(b.at)||b.at<=a.at)return {state:'clock'};
    const x=C.traffic(a,b).bmw;
    if(x.state!=='difference'||!C.sameSeries(a,b))return {state:'notComparable'};
    return {state:direction(x.receivedBytes,x.sentBytes),receivedBytes:x.receivedBytes,sentBytes:x.sentBytes};
}
function analyze(rows){
    let rx=0,tx=0,valid=0,missing=0,breaks=0;
    const samples=rows.map((r,i)=>{
        const s={at:r.at,state:r.state,records:r.bmw&&r.bmw.records};
        if(!i)return s;
        const d=s.interval=delta(rows[i-1],r);
        if(d.state==='missing')missing++;
        else if(d.receivedBytes===undefined)breaks++;
        else {valid++;rx+=d.receivedBytes;tx+=d.sentBytes;}
        return s;
    });
    const first=rows[0]||{},last=rows[rows.length-1]||{};
    const spanMs=last.at>first.at?last.at-first.at:null;
    return {source:'MGU ACM.getTransferCount / BMW',spanMs,samples,valid,missing,breaks,
        state:breaks?'notComparable':!valid?'missing':missing?'partial':direction(rx,tx),
        receivedBytes:valid?rx:null,sentBytes:valid?tx:null};
}
function summarize(link,points,probe,minute,changed){
    const t=link.traffic||{},p=link.pdp||{},a=link.lastConnection||{};
    const m=((link.backendDiagnostics||{}).modem||{}),prev=m.sincePrevious||{};
    const past={state:'unavailable'};
    if(prev.sameNetwork&&prev.bmw&&prev.to>prev.from){
        past.from=prev.from;past.to=prev.to;
        if(prev.bmw.state==='difference'){
            past.receivedBytes=prev.bmw.receivedBytes;past.sentBytes=prev.bmw.sentBytes;
            past.state=direction(past.receivedBytes,past.sentBytes);
        }else past.state='notComparable';
    }
    const traffic=analyze([t.before||{},...points,t.after||{}]);
    traffic.requestedMs=minute?extended:null;
    traffic.networkChanged=!!changed;
    if(changed)traffic.state='networkChanged';
    const http=(link.backendDiagnostics||{}).http||{};
    const transfers={source:'MGU DUMM.transferFinished',state:http.state,total:http.total,timeouts:(http.errors||{}).TIMEOUT||0,
        scope:'selective',attribution:'unverified',recent:(http.recent||[]).map(r=>{
            const i=traffic.samples.findIndex((s,j)=>j>0&&traffic.samples[j-1].at<r.at&&r.at<=s.at);
            return {at:r.at,http:r.http,result:r.result,receivedBytes:r.receivedBytes,sentBytes:r.sentBytes,
                intervalEnd:i>0?traffic.samples[i].at:null};
        })};
    return {observedAt:link.at,transfers,home:link.home,plmn:link.plmn,packetRegistration:link.packetRegistration,
        acm:link.acm,getAccessPointName:{catalog:p.catalog,inspection:probe||'unverified',called:false,
            result:'unavailable',scope:'configuredNameOnly'},
        apn:{active:'unverified',publicE405:(link.publicApn||{}).apn,
            mguSetting:(((p.mgu||{}).configuration||{}).settings||{}).apn||'unverified',
            lastIp:a.ip,age:a.addressAge,match:a.mguMatch},
        traffic,previousDeviceTotals:past,atmSessionTraffic:'unverified',bmwServerReply:'unverified'};
}
// All reads are advanced by the foreground controller. No background interval or writes.
function tick(s,now,v,sample){
    if(!s.before||s.after)return;
    const key=[v.line,v.home,v.code];
    if(!s.network)s.network=key;
    key.forEach((value,i)=>{
        if(value&&s.network[i]&&s.network[i]!==value)s.changed=true;
        if(value&&!s.network[i])s.network[i]=value;
    });
    if(s.before.state==='pending')return;
    if(s.firstAt==null)s.firstAt=s.before.at||now;
    const elapsed=now-s.firstAt;
    s.secondsLeft=s.minute&&elapsed>=0?Math.max(0,Math.ceil((extended-elapsed)/1000)):0;
    const last=s.points[s.points.length-1]||s.before;
    if(elapsed>=0&&elapsed<extended&&s.points.length<11&&last.state!=='pending'&&
        now>=s.firstAt+(s.points.length+1)*interval&&now>=(last.at||s.firstAt)+2500)
        s.points.push(sample());
}
module.exports={summarize,analyze,tick};
