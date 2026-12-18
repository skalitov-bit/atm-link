'use strict';
// Fixed records from ATM02.prg, DTCSNAPSHOTIDENTIFIER and FUMWELTTEXTE.
// Never search the payload for a DID: unknown lengths invalidate the whole reply.
const widths={
    0x1700:3,0x1701:4,0x1702:3,0x1731:1,0x1750:1,0x1751:3,0x1768:4,0x1769:6,
    0x17ee:2,0x17ef:2,0x17f0:1,0x17f1:10,0x17f3:1,0x17f4:1,0x17f5:1,0x17f6:20,0x17f7:20,
    0xe374:27,0xe382:1,0xe383:2
};
const codes={network:'03178A',fallback:'B7F352',sua:'B7F353'};
const N=require('./networks');
function time17F1(buf){
    // ATM2 formats ddMMyyHHmm. PRG specifies ten text bytes. Some exports
    // retain the five packed bytes and padding. No time zone is specified.
    let s=buf.toString('latin1'),encoding='text';
    if(!/^\d{10}$/.test(s)){
        if(!/^[\0\xff ]{5}$/.test(s.slice(5)))return;
        s=buf.toString('hex',0,5);encoding='packed';
    }
    if(!/^\d{10}$/.test(s)||s==='0101000000')return;
    // 01-01-70 00:00 is ambiguous (epoch / invalid GPS time). Do not
    // manufacture a 2070 event or convert it into an observed network time.
    if(s==='0101700000')return {invalid:true};
    const [day,month,yy,hour,minute]=s.match(/../g).map(Number);
    const date=new Date(Date.UTC(2000+yy,month-1,day,hour,minute));
    if(day<1||month<1||month>12||hour>23||minute>59||date.getUTCDate()!==day||date.getUTCMonth()!==month-1)return;
    return {encoding,value:date.toISOString().slice(0,16)};
}
function readField(row,did,b,i,size){
    const value=b[i];
    if(did===0x17ee||did===0x17ef){
        const n=b.readUInt16BE(i);
        if(n>0&&n<=999)row[did===0x17ee?'mcc':'mnc']=n;
    }
    if(did===0x17f0)row.cdReason=value;
    if(did===0x17f1){
        const t=time17F1(b.slice(i,i+size));
        if(t&&t.invalid)row.timeInvalid=true;
        else if(t)row.eventTime=t;
    }
    if(did===0x17f3)row.tech=value;
    if(did===0x17f4)row.rssiRaw=value;
    if(did===0x17f5){row.ps=value&15;row.cs=value>>4;}
    if(did===0x17f6||did===0x17f7){
        const text=b.toString('latin1',i,i+size).replace(/[\x00\xff ]+$/g,'');
        const tag=Object.prototype.hasOwnProperty.call(N.labelsByField,text)?N.labelsByField[text]:null;
        if(tag)row[did===0x17f6?'info':'task']=tag;
    }
}
function finalize(row){
    const tags=[row.info,row.task].filter(Boolean);
    if(tags.length===2&&tags[0]!==tags[1])row.labelConflict=true;
    else if(tags[0]==='PS'||tags[0]==='CS')row.domain=tags[0];
}
function decode(key,b){
    if(b.length<6||b[0]!==0x59||b[1]!==4||b.toString('hex',2,5).toUpperCase()!==codes[key])return null;
    const records=[],seen=new Set(),bad={state:'format'};
    let i=6;
    while(i<b.length){
        if(i+2>b.length||records.length>=8)return bad;
        const id=b[i++],count=b[i++],dids=new Set(),row={record:id};
        if(!count||seen.has(id))return bad;
        seen.add(id);
        for(let j=0;j<count;j++){
            if(i+2>b.length)return bad;
            const did=b.readUInt16BE(i),size=widths[did];i+=2;
            if(!size||i+size>b.length||dids.has(did))return bad;
            dids.add(did);
            if(key==='network')readField(row,did,b,i,size);
            if(key==='fallback'&&did===0xe382)row.fallbackReason=b[i];
            if(key==='sua'&&did===0xe383)row.suaState=b.readUInt16BE(i);
            i+=size;
        }
        if(key==='network')finalize(row);
        if(Object.keys(row).length>1)records.push(row);
    }
    const result=records.length?{state:'ok',records}:{state:'noRecords'};
    if(key==='network')result.snapshotStatus=b[5];
    return result;
}
module.exports={codes,decode};
