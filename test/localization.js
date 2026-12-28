'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert'),Module=require('module');
const {Batch,positive}=require('../apps/atm_link/localization'),{receive}=require('../apps/atm_link/d26e');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const b=hex=>Buffer.from(hex.replace(/ /g,''),'hex');
const privateId='89123456789012345678';
const rr=(key,name,status)=>Buffer.concat([b(key==='download'?'7103a0ef':'7103a0ee'),Buffer.from(name),Buffer.from([0,status])]);
function frame(value,source=97){
    const header=b('f0f271000000610000');header[6]=source;
    header.writeUInt16BE(value.length,7);
    return {udsResponse:Buffer.concat([header,value]),errorCode:0};
}
const read=(key,hex)=>receive(frame(typeof hex==='string'?b(hex):hex),key);
const ok=rr('download','250',3);
assert.deepStrictEqual(read('download',ok),{state:'ok',status:3,targetMcc:'250',nameKind:'mcc'});
assert.deepStrictEqual(read('switch',rr('switch',privateId,2)),{state:'ok',status:2});
assert.deepStrictEqual(read('download',rr('download',privateId,2)),{state:'ok',status:2,nameKind:'other'});
for(const [name,kind] of [['','empty'],['RUSSIA','eraMarker'],['RUSSIA1','other'],['000','other'],['x250','other'],['25002','other']]){
    assert.deepStrictEqual(read('download',rr('download',name,4)),{state:'ok',status:4,nameKind:kind});
}
const sample=new Batch(null,()=>{});
for(let at=1;at<=14;at++)sample.observe({at,...read('download',rr('download',privateId,4)),privateId});
sample.reset();
sample.observe({at:15,state:'timeout'});
assert.strictEqual(sample.observations.length,12);
assert.deepStrictEqual(sample.observations[0],{at:3,status:4,nameKind:'other'});
assert(!JSON.stringify(sample.observations).includes(privateId));
assert.strictEqual(read('switch',rr('switch','',6)).status,6);
assert.strictEqual(read('download',rr('download','',6)).state,'format');
assert.strictEqual(read('download',rr('download','',255)).state,'invalid');
assert.strictEqual(receive(frame(ok,98),'download'),null);
assert.strictEqual(read('switch',ok),null);
assert.strictEqual(read('download','7101a0ef0002'),null);
assert.strictEqual(read('download','7103a0ef00310003').state,'format');
assert.strictEqual(read('download','7103a0ef0103').state,'format');
assert.strictEqual(read('download','7f3178'),null);
assert.strictEqual(read('download','7f1931'),null);
assert.deepStrictEqual(read('switch','7f3124'),{state:'rejected',nrc:36});
assert.strictEqual(read('dtc','5902ff03178a').state,'format');
assert.strictEqual(read('dtc','5902ff03178a01').state,'format');
assert.strictEqual(read('dtc','590200').state,'unsupportedMask');
assert.strictEqual(read('info','591702ffb7f31408'),null);
assert.deepStrictEqual(read('dtc','5902ffb7f31408abcdef0c').matches,[]);
assert.deepStrictEqual(read('info','591701ffb7f3140803178a08').matches,[{code:'B7F314',status:8}]);
const network=Buffer.concat([b('590403178a090106170000000117f00817f54217f6'),Buffer.from('Paket Switch'.padEnd(20,'\0')),
    b('17f7'),Buffer.from(privateId),b('17f1'),Buffer.from('0000000000'),b('020117f00c')]);
assert.deepStrictEqual(read('network',network).records,[{record:1,cdReason:8,ps:2,cs:4,info:'PS',domain:'PS'},{record:2,cdReason:12}]);
assert.strictEqual(read('sua',network),null);
assert.strictEqual(read('network','590403178a090101000017f008').state,'format');
assert.strictEqual(read('network',network.slice(0,-1)).state,'format');
assert.strictEqual(read('network','590403178a0901011700000000').state,'noRecords');
const responses={
    '3103a0ef':ok,'3103a0ee':rr('switch',privateId,2),
    '19020c':b('5902ff03178a09b7f35208b7f35304abcdef0c'),
    '19170c01':b('591701ffb7f31408'),
    '190403178aff':network,'1904b7f352ff':b('5904b7f352080101e38217'),
    '1904b7f353ff':b('5904b7f353080101e3831148')
};
function transport(handler){
    const sent=[];let closed=0;
    const src=path.resolve('dist/atm_link/source/javascript/kit/signals.js');
    const imports={path,fs:{readFileSync(){return '{}';}},someip:{buildProxy:async()=>{
        let rx;
        return {init(){},isAvailable:()=>true,subscribe(o){rx=o.onReceive;},
            subscribeToAvailability(fn){fn(true);},shutdown(){closed++;},
            callMethod(method,args){
                assert.strictEqual(method,'sendTasuRequest');
                assert.strictEqual(args.sourceAddress,242);assert.strictEqual(args.targetAddress,97);
                assert.strictEqual(args.subroutineID,0);assert.strictEqual(args.udsDataLength,args.udsData.length);
                const q=args.serviceID.toString(16)+args.udsData.toString('hex');
                sent.push(q);assert(responses[q]||['22d26e','22d0d3','22d0ce','22d25f','22e405','22d035'].includes(q));
                return handler(q,rx);
            }};
    }}};
    const mod={exports:{}};
    vm.runInNewContext(Module.wrap(fs.readFileSync(src,'utf8')),{Buffer,setImmediate})(mod.exports,k=>imports[k],mod,src,path.dirname(src));
    const batch=new Batch(mod.exports,()=>{});
    return {batch,sent,closed:()=>closed,adapter:mod.exports};
}
async function run(t){
    assert(t.batch.start());assert(!t.batch.start());
    for(let i=0;t.batch.running&&i<300;i++)await sleep(20);
    assert(!t.batch.running);assert(!t.batch.start());
    return t.batch.result;
}
async function controllerTest(auto,withDns){
    const tls=require('tls'),originalConnect=tls.connect,targets=[];
    tls.connect=options=>{
        targets.push(options.host);
        const socket=new (require('events').EventEmitter)();
        socket.authorized=true;socket.destroy=()=>{};
        setImmediate(()=>{socket.emit('connect');socket.emit('secureConnect');});
        return socket;
    };
    const dns=require('dns'),lookup=dns.lookup,requests=[];
    const base=path.resolve('dist/atm_link/source/javascript');
    const {Canvas}=require('../kit/runtime/canvas');
    const {Share}=require(path.join(base,'share'));
    const original=Share.prototype.open,buttons={};
    const temp=fs.mkdtempSync(path.join(require('os').tmpdir(),'atm-link-flow-'));
    let show,exported,openedPayload,opens=0;
    const testID='20210120-0900-9999-9999-00007';
    const prefix=Buffer.from('TESTCAR1234567890'+testID);
    const t=transport((q,rx)=>{
        if(auto==='occupied')return {TasuErrorEnum:'EXCLUSIVE_MODE_ACTIVE'};
        if(q==='22d26e')rx(frame(Buffer.concat([b('62d26e310004'),Buffer.from(privateId+'\x00310170987654321\x00')])));
        else if(q==='22d035')rx(frame(Buffer.concat([b('62d03501'),Buffer.from('192.0.2.98\x002500025\x06')])));
        else if(q==='22e405')rx(frame(Buffer.concat([b('62e405'),Buffer.from('test.apn\x00192.0.2.1\x00')])));
        else if(q==='22d25f')rx(frame(Buffer.concat([b('62d25f'),Buffer.from(privateId)])));
        else if(q==='22d0d3')rx(frame(Buffer.concat([b('62d0d3'),prefix,b('02')])));
        else if(q==='22d0ce')rx(frame(Buffer.concat([b('62d0ce'),prefix,Buffer.from('232003ATM02\0A\0B\0C\0'+privateId+'\0'+privateId+'\0\0\0'),b('ff')])));
        else rx(frame(responses[q]));
    });
    const ctx={signals:Object.assign({},t.adapter,{provisioningChannel:async emit=>({
        formats:{},close(){},meta:async k=>k==='otaID'?testID:{ecu:'MGU',currentProvId:testID,vin:privateId},filter:async names=>{
            if(auto==='ok')for(const name of names)emit('json',name,name==='routing_table'?'{"net":["192.0.2.0/24"],"net6":["::/0"]}':'{"enabled":true}');
        },query:async()=>({errorInfo:1})
    }),watch:async (iface,instance,cb,log,opts)=>{
        if(auto==='ok'&&iface.endsWith('.Provisioning')&&cb.provisioningDataState){
            opts.routeReader(async dispatch=>dispatch()?{errorInfo:0,value:['{"net":["192.0.2.0/24"],"net6":["::/0"]}','{}']}:null);
            cb.provisioningDataState(2);cb.provisioningDataState(3);
        }
        if(auto==='ok'&&iface.endsWith('.DiagcertificateManagement'))return {available:true,readCertificateStatus:async handleOut=>({handleOut,AppErrorType:'DF_OK',STAT_CERTIFICATES:3})};
        if(auto==='ok'&&iface.endsWith('.DUMM')){opts.outcome(403,'HTTP_ERROR');return {listening:true};}
        if(auto&&iface.endsWith('.Telephone')&&Number(instance)===1){
            cb.nadInfo({nadInfoStructure:{smcc:'232',smnc:'003',imsi:'232031234567890'}});
            cb.registerState({circuitSwitchedNetworkRegisterState:10,packetSwitchedNetworkRegisterState:3});
            cb.signalQuality({netCode:'25002',receivedSignalStrength:17});
        }
        if(auto==='ok'&&iface.endsWith('.DataCommunication'))cb.ipAddress([{iPAddressStructure:{iPAddress:'192.0.2.76',iPProtocolVersion:0}}]);
        if(auto==='ok'&&iface.endsWith('.ACM')){
            let received=0;
            return {transferCounts:async()=>({transferCounts:[{deviceType:'BMW',appName:privateId,downloadedBytes:++received,uploadedBytes:8}]})};
        }
        if(auto==='ok'&&iface.endsWith('.DiagSysInfraLogTrace'))return {
            available:true,traceStatus:async handleOut=>({handleOut,AppErrorType:'DF_OK',STAT_INTERNAL_TRACE:4})};
        return iface.endsWith('.Provisioning')?{
            available:true,readProvisioningMeta:async key=>key==='otaID'?testID:{ecu:'MGU',currentProvId:testID},readSubscription:async(i,scalar)=>({errorInfo:0,value:scalar?'250,262':['250,262','5','15','0','']})
        }:{};}}),log:{warn(msg){throw Error(msg);}},
        dataDir:temp,canvas:(w,h)=>new Canvas(w,h),ui:{onClick(k,fn){buttons[k]=fn;},
        onVisible(fn){show=on=>fn('MAIN',on);},isVisible:()=>false,image:()=>{}}};
    Share.prototype.open=function(report,docs,prepared){
        opens++;exported=report;openedPayload=prepared;this.status='wifi';
    };
    try{
        const ctrl=require(path.join(base,'controller')).start(ctx);
        show(true);
        if(auto==='statusPrivate'||auto==='statusSafe'){
            await sleep(20);buttons.PAGE();assert.strictEqual(ctrl.state().page,18);
            assert.strictEqual(t.sent.length,0);
            if(auto==='statusPrivate'){
                buttons.LINE();assert(!exported);assert.strictEqual(t.sent.length,0);buttons.LINE();
            }else buttons.SAVE();
            for(let i=0;!exported&&i<120;i++)await sleep(25);
            assert.strictEqual(opens,1);assert.strictEqual(ctrl.state().page,5);
            assert.deepStrictEqual(t.sent,['22d0d3','22d0ce','22d26e','22d25f','22d035']);
            const full=auto==='statusPrivate',data=exported.statusLesen;
            assert.strictEqual(data.privateData,full);
            assert.strictEqual(data.jobs.D0CE.STAT.STAT_VIN_TEXT,full?'TESTCAR1234567890':'[redacted]');
            assert.strictEqual(data.jobs.D0CE.STAT.STAT_CURRENT_PROV_ID_TEXT,testID);
            assert.strictEqual(data.jobs.D0CE._REQUEST,'22 D0 CE');
            assert.strictEqual(data.jobs.D25F.STAT.STAT_EUICC_ID_TEXT,full?privateId:'[redacted]');
            assert.strictEqual(data.jobs.D26E._RESPONSE!==null,full);
            assert.strictEqual(data.jobs.D0CE._RESPONSE!==null,full);
            assert.deepStrictEqual(data.network310170.seenIn,['activeProfile']);
            assert(!JSON.stringify(ctrl.state()).includes(privateId));
            buttons.QR();assert.strictEqual(ctrl.state().page,18);
            return;
        }
        if(auto){
            await sleep(20);
            dns.lookup=(host,o,cb)=>{
                    if(host==='cloudflare-dns.com')return cb({code:'ENOTFOUND'});
                    requests.push([host,o.family]);
                    if(o.family===6)cb(null,[{family:6,address:'2001:db8::1'}]);
                    else cb({code:'ENOTFOUND'});
                };
            if(withDns==='internet'){
                buttons.PAGE();buttons.PAGE();assert.strictEqual(ctrl.state().page,19);
                buttons.REPORT();assert(!ctrl.state().collection&&!requests.length&&!targets.length);
                buttons.REPORT();assert(ctrl.state().collection.withInternet);
            }else if(withDns==='minute'){
                buttons.PAGE();buttons.PAGE();buttons.LINE();buttons.LINE();buttons.LINE();
                buttons.SAVE();assert(ctrl.state().collection.minute&&!ctrl.state().collection.withDns);
            }else if(withDns){
                buttons.PAGE();buttons.PAGE();buttons.LINE();buttons.LINE();buttons.LINE();buttons.LINE();buttons.LINE();
                assert.strictEqual(ctrl.state().profilePage,2);
                buttons.SAVE();assert(!ctrl.state().collection);assert.strictEqual(requests.length,0);
                buttons.SAVE();assert(ctrl.state().collection.withDns);
            }else if(auto==='occupied'){
                buttons.PAGE();buttons.PAGE();buttons.SAVE();
                assert(!ctrl.state().collection.withDns);
            }else{
                buttons.REPORT();
                assert(ctrl.state().collection.withDns);
            }
            buttons.QR();buttons.REPORT();buttons.SAVE();
            assert(ctrl.state().collection);assert(!exported);
            if(auto==='cancel'){
                buttons.PAGE();assert(!ctrl.state().collection);
                buttons.REPORT();assert(ctrl.state().collection);
                assert(ctrl.state().collection.wait>0);
                show(false);await sleep(550);
                assert(!ctrl.state().collection);assert.strictEqual(opens,0);
                return;
            }
            for(let i=0;!ctrl.state().transfer.confirmation&&i<(withDns==='minute'?1450:260);i++)await sleep(50);
            const question=ctrl.state().transfer;
            if(withDns==='minute'){
                const sc=question.report.connectivity.serviceChannel;
                assert(question.confirmation.zip&&sc.traffic.spanMs>=60000);
                assert.strictEqual(sc.traffic.samples.length,13);
                assert.strictEqual(sc.traffic.state,'rxOnly');
                assert.strictEqual(sc.traffic.receivedBytes,12);
                assert(!requests.length&&!targets.length&&!sc.getAccessPointName.called);
                console.log('60s controller + QR: ',sc.traffic.spanMs,sc.traffic.samples.length,'samples');
                return;
            }
            assert.strictEqual(targets.length,withDns==='internet'?2:0);
            const testResult=question.report.connectivity.internet;
            assert.strictEqual(testResult.verdict,withDns==='internet'?'tlsAndLookup':'notRequested');
            assert.strictEqual(testResult.atmInternet,'unverified');
            assert(question.confirmation&&question.confirmation.zip&&question.confirmation.bytes>0);
            assert.strictEqual(question.qr,null);assert.strictEqual(opens,0);
            assert.strictEqual(question.report.collection.scope,auto==='occupied'?'standard':'maximum');
            assert.strictEqual(question.report.radioLines.length,2);
            assert(!JSON.stringify(question.report).includes(privateId));
            assert.strictEqual(question.personal,true);
            buttons.LINE();assert.strictEqual(ctrl.state().transfer.personal,false);
            buttons.LINE();assert.strictEqual(ctrl.state().transfer.personal,true);
            buttons.SAVE();buttons.REPORT();buttons.REMOVE();
            assert(ctrl.state().transfer.confirmation);assert.strictEqual(opens,0);
            const frames=t.sent.length;
            if(!withDns){
                buttons.PAGE();assert.strictEqual(ctrl.state().page,0);assert(ctrl.state().prepared);
                assert.strictEqual(opens,0);assert(!ctrl.state().transfer.qr);
                buttons.QR();assert(ctrl.state().transfer.confirmation);assert.strictEqual(opens,0);
                assert.strictEqual(ctrl.state().transfer.report,question.report);
            }
            buttons.QR();
            assert(!ctrl.state().transfer.confirmation);assert.strictEqual(t.sent.length,frames);
            assert(exported);assert.strictEqual(ctrl.state().page,5);
            assert(openedPayload.archive&&openedPayload.archive.length===question.confirmation.bytes);
            const download=JSON.parse(openedPayload.body);
            assert(download.privateData&&openedPayload.privateData&&!download.provisioning.filtered);
            assert.strictEqual(download.statusLesen.privateData,true);
            assert.strictEqual(download.provisioning.redacted,0);
            if(auto==='ok'){
                const pdp=download.connectivity.pdp;
                assert(pdp.privateData&&pdp.reads.E405.responseHex.startsWith('62 E4 05 '));
                assert(pdp.reads.D035.responseHex.startsWith('62 D0 35 '));
                assert(pdp.reads.D035.receivedAt>=pdp.reads.E405.receivedAt);
                assert.deepStrictEqual(pdp.mgu.dataCommunication.values,['192.0.2.76']);
                assert(pdp.mgu.dataCommunication.at);
                assert.strictEqual(pdp.atm2.publicApn.name,'test.apn');
                assert.strictEqual(pdp.atm2.lastIp.address,'192.0.2.98');
                assert.strictEqual(download.connectivity.lastConnection.address,'192.0.2.98');
                assert.strictEqual(download.connectivity.lastConnection.publicMatch,'different');
                assert.strictEqual(download.connectivity.publicApn.name,'test.apn');
                assert.strictEqual(download.statusLesen.jobs.D25F.STAT.STAT_EUICC_ID_TEXT,privateId);
                assert.strictEqual(download.statusLesen.jobs.D0CE.STAT.STAT_VIN_TEXT,'TESTCAR1234567890');
                assert(download.statusLesen.jobs.D26E._RESPONSE);
                assert.strictEqual(download.provisioning.providerMetadata.provisioningAttributes.vin,privateId);
                assert.deepStrictEqual(download.mguProvisioning.formats.routing_table.json.net,['192.0.2.0/24']);
            }
            assert(!JSON.stringify(ctrl.state()).includes(privateId));
            const originalPayload=openedPayload;
            assert.strictEqual(opens,1);
            assert.strictEqual(exported.current.home,'232003');
            assert.strictEqual(exported.current.code,'25002');
            assert.strictEqual(exported.collection.steps.subscription,'ok');
            assert.strictEqual(exported.collection.total,7);
            assert.strictEqual(exported.ntrm.cause,'unknown');
            assert.strictEqual(exported.ntrm.subscribed,false);
            assert.strictEqual(exported.saved,null);
            assert(!JSON.stringify(exported).includes(privateId));
            if(auto==='ok'){
                assert.strictEqual(exported.collection.state,'ok');
                assert.strictEqual(exported.collection.ok,7);
                assert.strictEqual(exported.simEvidence.checks.cardD0ceVsProfile,'same');
                assert.strictEqual(exported.simEvidence.checks.subscriptionNadVsProfile,'different');
                assert.strictEqual(exported.simEvidence.codes.subscriber,'232003');
                assert(!JSON.stringify(exported).includes('232031234567890'));
                assert.strictEqual(exported.provisioning.knownReceived,53);
                assert.strictEqual(exported.collection.steps.provisioning,'ok');
                assert.strictEqual(exported.registration.b7f314.modemCause,'notExposed');
                assert.strictEqual(exported.registration.b7f314.state,'stored');
                assert.strictEqual(exported.registration.bmw.records[0].reason17F0,'0x08');
                assert.strictEqual(exported.inbox.mguTrace.code,4);
                assert.strictEqual(exported.subscription.context.download,3);
                assert.deepStrictEqual(t.sent,['22d26e',...Object.keys(responses),'22d0d3','22d0ce','22d25f','22e405','22d035']);
                assert(exported.connectivity.traffic.bmw.receivedBytes>=1);
                const sc=exported.connectivity.serviceChannel;
                assert.strictEqual(sc.traffic.receivedBytes,exported.connectivity.traffic.bmw.receivedBytes);
                assert.strictEqual(sc.traffic.state,'rxOnly');
                assert.strictEqual(sc.getAccessPointName.called,false);
                assert(!exported.connectivity.pdp.privateData);
                assert(!/192\.0\.2\.76|responseHex/.test(JSON.stringify(exported)));
                assert.strictEqual(exported.connectivity.pdp.reads.E405.request,'22 E4 05');
                assert.strictEqual(exported.connectivity.lastConnection.ip,'ipv4');
                assert.strictEqual(exported.statusLesen.jobs.D035._RESPONSE,null);
                assert(!JSON.stringify(exported).includes('192.0.2.98'));
                assert.strictEqual(exported.connectivity.publicApn.ip,'ipv4');
                const b=exported.connectivity.backendDiagnostics;
                if(auto==='ok'){
                    assert.strictEqual(b.dns.state,'partial');assert.strictEqual(b.dns.timeoutMs,10000);
                    assert.strictEqual(b.dns.families.ipv4.successes,0);assert.strictEqual(b.dns.families.ipv6.successes,3);
                    assert.deepStrictEqual(requests.map(k=>k[1]),[4,6,4,6,4,6]);
                    assert(requests.every(k=>k[0]==='www.bmw.com'));
                    assert(!JSON.stringify(exported).includes('2001:db8'));
                }else assert.strictEqual(b.dns.state,'notRequested');
                assert.strictEqual(b.timeline.switches,1);
                assert.strictEqual(b.timeline.routeCaptures.capturedSwitches,1);
                assert.strictEqual(b.timeline.routeCaptures.records[0].state,'superseded');
                assert.strictEqual(b.timeline.routeCaptures.records[1].net6,1);
                assert.strictEqual(b.modem.activePdpRead,false);
                assert(b.modem.events.length>0);
                assert.strictEqual(b.modem.sincePrevious.state,'baseline');
                assert.strictEqual(b.routes.comparison.state,'baseline');
                assert.strictEqual(b.routes.analysis.net6.defaults,1);
                assert.strictEqual(b.http.recent[0].http,403);
                assert.strictEqual(b.certificateCheck.checks.CERTIFICATES,3);
                assert(!JSON.stringify(exported).includes('test.apn'));
                assert.strictEqual(exported.statusLesen.jobs.D25F.JOB_STATUS,'POSITIVE');
                assert.strictEqual(exported.statusLesen.jobs.D0CE.STAT.STAT_SMNC_TEXT,'003');
                assert.strictEqual(exported.statusLesen.jobs.D0CE._RESPONSE,null);
                assert.strictEqual(exported.atmProvisioning.comparison.current,'sameField');
                assert.strictEqual(exported.atmProvisioning.d0ce.dasIdMatch.index,7);
                assert.strictEqual(exported.atmProvisioning.d0ce.tasu.complete,1);
                assert.strictEqual(exported.atmProvisioning.d0d3.tasu.maxBytes,59);
                assert.strictEqual(exported.atmProvisioning.originalXmlRead,false);
                assert.strictEqual(exported.atmProvisioning.mgu.ecu,'MGU');
            }else{
                assert.strictEqual(exported.connectivity.backendDiagnostics.dns.state,'notRequested');
                assert.strictEqual(requests.length,0);
                assert.strictEqual(exported.collection.state,'partial');
                assert.strictEqual(exported.collection.steps.localization,'occupied');
                assert.strictEqual(exported.collection.steps.mguTrace,'noInterface');
                assert.deepStrictEqual(t.sent,['22d26e']);
            }
            const frozen=exported;
            buttons.QR();assert.strictEqual(exported,frozen);assert.strictEqual(opens,2);assert.strictEqual(openedPayload,originalPayload);
            if(auto==='ok'){
                buttons.LINE();assert.strictEqual(ctrl.state().page,16);
                assert.strictEqual(ctrl.state().frozenSim,frozen.simEvidence);
                buttons.PAGE();assert.strictEqual(ctrl.state().page,17);
                assert.strictEqual(ctrl.state().lastProvision,frozen.provisioning);
                assert.strictEqual(ctrl.state().lastConnectivity,frozen.connectivity);
            }
            buttons.PAGE();assert.strictEqual(ctrl.state().page,0);
            assert(ctrl.state().prepared);
            buttons.QR();assert(ctrl.state().transfer.confirmation);
            buttons.LINE();assert(!ctrl.state().transfer.personal);buttons.QR();
            assert(!openedPayload.privateData&&!openedPayload.body.includes(privateId));
            assert.deepStrictEqual(JSON.parse(openedPayload.body),JSON.parse(JSON.stringify(question.report)));
            show(false);assert(!ctrl.state().prepared);assert(!ctrl.state().transfer.report);
            assert.strictEqual(opens,3);
            return;
        }
        buttons.PAGE();buttons.PAGE();assert.strictEqual(ctrl.state().page,19);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,9);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,10);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,11);

        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,1);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,2);
        buttons.SAVE();assert(!ctrl.state().collection);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,3);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,4);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,5);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,6);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,7);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,8);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,0);
        buttons.PAGE();assert.strictEqual(ctrl.state().page,20);
        buttons.LINE();assert.strictEqual(ctrl.state().ota.target,'MGU');
        buttons.LINE();assert.strictEqual(ctrl.state().ota.target,'ATM2');
        buttons.PAGE();assert.strictEqual(ctrl.state().page,21);
        assert.strictEqual(ctrl.state().otaHistory.requests.length,0);
        for(let i=0;i<6;i++)buttons.PAGE();
        assert.strictEqual(ctrl.state().page,7);assert.strictEqual(t.sent.length,0);
        buttons.SAVE();
        for(let i=0;i<30&&ctrl.state().d26e.state!=='ok';i++)await sleep(20);
        assert.strictEqual(ctrl.state().d26e.slots[0].mcc,'310');
        buttons.PAGE();assert.strictEqual(ctrl.state().page,8);
        buttons.SAVE();buttons.QR();assert(!exported);
        for(let i=0;ctrl.state().localization.state==='reading'&&i<300;i++)await sleep(20);
        assert.strictEqual(ctrl.state().localization.state,'ok');
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,1);
        buttons.PAGE();assert.strictEqual(ctrl.state().page,9);
        assert.strictEqual(ctrl.state().subscription.state,'idle');
        buttons.SAVE();buttons.QR();assert(!exported);await sleep(50);
        assert.strictEqual(ctrl.state().subscription.state,'ok');
        buttons.PAGE();assert.strictEqual(ctrl.state().page,10);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,1);
        buttons.PAGE();assert.strictEqual(ctrl.state().page,11);
        assert.strictEqual(ctrl.state().inbox.mguTrace.state,'idle');
        buttons.SAVE();buttons.QR();assert(!exported);await sleep(50);
        assert.strictEqual(ctrl.state().inbox.mguTrace.state,'noInterface');
        buttons.PAGE();assert.strictEqual(ctrl.state().page,12);
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,0);
        buttons.PAGE();assert.strictEqual(ctrl.state().page,13);
        buttons.PAGE();assert.strictEqual(ctrl.state().page,14);
        await sleep(50);assert.strictEqual(ctrl.state().ntrm.catalog.state,'unavailable');
        buttons.SAVE();await sleep(50);assert.strictEqual(ctrl.state().inbox.mguTrace.state,'noInterface');
        buttons.LINE();assert.strictEqual(ctrl.state().profilePage,0);
        buttons.PAGE();assert.strictEqual(ctrl.state().page,15);
        buttons.SAVE();buttons.QR();assert(!exported);
        for(let i=0;i<100&&ctrl.state().atmProvisioning.state==='reading';i++)await sleep(20);
        assert.strictEqual(ctrl.state().atmProvisioning.comparison.current,'sameField');
        buttons.QR();assert.strictEqual(ctrl.state().page,5);
        assert.strictEqual(exported.atmProvisioning.mgu.ecu,'MGU');
        assert.strictEqual(exported.inbox.live.state,'notExposed');
        assert.strictEqual(exported.inbox.mguTrace.state,'noInterface');
        assert.strictEqual(exported.ntrm.direct,'unverified');
        assert.strictEqual(exported.registration.b7f314.state,'stored');
        assert.strictEqual(exported.registration.russia.unassigned,1);
        assert.strictEqual(exported.registration.bmw.records[0].reason17F0,'0x08');
        assert.strictEqual(exported.registration.rejectCause.state,'notExposed');
        assert.deepStrictEqual(exported.subscription.mccs,['250','262']);
        assert.strictEqual(exported.subscription.context.download,3);
        assert.strictEqual(exported.localization.download.targetMcc,'250');
        assert.strictEqual(exported.downloadReadings.slice(-1)[0].targetMcc,'250');
        assert.strictEqual(exported.d26e.slots[0].status,4);
        assert(!JSON.stringify(exported).includes(privateId));assert.deepStrictEqual(t.sent,['22d26e',...Object.keys(responses),'22d0d3','22d0ce']);
        show(false);
        assert.strictEqual(ctrl.state().localization.state,'idle');
        assert.strictEqual(ctrl.state().subscription.state,'idle');
    }finally{
        dns.lookup=lookup;tls.connect=originalConnect;
        if(show)show(false);Share.prototype.open=original;
        const file=path.join(temp,'atm-link-history.json');
        if(fs.existsSync(file))fs.unlinkSync(file);
        const tf=path.join(temp,'atm-link-provisioning-history.json');
        if(fs.existsSync(tf))fs.unlinkSync(tf);
        fs.rmdirSync(temp);
    }
}
async function test(){
    const t=transport((q,rx)=>{rx(frame(responses[q]));return {TasuErrorEnum:0};});
    assert.strictEqual(t.sent.length,0);
    const all=await run(t);
    assert.deepStrictEqual(t.sent,Object.keys(responses));assert.strictEqual(t.closed(),7);
    assert.strictEqual(all.state,'ok');assert.strictEqual(all.fallback.records[0].fallbackReason,23);
    assert.strictEqual(all.sua.records[0].suaState,0x1148);
    assert.strictEqual(all.info.matches[0].code,'B7F314');
    assert.strictEqual(all.dtc.matches.length,3);
    assert(!JSON.stringify(all).includes(privateId));assert(!JSON.stringify(all).includes('ABCDEF'));
    const channel=await t.adapter.atmStatusChannel(()=>{},()=>{});
    await assert.rejects(channel.read('start'),/Unsupported/);channel.close();assert.strictEqual(t.sent.length,7);
    t.batch.reset();assert.strictEqual(t.batch.result.state,'idle');
    const partial=transport((q,rx)=>{
        if(q==='3103a0ef')return {TasuErrorEnum:'TIMEOUT_ERROR'};
        rx(frame(q==='19020c'?b('5902ff'):b('7f1931')));
    });
    const res=await run(partial);
    assert.deepStrictEqual(partial.sent,['3103a0ef','19020c','19170c01']);
    assert.strictEqual(res.switch.state,'skipped');assert.strictEqual(res.state,'partial');assert.strictEqual(res.info.nrc,49);
    const busy=transport(()=>({TasuErrorEnum:'EXCLUSIVE_MODE_ACTIVE'}));
    assert.strictEqual((await run(busy)).state,'failed');assert.strictEqual(busy.sent.length,1);
    const cancel=transport((q,rx)=>rx(frame(ok)));
    cancel.batch.start();await sleep(80);cancel.batch.cancel();await sleep(400);
    assert.strictEqual(cancel.sent.length,1);assert.strictEqual(cancel.batch.result.state,'cancelled');
    if(process.env.ATM_TEST_MINUTE)return controllerTest('ok','minute');
    await controllerTest();
    await controllerTest('ok',true);
    await controllerTest('ok','internet');
    for(const mode of ['statusSafe','statusPrivate','ok','occupied','cancel'])await controllerTest(mode);
    console.log('One-button report: serial reads, QR retry, cancellation, cooldown, partial results OK');
    console.log('Localization: fixed reads, filters, snapshots, timeouts, partial results, privacy and cancellation OK');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
