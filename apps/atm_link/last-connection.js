'use strict';
// ATM2 018.003.020: DiagDataRead.statusLastConnectionTel. The radio fields
// describe the read, while addrext may predate it. Never use it as a target.
const net=require('net'),tools=require('./ip-tools');
const states={0:'NOT_REGISTERED_NOT_SEARCHING',1:'REGISTERED_FULL_SERVICE',
    2:'NOT_REGISTERED_SEARCHING',3:'NOT_REGISTERED_NO_COVERAGE',
    4:'REGISTERED_ROAMING',5:'REGISTERED_ROAMING_OFFNET',
    16:'REGISTERED_LIMITED_SERVICE',255:'UNKNOWN'};
const radios=['GSM','GPRS','EDGE','UMTS','HSPA','HSPA+','LTE'];
function ip(text){
    if(!text)return 'empty';
    const f=net.isIP(text);
    if(!f||text.includes('%'))return 'invalid';
    if(tools.bytes(text,f).every(x=>x===0))return 'unspecified';
    return f===4?'ipv4':'ipv6';
}
function decode(b){
    const bad={state:'format',payloadLength:b.length};
    // Status byte may be zero. The only NUL delimiter follows the address.
    const end=b.indexOf(0,1);
    if(end<1||end>46||b.length-end-1!==8)return bad;
    const value=b.toString('latin1',1,end),family=ip(value);
    const network=b.toString('latin1',end+1,b.length-2);
    const signal=b[b.length-2]-48,tech=b[b.length-1];
    if(family==='invalid'||!/^\d{6}$/.test(network)||signal<0||signal>5)return bad;
    return {state:'ok',payloadLength:b.length,status:b[0],registration:states[b[0]]||'unmapped',
        ip:family,network,signal,technology:tech,radio:tech===255?'unknown':radios[tech]||'unmapped'};
}
function summarize(pair,v,personal){
    const r=pair.d035||{state:pair.state==='idle'?'notRead':'skipped',reason:pair.state};
    const out=Object.assign({source:'ATM2 D035',addressAge:'unknown',serviceApn:'unverified',
        atmInternet:'unverified',mguMatch:'unknown',publicMatch:'unknown'},r);
    const a=personal&&personal.jobs&&personal.jobs.d035;
    const s=a&&a.STAT.STAT_IP_ADRESSE_TEXT;
    if(r.state!=='ok'||!['ipv4','ipv6'].includes(r.ip)||!s||ip(s)!==r.ip)return out;
    out.mguMatch=require('./connectivity').sourceMatch(v.ipSummary,s);
    const p=personal.publicApn&&personal.publicApn.address;
    if(p&&['ipv4','ipv6'].includes(ip(p))){
        const bytes=x=>tools.bytes(x,net.isIP(x)).join('.');
        out.publicMatch=bytes(s)===bytes(p)?'same':'different';
    }
    return out;
}
module.exports={decode,summarize};
