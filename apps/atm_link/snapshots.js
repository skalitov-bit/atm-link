'use strict';
// Fixed records from ATM02.prg, DTCSNAPSHOTIDENTIFIER and FUMWELTTEXTE.
// Never search the payload for a DID: unknown lengths invalidate the whole reply.
const widths={
    0x1700:3,0x1701:4,0x1702:3,0x1731:1,0x1750:1,0x1751:3,0x1768:4,0x1769:6,
    0x17ee:2,0x17ef:2,0x17f0:1,0x17f1:10,0x17f3:1,0x17f4:1,0x17f5:1,0x17f6:20,0x17f7:20,
    0xe374:27,0xe382:1,0xe383:2
};
const codes={network:'03178A',fallback:'B7F352',sua:'B7F353'};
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
            if(key==='network'){
                if(did===0x17f0)row.cdReason=b[i];
                if(did===0x17f5){row.ps=b[i]&15;row.cs=b[i]>>4;}
                if(did===0x17f6||did===0x17f7){
                    const text=b.toString('latin1',i,i+size).replace(/[\x00\xff ]+$/g,'');
                    if(text==='Paket Switch'||text==='Voice Switch')row.domain=text==='Paket Switch'?'PS':'CS';
                }
            }
            if(key==='fallback'&&did===0xe382)row.fallbackReason=b[i];
            if(key==='sua'&&did===0xe383)row.suaState=b.readUInt16BE(i);
            i+=size;
        }
        if(Object.keys(row).length>1)records.push(row);
    }
    return records.length?{state:'ok',records}:{state:'noRecords'};
}
module.exports={codes,decode};
