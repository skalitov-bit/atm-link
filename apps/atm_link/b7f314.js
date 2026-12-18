'use strict';
// Reference firmware 018.003.020. NetworkRegistrationRegistrationObject
// passes the same DTC and status to NetworkRegistrationManager for all three
// branches. No join key to 03178A, PLMN, SIM or Telephone instance is present.
const causes=[
    {domain:'PS',code:7,meaning:'Услуги GPRS запрещены'},
    {domain:'PS',code:8,meaning:'Запрещены услуги GPRS и другие услуги'},
    {domain:'CS',code:2,meaning:'Абонент не найден в HLR'}
];
const bits=['testFailed','testFailedThisOperationCycle','pendingDTC','confirmedDTC',
    'testNotCompletedSinceLastClear','testFailedSinceLastClear','testNotCompletedThisOperationCycle','warningIndicatorRequested'];
function byte(v){return Number.isInteger(v)&&v>=0&&v<=255;}
function hex(v){return '0x'+('0'+v.toString(16).toUpperCase()).slice(-2);}
function status(row,mask){
    const flags={};
    if(byte(row.status)&&byte(mask))bits.forEach((name,i)=>{
        if(mask&(1<<i))flags[name]=!!(row.status&(1<<i));
    });
    // testFailed alone reports the most recent result, possibly from an older cycle.
    const failed=flags.testFailedThisOperationCycle,unfinished=flags.testNotCompletedThisOperationCycle;
    let cycle='unknown';
    if(failed===true)cycle=unfinished===true?'inconsistent':'failed';
    else if(unfinished===true)cycle='notCompleted';
    else if(unfinished===false&&failed===false)cycle='noFailure';
    return {flags,cycle};
}
function analyze(loc){
    const l=loc||{},h=l.info||{};
    const r={source:'ATM2.info',filter:'0x0C',state:'idle',cycle:'unknown',
        modemCause:'notExposed',networkLink:'unknown',snapshotLink:'unknown'};
    if(l.state==='reading'||l.state==='cancelled'){r.state=l.state;return r;}
    if(!h.state){
        if(l.state&&l.state!=='idle')r.state=l.state==='occupied'?'occupied':'notRead';
        return r;
    }
    if(Number.isSafeInteger(h.at))r.readAt=h.at;
    if(h.state!=='ok'){
        r.state=h.state;
        if(byte(h.nrc))r.diagnosticNrc=hex(h.nrc);
        return r;
    }
    if(!Array.isArray(h.matches)){r.state='format';return r;}
    if(byte(h.availability)){
        r.availability=hex(h.availability);
        if(!(h.availability&12)){r.state='unsupportedMask';return r;}
    }
    const row=h.matches.find(x=>x.code==='B7F314');
    if(!row){r.state='noMatch';return r;}
    if(byte(row.status)){
        if(byte(h.availability)&&!(row.status&h.availability&12)){r.state='format';return r;}
        r.status=hex(row.status);
    }
    r.state='stored';
    Object.assign(r,status(row,h.availability));
    r.referenceFirmware='018.003.020';
    r.possibleTriggers=causes.map(x=>Object.assign({},x));
    return r;
}
module.exports={analyze,status};
