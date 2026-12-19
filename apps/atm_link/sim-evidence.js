'use strict';
// Reference: NetworkRegistrationSimObject.MNC3Place, SWFL 00004A55 018.003.020.
// This mirrors the reviewed code, not a worldwide MCC/MNC allocation table.
const three=[722,365,344,342,348,302,346,732,366,750,352,310,708,405,338,334,354,330,356,358,360,376,311,313,316];
const unavailable='unavailable';
let records=new WeakMap(),secret;
function reset(){records=new WeakMap();secret=undefined;}
function token(type,s){
    if(!s)return;
    try{
        const crypto=require('crypto');
        if(!secret)secret=crypto.randomBytes(32);
        return crypto.createHmac('sha256',secret).update(type+s).digest('hex');
    }catch(e){return undefined;}
}
function clean(s){return typeof s==='string'?s.replace(/[\0 ]+$/g,'').trim():'';}
function subscriber(s){
    s=clean(s);
    return /^[1-9]\d{13,14}$/.test(s)&&!/^(\d)\1+$/.test(s)&&!s.startsWith('999')?s:'';
}
function card(s){
    s=clean(s);
    if(/^89\d{17}f$/i.test(s))s=s.slice(0,-1);
    return /^89\d{17,18}$/.test(s)&&!/^89[0]+$/.test(s)?s:'';
}
function home(s){
    const mcc=s.slice(0,3);
    return mcc+(three.includes(Number(mcc))?s.slice(3,6):'0'+s.slice(3,5));
}
function network(o){
    if(!o||!/^[1-9]\d{2}$/.test(o.smcc)||o.smcc==='999'||!/^\d{2,3}$/.test(o.smnc))return;
    if(three.includes(Number(o.smcc))&&o.smnc.length!==3)return;
    return o.smcc+('0'+o.smnc).slice(-3);
}
// Never attach subscriber identifiers, tokens or their suffixes to serializable objects.
function capture(owner,rawSubscriber,rawCard){
    const sub=subscriber(rawSubscriber),id=card(rawCard);
    records.set(owner,{home:sub?home(sub):undefined,sub:token('s',sub),id:token('c',id),
        state:sub?'usable':typeof rawSubscriber==='string'&&/^0+$/.test(clean(rawSubscriber))?'placeholder':
            rawSubscriber==null||typeof rawSubscriber==='string'&&!clean(rawSubscriber)?'missing':'unsupported'});
}
function nad(owner,sub,device){
    // returnImeiAndIccid() can supply a composite value. Ignore all other layouts.
    const m=/^\d{15}\+(89\d{17,18}[fF]?)$/.exec(clean(device));
    capture(owner,sub,m&&m[1]);
}
function compare(a,b){return !a||!b?unavailable:a===b?'same':'different';}
function fresh(t,now){return Number.isSafeInteger(t)&&t>0&&now>=t&&now-t<=45000;}
function analyze(v,d26,pair,now){
    const modem=(((v.esim||{}).modems||{})[v.line])||{};
    const info=modem.state==='ok'&&fresh(modem.at,now)?modem.nadInfo:null;
    const r=records.get(info)||{};
    const d=pair&&pair.d0ce;
    const atm=d&&d.state==='ok'&&fresh(d.at,now)?d:null;
    const mgu=pair&&pair.mgu&&fresh(pair.mgu.attributesAt,now)?pair.mgu:null;
    const cache=d26&&fresh(d26.at,now)&&d26.state==='ok'?d26.slots:null;
    const active=(cache||[]).filter(s=>s.status===4);
    const slot=active.length===1?active[0]:null;
    const stored=records.get(slot)||{},ce=records.get(atm)||{};
    const codes={subscriber:r.home,nad:network(info),d0ce:network(atm),mgu:network(mgu),activeProfile:stored.home};
    const checks={
        subscriberVsNad:compare(r.home,codes.nad),subscriberVsD0ce:compare(r.home,codes.d0ce),
        subscriberVsMgu:compare(r.home,codes.mgu),subscriberVsProfile:compare(r.home,stored.home),
        nadVsD0ce:compare(codes.nad,codes.d0ce),nadVsMgu:compare(codes.nad,codes.mgu),
        subscriptionNadVsProfile:compare(r.sub,stored.sub),cardNadVsProfile:compare(r.id,stored.id),
        cardD0ceVsProfile:compare(ce.id,stored.id),cardNadVsD0ce:compare(r.id,ce.id)
    };
    const differences=Object.keys(checks).filter(k=>checks[k]==='different');
    const exact=['subscriptionNadVsProfile','cardNadVsProfile','cardD0ceVsProfile'];
    const state=differences.length?'different':exact.some(k=>checks[k]==='same')?'identifierMatch':
        r.home?'prefixOnly':'insufficient';
    const observedAt={nad:info?modem.at:undefined,d26e:cache?d26.at:undefined,
        d0ce:atm?d.at:undefined,mgu:mgu?mgu.attributesAt:undefined};
    for(const obj of [observedAt,codes])for(const k of Object.keys(obj))if(obj[k]===undefined)delete obj[k];
    const available={subscriberNad:!!r.sub,subscriberProfile:!!stored.sub,
        cardNad:!!r.id,cardProfile:!!stored.id,cardD0ce:!!ce.id};
    return {line:v.line,state,subscriberField:r.state||unavailable,available,codes,checks,differences,
        active:cache?(active.length===1?'single':active.length?'multiple':'none'):unavailable,
        activeSlot:slot?slot.slot:null,simReady:Number.isInteger(v.sim)?v.sim===0:null,observedAt,
        sharedSource:'NAD/D0CE: NetworkRegistrationDataset',physicalSim:'unverified',
        referenceFirmware:'018.003.020',windowMs:45000};
}
module.exports={reset,capture,nad,analyze};
