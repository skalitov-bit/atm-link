'use strict';
// ATM02.prg, SWFL 00004A55 018.003.020. Neither DID returns a provisioning file.
const writeStates={0:'idle',1:'active',2:'success',3:'failed',255:'undefined'};
const dasVariants=['INT_4G_EMEA_ERAG','INT_4G_EMEA_EU-ECALL','INT_4G_EMEA','INT_4G_US','INT_4G_CN',
    'PROD_4G_EMEA_ERAG','PROD_4G_EMEA_EU-ECALL','PROD_4G_EMEA','PROD_4G_US','PROD_4G_CN',
    'INT_4G_EMEA_EU-ECALL_DORMANT','PROD_4G_EMEA_EU-ECALL_DORMANT'];
function reference(id){
    const m=/^20210120-0900-9999-9999-000(0\d|1[01])$/.exec(id);
    if(m)return {firmware:'018.003.020',index:Number(m[1]),resource:'DAS_'+m[1]+'_'+dasVariants[Number(m[1])]+'.xml'};
}
// Only explicit provisioning ID shapes. Never copy unknown identifiers into a report.
function identifier(input){
    if(typeof input!=='string')return;
    const s=input.replace(/[ \0]+$/g,'').trim();
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-(?:[a-f0-9]{5}|[a-f0-9]{12})$/i.test(s))return;
    if(/^([0f])\1+$/i.test(s.replace(/-/g,'')))return;
    return s;
}
function compare(atm,peer){
    if(!atm||!peer)return 'unavailable';
    const a=atm.toLowerCase(),b=peer.toLowerCase();
    if(a===b)return 'sameField';
    if(a.length===29&&b.length>a.length&&b.slice(0,29)===a)return 'prefixOnly';
    return 'different';
}
function decode(key,b){
    let card;
    const bad={state:'format',payloadLength:b.length};
    if(key==='d0d3'){
        if(b.length!==47||writeStates[b[46]]===undefined)return bad;
    }else if(key==='d0ce'){
        // VIN[17], ID[29], SMCC[3], SMNC[3], ECU C-string and variable tail.
        // Confirm the field boundaries without decoding subscriber IDs or device serials.
        if(b.length<66||b.length>241||b.toString('latin1',52,58)!=='ATM02\0'||
            !/^\d{6}$/.test(b.toString('latin1',46,52)))return bad;
        let pos=58;
        for(let i=0;i<7;i++){
            const end=b.indexOf(0,pos);
            if(end<0)return bad;
            // HW, SW, application, EID, ICCID, IMEI, serial. Never use EID as card ID.
            if(i===4)card=b.toString('latin1',pos,end);
            pos=end+1;
        }
        // Java may encode U+00FF in two bytes before replacing the last byte.
        if(!(pos+1===b.length||pos+2===b.length&&b[pos]===0xc3))return bad;
    }else return bad;
    for(let i=0;i<17;i++)if(b[i]<32||b[i]>126)return bad;
    const field=b.slice(17,46);
    const empty=field.every(x=>x===32||x===0||x===255);
    const id=empty?undefined:identifier(field.toString('latin1'));
    const out={state:'ok',idState:empty?'empty':id?'received':'unsupportedFormat'};
    if(id)out.currentProvId=id;
    if(key==='d0d3'){
        out.status=b[46];out.writeState=writeStates[out.status];
    }else{
        out.ecu='ATM02';out.smcc=b.toString('ascii',46,49);out.smnc=b.toString('ascii',49,52);
        require('./sim-evidence').capture(out,null,card);
        const ref=reference(id);
        if(ref)out.dasIdMatch=ref;
    }
    return out;
}
function summary(pair,meta){
    const left=pair.d0ce||{},status=pair.d0d3||{};
    const mgu={source:'MGU'};
    for(const k of ['ecu','currentProvId','otaID','smcc','smnc','otaIDState','provisioningAttributesState','attributesAt']){
        if(meta[k]!==undefined)mgu[k]=meta[k];
    }
    return {source:'ATM2',address:'0x61',originalXmlRead:false,fieldWidth:29,d0ce:left,d0d3:status,mgu,
        documents:{ota:'notRead',das:'notRead',reason:'noDocumentReaderInReviewedInterface'},
        comparison:{current:compare(left.currentProvId,mgu.currentProvId),
            ota:compare(left.currentProvId,mgu.otaID),tester:compare(left.currentProvId,status.currentProvId)}};
}
class Pair{
    constructor(signals,change){this.signals=signals;this.change=change;this.last=null;this.reset();}
    reset(){this.cancel();this.result={state:'idle'};}
    cancel(){
        if(!this.job)return;
        const j=this.job;this.job=null;
        clearTimeout(j.timer);if(j.reader)j.reader.cancel();
        this.result={state:'cancelled'};this.change();
    }
    skip(reason,metadata){
        const r={state:'skipped',reason};
        this.result=Object.assign({state:reason,at:Date.now()},summary({d0ce:r,d0d3:r},metadata||{}));
        this.change();
    }
    start(metadata,watch,readIdentity,personal){
        const now=Date.now();
        if(this.job||(this.last!==null&&now>=this.last&&now-this.last<10000))return false;
        this.last=now;
        const job=this.job={},pair=this.result={state:'reading',at:now,step:'d0d3'};
        const active=()=>this.job===job;
        const finish=meta=>{
            if(!active())return;
            clearTimeout(job.timer);this.job=null;
            const data=summary(pair,meta||{});
            if(readIdentity){
                data.d25f=pair.d25f||{state:'skipped'};
                data.e405=pair.e405||{state:'skipped'};
                data.d035=pair.d035||{state:'skipped',reason:pair.e405?pair.e405.state:data.d25f.state};
            }
            const ok=(!readIdentity||data.d25f.state==='ok')&&data.d0ce.state==='ok'&&data.d0d3.state==='ok'&&data.comparison.current!=='unavailable';
            this.result=Object.assign({at:now,finishedAt:Date.now(),state:ok?'ok':
                data.d0ce.state==='ok'||data.d0d3.state==='ok'?'partial':'failed'},data);
            this.change();
        };
        async function complete(){
            if(!active())return;
            if(metadata||!watch||!watch.readProvisioningMeta)return finish(metadata);
            const meta={};
            pair.step='mgu';
            job.timer=setTimeout(()=>finish(meta),5000);
            for(const key of ['provisioningAttributes','otaID']){
                try{
                    const value=await watch.readProvisioningMeta(key,active);
                    if(!active())return;
                    require('./provisioning').collectMeta(meta,key,value);
                }catch(e){if(!active())return;meta[key+'State']='unavailable';}
            }
            finish(meta);
        }
        const read=key=>{
            if(!active())return;
            pair.step=key;
            const Reader=require('./d26e').Reader;
            const reader=job.reader=new Reader(this.signals,()=>{
                if(!active()||job.reader!==reader)return;
                if(reader.job){this.change();return;}
                job.reader=null;
                const r=pair[key]=reader.result;
                if(key==='d035'){complete();return;}
                if(key==='e405'){
                    if(r.state==='ok'||r.state==='format'||(r.state==='rejected'&&[0x11,0x31].includes(r.nrc)))
                        job.timer=setTimeout(()=>read('d035'),350);
                    else complete();
                    return;
                }
                if(key==='d25f'){
                    if(r.state==='ok'||r.state==='format'||r.state==='empty'||(r.state==='rejected'&&[17,49].includes(r.nrc)))
                        job.timer=setTimeout(()=>read('e405'),350);
                    else complete();
                    return;
                }
                if(key==='d0ce'){
                    if(!readIdentity||require('./status-lesen').blocked(r))complete();
                    else job.timer=setTimeout(()=>read('d25f'),350);
                    return;
                }
                // getProvParameter clears otaDataCorrect. Get the tester status first.
                if(r.writeState==='active'||(r.state!=='ok'&&!(r.state==='rejected'&&[0x11,0x31].includes(r.nrc)))){
                    pair.d0ce={state:'skipped',reason:r.writeState==='active'?'writeActive':r.state};
                    complete();return;
                }
                job.timer=setTimeout(()=>read('d0ce'),350);
            },key);
            reader.start(personal);
        };
        read('d0d3');return true;
    }
}
module.exports={Pair,decode,identifier,compare,summary,reference};
