'use strict';
const net=require('net');
// Only normalized counters go into JSON. Keyed comparison values stay on this MGU.
const signatures=new WeakMap();
function bytes(s,family){
    const v4=x=>x.split('.').map(Number);
    if(family===4)return v4(s);
    const chunks=s.toLowerCase().split('%')[0].replace(/\d+\.\d+\.\d+\.\d+$/,suffix=>{
        const a=v4(suffix);
        return (a[0]*256+a[1]).toString(16)+':'+(a[2]*256+a[3]).toString(16);
    }).split('::');
    const side=x=>x?x.split(':').map(t=>parseInt(t,16)):[];
    const l=side(chunks[0]),r=side(chunks[1]),out=[];
    for(const n of l.concat(Array(8-l.length-r.length).fill(0),r))out.push(n>>8,n&255);
    return out;
}
function count(out,s){
    const a=bytes(s,net.isIP(s));
    if(a.every(x=>x===0)){out.empty++;return;}
    if(a.length===4){
        out.ipv4++;
        const sc=out.v4Scope||(out.v4Scope={private:0,shared:0,linkLocal:0,loopback:0,other:0});
        if(a[0]===127)sc.loopback++;
        else if(a[0]===169&&a[1]===254)sc.linkLocal++;
        else if(a[0]===100&&a[1]>=64&&a[1]<=127)sc.shared++;
        else if(a[0]===10||a[0]===172&&(a[1]&240)===16||a[0]===192&&a[1]===168)sc.private++;
        else sc.other++;
    }else{
        out.ipv6++;
        const sc=out.v6Scope||(out.v6Scope={linkLocal:0,uniqueLocal:0,loopback:0,mapped:0,other:0});
        if(a[0]===254&&(a[1]&192)===128)sc.linkLocal++;
        else if((a[0]&254)===252)sc.uniqueLocal++;
        else if(a.slice(0,15).every(n=>!n)&&a[15]===1)sc.loopback++;
        else if(a.slice(0,10).every(n=>!n)&&a[10]===255&&a[11]===255)sc.mapped++;
        else sc.other++;
    }
}
function parse(row){
    if(row&&typeof row==='object'&&!Array.isArray(row)){
        const value=row['#text']||row.address||row['@address']||row.destination||row['@destination'];
        const mask=[row.prefix,row['@prefix'],row.mask,row['@mask']].find(x=>x!==undefined);
        if(typeof value!=='string'||mask!==undefined&&typeof mask!=='string'&&!Number.isInteger(mask))return;
        row=mask===undefined?value:value+'/'+mask;
    }
    if(typeof row!=='string'||row.length>160)return;
    const pair=row.trim().split(/\s*\/\s*|\s+/);
    if(pair.length>2||pair[0].includes('%'))return;
    const family=net.isIP(pair[0]);
    if(!family)return;
    const address=bytes(pair[0],family),max=address.length*8;
    let prefix=max;
    if(pair.length===2){
        if(/^(0|[1-9]\d{0,2})$/.test(pair[1]))prefix=Number(pair[1]);
        else if(family===4&&net.isIP(pair[1])===4){
            const mask=bytes(pair[1],4).map(n=>(256+n).toString(2).slice(1)).join('');
            if(!/^1*0*$/.test(mask))return;
            prefix=mask.replace(/0+$/,'').length;
        }else return;
    }
    if(prefix>max)return;
    const subnet=address.map((n,i)=>n&(255<<Math.max(0,Math.min(8,8*(i+1)-prefix))));
    const nonCanonical=subnet.some((n,i)=>address[i]!==n);
    return {family,prefix,max,nonCanonical,normalized:subnet.join('.')+'/'+prefix};
}
function analyze(tree,key){
    const result={};
    for(const name of ['net','net6']){
        if(!tree||!Object.prototype.hasOwnProperty.call(tree,name))continue;
        const rows=tree[name],list=Array.isArray(rows)?rows:rows==null||rows===''?[]:[rows];
        const f={total:list.length,recognized:0,unknown:0,wrongFamily:0,nonCanonical:0,
            hosts:0,subnets:0,defaults:0,duplicates:0,prefixes:{}};
        const entries=[];
        for(const row of list){
            const p=parse(row);
            if(!p){f.unknown++;continue;}
            if(p.family!==(name==='net'?4:6)){f.wrongFamily++;continue;}
            f.recognized++;
            if(p.nonCanonical)f.nonCanonical++;
            if(!p.prefix&&!p.nonCanonical)f.defaults++;
            else if(p.prefix===p.max)f.hosts++;
            else f.subnets++;
            f.prefixes[p.prefix]=(f.prefixes[p.prefix]||0)+1;
            entries.push(p.normalized);
        }
        f.duplicates=entries.length-new Set(entries).size;
        if(key&&f.recognized===f.total&&!f.nonCanonical){
            try{signatures.set(f,require('crypto').createHmac('sha256',key).update(entries.sort().join('|')).digest('hex'));}catch(e){}
        }
        result[name]=f;
    }
    return result;
}
function combine(byFormat){
    const out={source:'MGU Provisioning',runtimeRoutesRead:false,byFormat,conflicts:[]};
    for(const k of ['net','net6']){
        const fields=['json','xml','query','map'].filter(fmt=>byFormat[fmt]&&byFormat[fmt][k]);
        if(!fields.length)continue;
        const first=byFormat[fields[0]][k];
        out[k]=first;
        out[k+'Format']=fields[0];
        if(fields.some(fmt=>{
            const item=byFormat[fmt][k];
            return JSON.stringify(item)!==JSON.stringify(first)||signatures.get(item)!==signatures.get(first);
        }))out.conflicts.push(k);
    }
    return out;
}
module.exports={bytes,count,analyze,combine,signature:row=>signatures.get(row)};
