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
    Provisioning1:{provisioningDataState:3,provisioningUpdateState:4,lastTimestamp:{year:2026,month:12,day:1}},
    RemoteServices1:{lscProvisioningState:1,lscSwitch:1}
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
}
const full=scenario(true),partial=scenario(false);
const view={v:partial,page:0,chosen:0,health:{Telephone2:'offline'},saved:snapshot(full,now-87000000)};
png('overview',view);view.page=1;png('compare',view);view.page=2;png('sources',view);
view.page=0;view.v=full;png('online',view);
view.v=new Model().view(now,0);png('empty',view);
