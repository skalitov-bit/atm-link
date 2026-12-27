'use strict';
const assert=require('assert');
const fs=require('fs');
const path=require('path');
const m=require('../apps/atm_link/model');
const ctrl=require('../apps/atm_link/controller');
const {headUnit}=require('../kit/tools/hu-stub');
const area=fs.mkdtempSync(path.resolve('test/test-session-'));
const spec=require('../apps/atm_link/app.json');
const manifest=require('../dist/atm_link/source/manifest.json');
const wait=t=>new Promise(r=>setTimeout(r,t));
const now=Date.now();
let n=0;
function eq(v,e){assert.deepStrictEqual(v,e);n++;}
function check(t){assert(t);n++;}
function unit() {
    const M=new m.Model(), s=M.list;
    eq(s.length,9);
    for(const a of s){
        const p=manifest.proxies[a.iface];
        check(p);
        for(const f of a.fields)eq(p.attributes[f],'rs');
        eq(p.methods||[],a.name==='ACM'?['getTransferCount']:a.name==='Provisioning'?['getValueJSON','setFilterForProvisioningData','getValue']:[]);
    }
    eq(Object.keys(spec.signals).length,14);
    eq(manifest.proxies['de.bmw.infotainment.telematic.certificatemanager.CertificateManager'],{instances:'1',attributes:{allCertificates:'r'}});
    eq(manifest.proxies['de.bmw.infotainment.systemfunctions.diagnostics.job.SysInfra.DiagSysInfraLogTrace'].methods,['StatusInternalTrace']);
    eq(m.parse('registerState',{registerStateStructure:{circuitSwitchedNetworkRegisterState:{value:0},packetSwitchedNetworkRegisterState:'REGISTRATION_DENIED'}}),{cs:0,ps:3});
    eq(m.parse('registerState',{value:[{packetSwitchedNetworkRegisterState:1}]}).ps,1);
    eq(m.parse('lockState',0).sim,0);
    eq(m.parse('lockState','READY').sim,0);
    eq(m.parse('dataConnectionState',{value:'CONNECTED'}).data,2);
    eq(m.parse('dataConnectionState',{name:'CONNECTING'}).data,1);
    eq(m.parse('lscSwitch','LSC_CA_OFF').send,0);
    eq(m.parse('lscSwitch',99).send,null);
    eq(m.parse('signalQuality',{netName:'89000000111111111111',netCode:'123456789',receivedSignalStrength:99}),{operator:'',code:'',rssi:null});
    eq(m.parse('currentNetworkOperator',{networkOperator:{longAlphaNumeric:{datatypeRef:'Operator 2'}},accessTechnology:7}),{rat:7,alpha:'Operator 2'});
    eq(m.parse('signalQuality',{netCode:'000000',receivedSignalStrength:0}).rssi,0);
    eq(m.parse('lastTimestamp',{day:29,month:2,year:2026}).date,'');
    eq(m.parse('lastTimestamp',{day:29,month:2,year:2024}).date,'29.02.2024');
    eq(m.verdict(M.view(now,0))[0],'neutral');
    M.put(s[1],'registerState',{packetSwitchedNetworkRegisterState:3,circuitSwitchedNetworkRegisterState:4},now);
    M.put(s[2],'dataConnectionState',0,now);
    eq(M.view(now,0).line,2);
    eq(M.view(now,1).ps,undefined);
    eq(m.verdict(M.view(now,0))[0],'bad');
    M.put(s[1],'registerState',{packetSwitchedNetworkRegisterState:4},now);
    eq(m.verdict(M.view(now,2))[0],'warn');
    M.put(s[2],'dataConnectionState',2,now);
    eq(m.verdict(M.view(now,0))[0],'good');
    const remote=s.find(v=>v.name==='RemoteServices');
    M.put(remote,'lscSwitch',0,now);
    eq(m.verdict(M.view(now,0))[0],'warn');
    M.drop(remote);eq(M.view(now,0).send,undefined);
    eq(M.view(now+45001,0).fields,0);
    eq(M.view(now-1,0).fields,0);
    eq(m.snapshot({line:1,imei:'hidden',cs:0,vin:'hidden'},now),{v:1,line:1,at:now,cs:0});
    for (const a of s)for(const k of a.fields) for (const val of [null,undefined,{},'',[],false,999]){
        m.parse(k,val);
    }
    const p=path.join(area,'bad.json');
    fs.writeFileSync(p,'{broken');eq(ctrl.readSaved(p),null);fs.unlinkSync(p);
}
async function live(){
    let frame=0;const alerts=[];
    const hu=headUnit(path.resolve('dist/atm_link'),{live:true,dataDir:area,log:{info(){},warn(e){alerts.push(String(e));},error(e){alerts.push(String(e));},debug(){}},
        image:(name,c)=>{eq(name,'VIEW');eq(c.w,1600);eq(c.h,520);frame++;return Promise.resolve();}});
    hu.start(); await wait(280);
    check(hu.ui.isVisible('MAIN'));
    const phone=m.services.Telephone.iface;
    eq(hu.subs[phone].length,2);
    const click=async key=>{hu.ui.comp(key).emit('action',{});await wait(80);};
    const savePath=path.join(area,'atm-link-v1.json');
    await click('SAVE');check(!fs.existsSync(savePath));
    const cb=hu.subs[phone][1].h;
    cb.registerState({registerStateStructure:{circuitSwitchedNetworkRegisterState:4,packetSwitchedNetworkRegisterState:3}});
    cb.signalQuality({signalQualityStructure:{netCode:'25001',netName:'Demo',receivedSignalStrength:23}});
    hu.feed(m.services.Provisioning.iface,'provisioningDataState','OTA');
    hu.feed(m.services.DataCommunication.iface,'dataConnectionState',0);
    hu.feed(m.services.RemoteServices.iface,'lscSwitch',1);
    await click('SAVE');const first=ctrl.readSaved(savePath);
    eq(first.line,2);eq(first.data,0);eq(first.operator,'Demo');eq(first.send,1);eq(first.profile,3);
    await click('PAGE');await click('PAGE');await click('PAGE');await click('PAGE');
    await click('PAGE');
    const history=path.join(area,'atm-link-history.json');
    await click('PAGE');await click('PAGE');
    const sel=m.services.SimProfileSelector.iface;
    eq(hu.subs[sel].length,1);
    hu.feed(sel,'profiles',Array.from({length:6},(_,i)=>({profileStatus:i%2,lockStatus:false})));
    hu.feed(m.services.EsimProxy.iface,'roamingEnabled',false);
    await click('LINE');await click('PAGE');await click('SAVE');
    eq(ctrl.readSaved(savePath),first);
    await click('PAGE');await click('SAVE');await click('SAVE');
    eq(ctrl.readSaved(savePath),first);
    await click('QR');check(fs.existsSync(history));
    await click('PAGE');await click('LINE');await click('LINE');
    cb.registerState({packetSwitchedNetworkRegisterState:1});
    await click('SAVE');eq(ctrl.readSaved(savePath).ps,3);
    await click('SAVE');eq(ctrl.readSaved(savePath).ps,1);
    await click('REMOVE');check(fs.existsSync(savePath));await click('REMOVE');check(!fs.existsSync(savePath));
    await hu.ui.close('MAIN');const prev=frame;await wait(600);eq(frame,prev);
    await hu.ui.open('MAIN');await wait(90);eq(hu.subs[phone].length,2);
    await click('SAVE');check(!fs.existsSync(savePath));
    await hu.ui.close('MAIN');
    const dns=require('dns'),lookup=dns.lookup;
    try{
        dns.lookup=(host,opts,cb)=>cb(null,[]);
        await hu.ui.open('MAIN');await click('REPORT');await click('PAGE');await hu.ui.close('MAIN');
    }finally{dns.lookup=lookup;}
    eq(alerts,[]);check(frame>=11);
    console.log('ID7 kit emulator OK, software frames:',frame,'checks:',n);
    check(JSON.parse(fs.readFileSync(history,'utf8')).some(r=>r.ps===3));
    const timelineFile=path.join(area,'atm-link-provisioning-history.json');
    check(JSON.parse(fs.readFileSync(timelineFile,'utf8')).events.some(row=>row.profile===3));
    fs.unlinkSync(timelineFile);fs.unlinkSync(history);fs.rmdirSync(area);
}
unit();live().then(()=>process.exit(0)).catch(e=>{console.error(e.stack);process.exit(1);});
