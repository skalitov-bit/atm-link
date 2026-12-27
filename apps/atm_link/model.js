'use strict';
// Values here are SOME/IP enum values from the HU's catalog, not UDS status bytes.
const schema = require('./schema');
const E = require('./esim');
const services = schema.services;
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const ok = x => x !== undefined && x !== null;
const pad = n => (n<10?'0':'')+n;
const ttl = 45000;
const scalar = v => {
    for(let i=0;i<5 && v && typeof v==='object';i++){
        if (Array.isArray(v) && v.length===1) v=v[0];
        else if(own(v,'value')) v=v.value;
        else if(own(v,'name')) v=v.name;
        else if(own(v,'data')) v=v.data;
        else break;
    }
    return v;
};
function get(obj,key,n) {
    if (!obj || typeof obj!=='object' || (n||0)>=6) return;
    if(own(obj,key)) return obj[key];
    const keys=Object.keys(obj).slice(0,20);
    for(let i=0; i<keys.length;i++){
        const val=get(obj[keys[i]],key,(n||0)+1);
        if(ok(val)) return val;
    }
}
function number(v) {
    v=scalar(v);
    if(typeof v==='string' && /^\d{1,5}$/.test(v)) v=Number(v);
    return Number.isInteger(v) && v>=0 ? v : null;
}
function decode(en,v) {
    const m=schema.enums[en], val=scalar(v);
    if(typeof val==='string' && own(m,val)) return m[val];
    const y=number(val);
    return Object.keys(m).some(k=>m[k]===y) ? y : null;
}
function safe(s){
    s=scalar(s);
    if(typeof s!=='string') return '';
    s=s.replace(/[^A-Za-z0-9\u0400-\u04ff .+_\-]/g,'').trim().replace(/\s+/g,' ');
    return s.replace(/\D/g,'').length>6?'':s.slice(0,23);
}
function formatDate(t) {
    const d=new Date(t);
    return pad(d.getDate())+'.'+pad(d.getMonth()+1)+' '+pad(d.getHours())+':'+pad(d.getMinutes());
}
function parse(field,raw) {
    const v=ok(get(raw,field)) ? get(raw,field) : raw;
    switch(field) {
    case 'registerState':
        return {cs:decode('RegisterStateEnum',get(v,'circuitSwitchedNetworkRegisterState')),
                ps:decode('RegisterStateEnum',get(v,'packetSwitchedNetworkRegisterState'))};
    case 'signalQuality': {
        const r=number(get(v,'receivedSignalStrength')), code=safe(get(v,'netCode'));
        return {rssi:ok(r)&&r<=31?r:null, code:/^\d{5,6}$/.test(code)&&+code?code:'', operator:safe(get(v,'netName'))};
    }
    case 'currentNetworkOperator':
        return {rat:decode('AccessTechnologyEnum',get(v,'accessTechnology')),alpha:safe(get(get(v,'networkOperator'),'datatypeRef'))};
    case 'lockState':return {sim:decode('LockStateEnum',v)};
    case 'ipAddress':return {ipSummary:require('./connectivity').addresses(v)};
    case 'phoneState':return {phoneState:decode('ACMPhoneDeviceState',v)};
    case 'dataConnectionStatus':return {acmStatus:decode('ACMConnectionStatus',get(v,'status')),
        acmDevice:decode('ACMDeviceType',get(v,'device')),acmTech:decode('ACMAccessTechnology',get(v,'technology'))};
    case 'validType1BindingsPresent':case 'validBackendCertificatesPresent':{
        const b=scalar(v);
        return {[field==='validBackendCertificatesPresent'?'backendCerts':'type1Bindings']:[true,1,'1','true'].includes(b)?true:[false,0,'0','false'].includes(b)?false:null};
    }
    case 'dataConnectionState':return {data:decode('DataConnectionStateEnum',v)};
    case 'provisioningDataState':return {profile:decode('ProvisioningDataState',v)};
    case 'provisioningUpdateState':return {update:decode('ProvisioningUpdateState',v)};
    case 'lastTimestamp': {
        const y=number(get(v,'year')),m=number(get(v,'month')),d=number(get(v,'day'));
        const date=new Date(Date.UTC(y,m-1,d));
        return {date:y>=2000 && y<=2100 && m>=1 && m<=12 && d>=1 && date.getUTCDate()===d ?
            pad(d)+'.'+pad(m)+'.'+y:''};
    }
    case 'isTestOTA':case 'updateStartable':case 'dealerMode': {
        const val=scalar(v);
        const flag=val===true||val===1||val==='true'||val==='1'?1:
            val===false||val===0||val==='false'||val==='0'?0:null;
        return {[{isTestOTA:'testOTA',updateStartable:'startable',dealerMode:'dealer'}[field]]:flag};
    }
    case 'lscOtdFStatus': {
        const val=number(v);
        return {fStatus:ok(val)&&val<=65535?val:null};
    }
    case 'remote360ProvisioningState':return {r360:decode('Remote360ProvisioningStateEnum',v)};
    case 'vehicleFinderSwitch':return {finder:decode('VehicleFinderSwitchEnum',v)};
    case 'lscProvisioningState':return {lsc:decode('LscProvisioningState',v)};
    case 'lscSwitch':return {send:decode('LscSwitch',v)};
    default:return {};
    }
}
function sources(){
    const a=[];
    Object.keys(services).forEach(name => services[name].instances.forEach(instance=>{
        const s=services[name];
        a.push({key:name+instance,iface:s.iface,instance:instance,fields:s.fields,name:name});
    }));
    return a;
}
class Model {
    constructor(){this.list=sources();this.reset();}
    reset(){this.bins={};this.list.forEach(s=>this.bins[s.key]={});}
    put(s,field,value,t){
        if(!this.bins[s.key] || s.fields.indexOf(field)<0) return;
        this.bins[s.key][field]={v:E.extra(s,field)?E.parse(field,value):parse(field,value),t:t};
    }
    drop(s){this.bins[s.key]={};}
    view(now,chosen,health){
        const groups={}, counts={}, times={};
        this.list.forEach(s=>{
            const data=groups[s.key]={};counts[s.key]=0;times[s.key]=0;
            s.fields.forEach(f=>{
                if(E.extra(s,f))return;
                const r=this.bins[s.key][f];
                if(!r||now<r.t||now-r.t>ttl)return;
                Object.assign(data,r.v);
                if(f==='ipAddress'&&r.v.ipSummary)data.ipObservedAt=r.t;
                if(Object.keys(r.v).some(k=>ok(r.v[k])&&r.v[k]!=='')){
                    counts[s.key]++;
                    times[s.key]=Math.max(times[s.key],r.t);
                }
            });
        });
        const score=o=>(ok(o.ps)?6:0)+(ok(o.cs)?2:0)+(o.code?1:0)+(ok(o.rssi)?1:0)+(o.sim===0?2:0)+(ok(o.rat)?1:0);
        const line=chosen || (score(groups.Telephone2)>score(groups.Telephone1)?2:1);
        const out={line:line,counts:counts,at:0,fields:0};
        this.list.forEach(s=>{
            if(s.name==='Telephone' && +s.instance!==line)return;
            Object.assign(out,groups[s.key]);
            out.at=Math.max(out.at,times[s.key]);out.fields+=counts[s.key];
        });
        out.esim=E.collect(this.list,this.bins,health||{},now,ttl);
        const modem=out.esim.modems[line];
        const nad=modem&&modem.nadInfo;
        if(nad&&nad.smcc&&nad.smnc&&nad.smcc!=='000'){
            out.home=nad.smcc+nad.smnc;
            out.at=Math.max(out.at,modem.at);
        }
        out.operator=out.operator||out.alpha||'';
        return out;
    }
}
const names={
    sim:{0:'Готова',1:'Нужен PIN',2:'Нужен PUK',5:'Недоступна',6:'Ошибка SIM'},
    // In ATM2 018.003.020 NetworkRegistrationTelephoneService.mapRegState maps OUT_OF_SERVICE to 5.
    reg:{0:'Нет регистрации',1:'В сети',2:'Поиск сети',3:'Отказ сети',4:'Роуминг',5:'Вне сети',10:'Только SOS'},
    data:['Отключено','Подключение','Подключено','Отключение'],
    rat:['GSM','GSM Compact','3G','EDGE','HSDPA','HSUPA','HSPA','LTE','5G'],
    profile:['Неизвестно','Недоступен','DAS','OTA'],
    update:['Неизвестно','Ожидание','Обновляется','Сбой','Успешно'],
    lsc:['Не разрешено','Клиент','OTD'],
    dealer:['Выкл.','Вкл.'],finder:['Выкл.','Вкл.'],startable:['Нет','Да'],testOTA:['Нет','Да'],r360:['Нет','Да'],
    send:['Выкл.','Вкл.']
};
function label(o,k) {
    const v=o[k], table=names[(k==='cs'||k==='ps')?'reg':k];
    if(k==='rssi' && ok(v))return String(v)+' / 31';
    if(table)return ok(v)&&own(table,v)?table[v]:'—';
    return ok(v)&&v!==''?String(v):'—';
}
function verdict(x){
    if (!x.fields) return ['neutral','Нет свежих данных','Ожидание MGU. Если показания не появятся, проверьте экран источников.'];
    if (ok(x.sim)&&x.sim!==0) return ['bad','Проверьте состояние SIM','Сверьте состояние второй линии и ошибки доступа к SIM в ISTA.'];
    if (x.ps===3) return ['bad','Отказ в регистрации для передачи данных','Проверьте в ISTA условия ошибки 03178A и доступность передачи данных в роуминге.'];
    if (x.ps===10||x.ps===5) return ['warn','Ограниченная регистрация','Проверьте выбранную линию и условия регистрации в сети.'];
    if (x.ps===0||x.ps===2) return ['warn',x.ps===2?'Идёт поиск сети':'Нет регистрации данных','Сравните с другой линией. Повторите проверку в зоне уверенного приёма.'];
    if (x.data===1||x.data===3)return ['warn','Соединение меняется','Дождитесь следующего обновления состояния канала.'];
    if (x.data===0)return ['warn','Канал данных отключён','Канал может простаивать. Повторите проверку после запроса погоды в iDrive.'];
    if (x.profile===1) return ['warn','Профиль недоступен','Проверьте статус Provisioning и его последнее обновление.'];
    if (x.lsc===0)return ['warn','Нет допуска Last State Call','Переключатель отправки и допуск услуги проверяются отдельно.'];
    if (x.send===0)return ['warn','Отправка состояния выключена','Проверьте согласие на передачу данных и доступность услуг в My BMW.'];
    if (x.data===2 && (x.ps===1||x.ps===4))return ['good','Канал данных подключён','Доступность серверов BMW и доставка состояния автомобиля не проверялись.'];
    return ['neutral','Неполные данные','На экране источников видно, какие поля передал MGU. Попробуйте другую линию.'];
}
const cols=['sim','cs','ps','rat','rssi','operator','code','data','profile','update','date','lsc','send','startable','testOTA','fStatus','dealer','r360','finder'];
function snapshot(x,now){
    const o={v:1,line:x.line,at:now};
    cols.forEach(k=>{if(ok(x[k])&&x[k]!=='')o[k]=x[k];});
    return o;
}
module.exports={Model,services,sources,parse,names,ok,pad,formatDate,verdict,label,snapshot,cols};
