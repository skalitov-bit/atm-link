'use strict';
const fs=require('fs');
const {Model, snapshot}=require('../apps/atm_link/model');
const V=require('../apps/atm_link/view');
const {Recorder,play}=require('../kit/runtime/record');
const {Canvas}=require('../kit/runtime/canvas');
const now=new Date(2026,11,17,14,32,15).getTime();
function scenario(home){
 const m=new Model();
 const raw={
    Telephone1:{registerState:{registerStateStructure:{circuitSwitchedNetworkRegisterState:home?1:4,packetSwitchedNetworkRegisterState:home?1:3}},
    currentNetworkOperator:{currentNetworkOperatorStructure:{accessTechnology:'E_UTRAN'}},
    signalQuality:{signalQualityStructure:{receivedSignalStrength:home?19:24,netName:home?'Network A':'Network B',netCode:home?'26201':'25001'}},lockState:0},
    DataCommunication1:{dataConnectionState:home?2:0},
    Provisioning1:{isTestOTA:false,updateStartable:true,provisioningDataState:3,provisioningUpdateState:4,lastTimestamp:{year:2026,month:12,day:1}},
    RemoteServices1:{vehicleFinderSwitch:1,dealerMode:false,lscOtdFStatus:2,remote360ProvisioningState:1,lscProvisioningState:home?1:0,lscSwitch:1}
 };
 m.list.forEach(s=>s.fields.forEach(f=>{if(raw[s.key])m.put(s,f,raw[s.key][f],now);}));
 return m.view(now,0);
}
function png(name,m){
 const r=new Recorder(1600,520);
 V.draw(r,m);
 const cv=new Canvas(1600,520);
 play(r.words(),cv);
 fs.writeFileSync('test/'+name+'.png',cv.png());
 return cv;
}
const full=scenario(true),partial=scenario(false);
const view={v:partial,page:0,chosen:0,health:{Telephone2:'offline'},saved:snapshot(full,now-87000000)};
png('overview',view);view.page=1;png('compare',view);view.page=2;png('sources',view);
view.page=0;view.v=full;png('online',view);
view.v=new Model().view(now,0);png('empty',view);

const J=require('../apps/atm_link/journal');
const rows=[
 {code:'25001',rat:0,ps:3,cs:10,rssi:6,data:0},
 {code:'25002',rat:2,ps:2,cs:10,rssi:14,data:0},
 {code:'25002',rat:2,ps:3,cs:10,rssi:14,data:0},
 {code:'25002',rat:7,ps:2,cs:2,rssi:19,data:1},
 {code:'25002',rat:7,ps:4,cs:4,rssi:19,data:2},partial
].map((r,i)=>Object.assign({},r,{line:1,at:now-(5-i)*36000}));
Object.assign(view,{v:partial,page:3,rows:rows});
png('details',view);view.page=4;png('history',view);
const report=J.report(view.v,view.saved,rows,now);
function checkQR(name,value){
 const qr=require('../kit/runtime/qr').encode(Buffer.from(value),{ecl:'M'});
 view.page=5;view.transfer={qr,report,status:'ready',left:230,downloads:0};
 const cv=png(name,view);
 if(process.env.JSQR){
    const scan=require(process.env.JSQR);
    for(const scale of [1,0.70]){
        const w=Math.round(cv.w*scale),h=Math.round(cv.h*scale);
        const dst=new Uint8ClampedArray(w*h*4);
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            const start=(Math.floor(y/scale)*cv.w+Math.floor(x/scale))*4;
            dst.set(cv.d.subarray(start,start+4),(y*w+x)*4);
        }
        const res=scan(dst,w,h);
        require('assert').strictEqual(res&&res.data,value);
    }
    console.log('jsQR decoded 100% and 70%',name,value.length,'bytes');
 }
}
checkQR('qr','http://192.0.2.1:8472/r/00000000000000000000000000000000/');
view.transfer={report,status:'wifi',qr:null};
png('no-hotspot',view);

const demo=new Model();
const feed=(key,f,v)=>demo.put(demo.list.find(s=>s.key===key),f,v,now);
view.page=6;view.v=demo.view(now,0);png('esim-offline',view);
feed('SimProfileSelector1','profiles',[]);
view.v=demo.view(now,0);png('esim-empty',view);
feed('SimProfileSelector1','profiles',[0,1,1,1].map((profileStatus,i)=>({profileStatus,lockStatus:i===1})));
feed('Telephone1','nadInfo',{nadInfoStructure:{smcc:'262',smnc:'01',manufacturerIdentification:'Peiker',firmwareVersion:'018.003.020'}});
const proxy=demo.list.find(s=>s.name==='EsimProxy');
const example={status:0,lockStatus:{lockReason:0},dataEnabled:true,roamingEnabled:false,telephonyEnabled:true};
Object.keys(example).forEach(f=>demo.put(proxy,f,example[f],now));
view.v=demo.view(now,0);png('esim',view);
view.page=7;view.d26e={state:'idle'};png('atm-idle',view);
view.d26e={state:'rejected',nrc:0x31,at:now};png('atm-denied',view);
view.d26e={state:'ok',at:now,slots:[{slot:1,status:4,mcc:'262'},{slot:2,status:2,mcc:'310'},{slot:3,status:1}]};
png('atm',view);

view.page=8;view.localization={state:'idle'};png('loc-idle',view);
view.localization={state:'partial',at:now,info:{state:'ok',availability:255,matches:[]},download:{state:'ok',status:4},
    switch:{state:'rejected',nrc:0x24},dtc:{state:'ok',availability:255,matches:[]}};
png('loc-partial',view);
view.localization={state:'ok',at:now,info:{state:'ok',availability:255,matches:[]},download:{state:'ok',status:3,targetMcc:'250'},
    switch:{state:'ok',status:6},dtc:{state:'ok',availability:255,matches:[
        {code:'03178A',status:9},{code:'B7F30E',status:8}]},network:{state:'ok',records:[{record:1,cdReason:8,domain:'PS'}]}};
png('loc',view);
for(const kind of ['empty','eraMarker','other']){
    view.localization.download={state:'ok',status:4,nameKind:kind};
    view.localization.switch={state:'ok',status:4};
    view.localization.dtc.matches=[];
    png('lab-'+kind,view);
}

view.page=9;view.subscription={state:'idle'};png('sub-idle',view);
view.subscription={state:'ok',retries:5,timer:15,mccs:['204','222','234','250','262','310','311'],
 listMatch:true,context:{observedMcc:'250',source:3,cs:10,cacheMatch:false,download:4}};
png('sub',view);
view.subscription.mccs=['000'];view.subscription.listMatch=false;png('sub-no',view);
view.subscription={state:'invalidExpression'};png('sub-failed',view);

view.page=10;view.profilePage=0;view.v={...partial,cs:10};view.localization={state:'idle'};png('reg-idle',view);
view.localization={state:'ok',info:{state:'ok',matches:[{code:'B7F314'}]},network:{state:'ok',records:[
    {record:1,cdReason:12,ps:3,cs:0},{record:2,cdReason:8,ps:7,cs:0,domain:'PS'}]}};
view.profilePage=1;view.rows=[partial];png('reg',view);

view.page=11;view.profilePage=0;view.inbox={mguTrace:{state:'idle'}};png('sms',view);
view.inbox.mguTrace={state:'ok',code:4};png('sms-status',view);

view.v={line:1,code:'25002',home:'232003',ps:3,cs:10};
view.rows=['25001','25002','25002','25011','25020','25099'].map((code,i)=>({...view.v,code,ps:i===3?4:3,cs:i===3?4:i===4?3:10}));
view.localization={state:'ok',info:{state:'ok',matches:[{code:'610036',status:8}]},network:{state:'ok',records:[
    {record:1,cdReason:8,ps:4,cs:7,domain:'PS',info:'PS',mcc:250,mnc:1,tech:3,rssiRaw:16,eventTime:{value:'2026-12-18T10:22',encoding:'text'}},
    {record:2,cdReason:8,mcc:250,mnc:2},{record:3,cdReason:8,domain:'CS',mcc:250,mnc:20}]}};
view.page=12;png('networks',view);
view.page=10;png('reg-details',view);

view.page=0;view.collection={step:2,results:{network:'ok',d26e:'noInterface'}};
png('collect',view);
view.collection.step=5;view.collection.received=9;png('provisioning',view);view.collection.step=6;png('atm-collect',view);view.collection.step=7;png('ntrm-wait',view);
delete view.collection;
report.collection={mode:'automatic',state:'partial',ok:5,total:7};report.provisioning={received:5};report.atmProvisioning={comparison:{current:'different',ota:'different'}};
view.page=5;checkQR('auto-qr','http://192.0.2.1:8472/r/00000000000000000000000000000000/');

view.page=13;
view.localization={state:'idle'};png('b7-idle',view);
view.localization={state:'ok',info:{state:'ok',availability:255,matches:[]}};png('b7-empty',view);
view.localization.info.matches=[{code:'B7F314',status:109}];png('b7f314',view);
view.localization.info.matches[0].status=47;png('b7-current',view);

view.page=15;png('atm-ids-empty',view);
view.atmProvisioning={state:'ok',d0ce:{state:'ok',currentProvId:'20210120-0900-9999-9999-00007',ecu:'ATM02',smcc:'232',smnc:'003',dasIdMatch:{index:7}},
    d0d3:{state:'ok',idState:'empty',writeState:'idle'},mgu:{currentProvId:'20250212-1700-0000-0000-00003',otaID:'12345678-9abc-4def-8123-456789012345',ecu:'MGU',smcc:'232',smnc:'003'},comparison:{current:'different',ota:'different'}};
  view.atmProvisioning.d0d3.tasu={events:1,pending:0,shortFrames:0};
  view.atmProvisioning.d0ce.tasu={events:3,pending:1,shortFrames:1};
  png('atm-ids',view);
view.page=14;
for(const state of ['matched','different','unavailable','checking']){
    view.ntrm=require('../apps/atm_link/ntrm').summary(state);
    view.inbox={mguTrace:state==='matched'?{state:'ok',code:0}:{state:'idle'}};
    png(state==='matched'?'ntrm':'ntrm-'+state,view);
}

view.page=16;view.now=now;png('sim-empty',view);
view.frozenSim={line:1,state:'different',active:'single',
    codes:{nad:'250002',subscriber:'250002',activeProfile:'310170',d0ce:'250002',mgu:'310170'},
    checks:{subscriberVsNad:'same',subscriberVsMgu:'different',subscriptionNadVsProfile:'different',
        cardNadVsProfile:'unavailable',cardD0ceVsProfile:'different'}};
png('sim-check',view);

{
view.page=17;png('mgu-empty',view);
const diag=require('../apps/atm_link/prov-diagnostics').diagnose;
const rows={prov:{state:'received'},trigger_service:{state:'received'}};
for(let i=0;i<51;i++)rows['fixture'+i]={state:i<4?'received':'empty'};
view.lastProvision={known:53,finishedAt:now,diagnostics:diag({sections:rows,formats:{}},
    {prov:{xml:{ota_reception_mode:'joynr'}},trigger_service:{xml:{'@enabled':'true','@allowed':'true','@appStartType':'autostart','@userLoginRequired':'false'}}},'available')};
png('mgu-sections',view);
view.lastProvision.diagnostics.ProvisioningTelematicECU.state='noConfig';
view.lastProvision.diagnostics.prov.ota_reception_mode={state:'conflict',value:null};
png('mgu-conflict',view);
}

view.page=18;view.statusReads={state:'idle',rows:{}};png('status-lesen',view);
view.statusReads={state:'reading',privateData:true,key:'d0ce',rows:{d0d3:'ok'}};png('status-progress',view);

view.page=19;view.profilePage=0;view.v=new Model().view(now,0);view.atmProvisioning={};view.lastProvision=null;
png('connectivity-empty',view);
view.v={...full,code:'25002',home:'250002',update:1,acmDevice:0,acmStatus:3,backendCerts:true,ipSummary:{ipv4:1,ipv6:1,empty:2,invalid:0}};
view.atmProvisioning={e405:{state:'ok',apn:'inactive',ip:'empty'}};
view.lastProvision={routes:{net:14,net6:6}};
png('connectivity',view);

view.profilePage=1;png('necema-empty',view);
view.profilePage=2;png('ip-empty',view);
view.profilePage=3;png('routes-empty',view);
view.profilePage=4;png('timeline-empty',view);
view.profilePage=5;view.lastConnectivity={at:now,traffic:{before:{at:now-12000},after:{at:now},bmw:{state:'difference',receivedBytes:4278,sentBytes:1682}},backend:{snapshotRead:'ok',storedIssues:[{code:7,ecuTime:'2026-12-17T14:30'}]}};
png('traffic',view);
view.profilePage=6;png('modem-empty',view);
view.lastConnectivity.backendDiagnostics={modem:{phoneState:2,events:[{},{}],
    configuration:{sourcePolicy:{state:'missing'},ipPolicy:{state:'received',value:'ipv6preferred'},repeat:{net:14,net6:6}},
    sincePrevious:{state:'compared',from:now-7200000,net:{delta:-56},net6:{delta:-5},directSwitches:1,
        bmw:{state:'difference',receivedBytes:0,sentBytes:132}}}};
view.lastConnectivity.routes={net:14,net6:6};png('modem',view);

view.profilePage=1;
view.lastConnectivity.backendDiagnostics={necema:{validBackendCertificatesPresent:false,validType1BindingsPresent:true},
    certificateCheck:{state:'ok',countRaw:3,checks:{CERTIFICATES:0,BINDINGS:0,OTHER_BINDINGS:1,ONLINE_CERTIFICATES:3,ONLINE_BINDINGS:1}},
    ipSummary:{ipv4:0,ipv6:2,v6Scope:{linkLocal:1,uniqueLocal:0}},provisioning:{necema:{hub:'North America',rootRegion:'NA'},modem:{ipVersion:'ipv6preferred'}},
    http:{state:'subscribed',total:2,classes:[0,0,1,0,0,1],recent:[{http:503}]},updates:{lastFailure:{at:now}},dns:{state:'notRequested'}};
view.lastConnectivity.routes=view.lastProvision.routes;
png('necema',view);
const bd=view.lastConnectivity.backendDiagnostics;
const timed={state:'timeout',elapsedMs:10001},good={state:'resolved',answers:2,elapsedMs:158};
bd.dns={families:{ipv4:{successes:0,attempts:[timed,timed,timed]},ipv6:{successes:2,attempts:[timed,good,good]}}};
view.profilePage=2;png('ip-dns',view);
bd.routes={analysis:{net:{total:70,recognized:70,hosts:8,subnets:62,defaults:0,duplicates:1,unknown:0,wrongFamily:0},
    net6:{total:11,recognized:10,hosts:2,subnets:8,defaults:0,duplicates:0,unknown:1,wrongFamily:0}},
    comparison:{state:'compared',previous:{at:now-600000},net:{delta:56,contents:'different'},net6:{delta:5,contents:'different'},dummChanges:[1,2,3]}};
view.profilePage=3;png('routes',view);
bd.timeline={switches:1,lastSwitch:{at:now},events:[{kind:'failure',inferred:true,at:now-40000},{kind:'initial',source:'DAS',at:now-3500},
    {kind:'date',date:'14.03.2024',at:now-1000},{kind:'switch',fromSource:'DAS',source:'OTA',at:now-500},{kind:'availability',startable:0,at:now}]};
view.profilePage=4;png('timeline',view);
view.profilePage=7;view.timeline={};png('capture-empty',view);
const sampleRoute=(offset,source,fromSource,net,net6,http,elapsedMs,contents)=>({
    at:now-offset,source,fromSource,net,net6,state:net?'received':'superseded',
    elapsedMs,dumm:{http_response_timeout:http},comparison:contents?{net:{contents},net6:{contents}}:null});
view.timeline.routeCaptures={switches:4,capturedSwitches:3,records:[
    sampleRoute(96000,'OTA',null,14,6,10,42),sampleRoute(64000,'DAS','OTA',70,11,60,98,'different'),
    sampleRoute(61700,'OTA','DAS',14,6,10,60,'different'),sampleRoute(1250,'DAS','OTA',null,null,null,590),
    sampleRoute(660,'OTA','DAS',14,6,10,37,'same')]};
png('route-capture',view);
view.profilePage=8;view.lastConnectivity.ipSummary={ipv4:0,ipv6:2};
view.lastConnectivity.internet={control:{families:{ipv4:{lookup:'timeout',state:'noRoute',tcp:false,tls:false,addressMatch:'unknown'},
    ipv6:{lookup:'timeout',state:'verified',tcp:true,tls:true,addressMatch:'same'}}},verdict:'tlsOnly'};
bd.dns={families:{ipv4:{attempts:[{},{},{}],successes:0},ipv6:{attempts:[{},{},{}],successes:0}}};
png('internet',view);delete view.timeline;
view.profilePage=9;png('d035-empty',view);
view.lastConnectivity.lastConnection={at:now,state:'ok',status:1,radio:'LTE',signal:5,network:'250002',
    ip:'ipv6',publicMatch:'unknown',mguMatch:'same'};
view.lastConnectivity.publicApn={state:'ok',apn:'inactive',ip:'empty'};
png('d035',view);
view.profilePage=10;png('pdp-empty',view);
view.lastConnectivity.internet.resolverCounts={state:'read',ipv4:1,ipv6:0};
view.lastConnectivity.at=now;
view.lastConnectivity.pdp=require('../apps/atm_link/pdp').summarize(view.lastConnectivity,{}, {},{interfaces:689,at:now},{});
png('pdp-apn',view);
view.profilePage=11;png('service-empty',view);
view.lastConnectivity.serviceChannel={transfers:{total:2,timeouts:2},home:'250002',plmn:'25002',packetRegistration:1,atmSessionTraffic:'unverified',
    getAccessPointName:{inspection:'absent',catalog:{interfaces:689}},apn:{active:'unverified',publicE405:'inactive',lastIp:'ipv6'},
    traffic:{spanMs:60200,state:'txOnly',receivedBytes:0,sentBytes:1280,valid:12,samples:Array(13)},
    previousDeviceTotals:{state:'both'}};
png('service-channel',view);

view.page=5;view.profilePage=0;view.note='';
view.transfer={personal:true,confirmation:{bytes:28162,zip:true},report:{utc:new Date(now).toISOString(),
    collection:{scope:'maximum',ok:4,total:7},provisioning:{knownReceived:15},connectivity:{backendDiagnostics:bd}}};
png('confirm-share',view);
view.transfer.confirmation={error:'size'};png('confirm-error',view);
view.transfer.confirmation={zip:false,bytes:102400};png('confirm-json',view);
view.page=20;view.v=Object.assign({},full,{update:1,startable:1});
view.ota={target:'ATM2',seconds:14,result:{phase:'confirm',before:{smcc:'250',write:'idle',atm:'20210120-0900-9999-9999-00007',mgu:'20210120-0900-9999-9999-00007'}}};
png('ota',view);
view.ota.result={phase:'blocked',reason:'unavailable',before:{smcc:'250',write:'idle'}};
png('ota-unavailable',view);
view.ota.target='MGU';
view.ota.result={phase:'finished',reason:'observed',sentAt:now,terminal:4,rpc:'returned',atmChange:'same',mguChange:'changed',
    before:{smcc:'250',write:'idle'},after:{write:'idle'}};
view.v.update=4;
png('ota-result',view);
view.page=21;view.profilePage=0;
view.otaHistory={requests:[],omitted:0,catalog:{state:'reviewed',interfaces:689}};
png('ota-requests-empty',view);
view.otaHistory.requests=Array.from({length:6},(_,i)=>({
    number:i+1,at:Date.UTC(2026,11,17,14,10+i*5,10+i),target:i%2?'MGU':'ATM2',
    rpc:i===4?'unknown':'returned',interface:{confirmed:false,name:null},atmChange:i===4?'unknown':'same'}));
png('ota-requests',view);
