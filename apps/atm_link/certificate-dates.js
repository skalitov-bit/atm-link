'use strict';
// MGU CertificateManager is not established to be the NECEMA client store.
// validTo is UInt32 TimeDate with no epoch in the catalog. Only trust parsed X.509 dates.
function summarize(data,now){
    const rows=Array.isArray(data)?data:data&&(data.value||data.allCertificates);
    if(!Array.isArray(rows)||rows.length>255)return {state:'format'};
    let Reader;
    try{Reader=require('crypto').X509Certificate;}catch(e){}
    const r={state:rows.length?'read':'empty',source:'MGU CertificateManager',at:now,
        count:rows.length,declaredDates:0,parsed:0,expired:0,future:0,inWindow:0,
        decoder:typeof Reader==='function',necemaMapping:'unknown'};
    for(const item of rows){
        if(!item)continue;
        if(Number.isInteger(item.validTo)&&item.validTo>0&&item.validTo<0xffffffff)r.declaredDates++;
        if(!r.decoder||typeof item.cert!=='string'||item.cert.length>8196)continue;
        try{
            const raw=item.cert.replace(/\0+$/,'').trim();
            const cert=new Reader(raw.startsWith('-----BEGIN CERTIFICATE-----')?raw:Buffer.from(raw,'base64'));
            const from=Date.parse(cert.validFrom),to=Date.parse(cert.validTo);
            if(!Number.isFinite(from)||!Number.isFinite(to)||from>to)continue;
            r.parsed++;
            if(now>to)r.expired++;
            else if(now<from)r.future++;
            else{
                r.inWindow++;
                if(!r.nextExpiry||r.nextExpiry>to)r.nextExpiry=to;
            }
        }catch(e){/* unsupported encoding */}
    }
    return r;
}
module.exports={summarize};
