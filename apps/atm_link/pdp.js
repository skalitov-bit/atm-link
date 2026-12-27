'use strict';
// A source-aware snapshot: no AT transport, equipment discovery or writes.
// Keep a serialized safe summary independent from the private payload.
function receipt(key,reading,job){
    const row={did:key.toUpperCase(),state:reading.state,at:reading.at,nrc:reading.nrc,
        request:job?job._REQUEST:null,bytes:job?job.responseBytes:null};
    if(job&&job._RESPONSE)row.receivedAt=job.at;
    return row;
}
function summarize(link,v,stash,review,catalog){
    const a=link.publicApn,l=link.lastConnection,i=link.internet;
    const modem=(link.backendDiagnostics.modem||{}).configuration||{};
    const jobs=stash.jobs||{},cfg=stash.configuredValues||{};
    const evidence={source:'MGU SOME/IP catalog',state:review?'reviewed':(catalog||{}).state||'unverified',
        interfaces:review&&review.interfaces,checkedAt:review&&review.at};
    const access=review?'noKnownReader':'unverified';
    const explicit=a.state==='ok'&&a.apn==='named'&&stash.publicApn&&stash.publicApn.name;
    const match=explicit&&cfg.apn?explicit.toLowerCase()===cfg.apn.toLowerCase()?'same':'different':'unavailable';
    const address=l.state==='ok'&&['ipv4','ipv6'].includes(l.ip);
    const outcome=l.state!=='ok'?'lastUnknown':!address?'noLastAddress':
        a.state!=='ok'?'publicUnknown':a.apn==='inactive'?'lastWithInactivePublic':
        l.publicMatch==='same'?'sameAddress':l.publicMatch==='different'?'differentAddresses':'lastOnly';
    stash.dataAddresses=require('./connectivity').ipReadings(v.ipSummary);
    return {observedAt:link.at,privateData:false,catalog:evidence,
        access:{at:access,ril:access,commandsSent:false,basis:'catalogOnly'},
        atm2:{source:'ATM2 / InternalTasu',contexts:{state:access,items:null},activeCids:{state:access,items:null},
            gateway:{state:access},dns:{state:access},serviceApn:{state:access},activePdpRead:false,
            publicApn:{state:a.state,apn:a.apn,ip:a.ip,at:a.at,nrc:a.nrc},
            lastIp:{state:l.state,ip:l.ip,at:l.at,age:'unknown',nrc:l.nrc}},
        reads:{D035:receipt('d035',l,jobs.d035),E405:receipt('e405',a,jobs.e405)},
        mgu:{dataCommunication:{at:v.ipObservedAt,addresses:link.ipSummary,data:link.data},
            acm:link.acm,resolvers:i.resolverCounts,configuration:{source:'MGU Provisioning',
                settings:i.mguSettings,sourcePolicy:modem.sourcePolicy,ipPolicy:modem.ipPolicy}},
        comparison:{publicVsService:'unavailable',publicVsConfigured:match,
            lastVsPublic:l.publicMatch,lastVsMgu:l.mguMatch,readGapMs:Number.isFinite(l.at)&&Number.isFinite(a.at)?Math.abs(l.at-a.at):null},
        outcome,atmInternet:'unverified'};
}
function personal(report,stash){
    const out=JSON.parse(JSON.stringify(report));
    out.privateData=true;
    for(const did of ['D035','E405']){
        const job=(stash.jobs||{})[did.toLowerCase()];
        if(job&&job._RESPONSE)out.reads[did].responseHex=job._RESPONSE;
    }
    const last=(stash.jobs||{}).d035;
    if(last&&last.state==='ok')out.atm2.lastIp.address=last.STAT.STAT_IP_ADRESSE_TEXT;
    if(stash.publicApn)Object.assign(out.atm2.publicApn,stash.publicApn);
    if(out.mgu.dataCommunication.addresses)out.mgu.dataCommunication.values=stash.dataAddresses;
    if(stash.resolvers&&out.mgu.resolvers)out.mgu.resolvers.values=stash.resolvers;
    if(stash.configuredValues)out.mgu.configuration.values=stash.configuredValues;
    if(stash.settingReplies)out.mgu.configuration.replies=stash.settingReplies;
    return out;
}
module.exports={summarize,personal};
