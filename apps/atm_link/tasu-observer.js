'use strict';
// Observe one read only. The ID7 selective event supplies no fragment
// index, offset or transaction ID. Never concatenate unlabelled events.
const limit=65535;
const sampleLimit=12;
function start(){
    return {events:0,pending:0,transportPending:0,shortFrames:0,extraBytes:0,other:0,
        invalid:0,complete:0,maxBytes:0,omitted:0,samples:[]};
}
function sample(t,row){
    if(t.samples.length===sampleLimit){
        // Keep the first event and the newest events including the final reply.
        t.samples.splice(1,1);t.omitted++;
    }
    t.samples.push(row);
}
function observe(t,key,v,ms){
    t.events++;
    const raw=v&&v.udsResponse, b=raw&&raw.data?raw.data:raw;
    const n=b&&b.length;
    const busy=v&&[1,'1','REQUEST_PENDING'].includes(v.errorCode);
    if(busy)t.transportPending++;
    if(!Number.isInteger(n)||n<9){
        if(!busy)t.invalid++;
        sample(t,{ms,kind:busy?'transportPending':'unframed'});
        return 'wait';
    }
    if(b[0]!==240||b[1]!==242||b[2]!==113||b[6]!==97){
        t.other++;return 'wait';
    }
    const did=parseInt(key,16);
    if(n>=12 && !(b[9]===127&&b[10]===34) &&
       !(b[9]===98&&b[10]===(did>>>8)&&b[11]===(did&255))){
        t.other++;return 'wait';
    }
    if(n>limit||![b[7],b[8]].every(x=>Number.isInteger(x)&&x>=0&&x<=255)){
        t.invalid++;sample(t,{ms,kind:'invalidSize'});return 'format';
    }
    const uds=b[7]*256+b[8],row={ms,bytes:n,uds};
    t.maxBytes=Math.max(t.maxBytes,n);
    // Record the outer length separately. Do not assume its unit includes
    // the nine-byte wrapper on every vehicle.
    if(v.udsResponseLength!==undefined){
        const outer=v.udsResponseLength;
        if(Number.isInteger(outer)&&outer>=0&&outer<=limit){
            row.reported=outer;
            row.lengthBasis=outer===n?'frame':outer===n-9?'payload':'different';
        }else row.lengthBasis='invalid';
    }
    let action='decode';
    if(uds<3||uds+9>limit){t.invalid++;row.kind='invalidSize';action='format';}
    else if(n<uds+9){t.shortFrames++;row.kind='short';action='wait';}
    else if(n>uds+9){t.extraBytes++;row.kind='extra';action='format';}
    else if(b[9]===127&&uds===3&&b[11]===120){t.pending++;row.kind='pending';action='pending';}
    else {t.complete++;row.kind=b[9]===127?'negative':'positive';}
    sample(t,row);
    return action;
}
module.exports={start,observe,limit};
