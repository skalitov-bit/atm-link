'use strict';
// Entire transfer via loopback, with the vehicle interface and network manager simulated.
const assert=require('assert'),net=require('net'),http=require('http');
const {serve}=require('../native/atm-link-report/files/service');
const {ReportNetwork,PORT}=require('../native/atm-link-report/files/network');
const api=require('../apps/atm_link/share-network');
const {Share}=require('../apps/atm_link/share');
const J=require('../apps/atm_link/journal');
const wait=t=>new Promise(r=>setTimeout(r,t));
async function until(fn){for(let i=0;i<150;i++){if(fn())return;await wait(15);}assert(fn());}
function get(url){
    return new Promise((ok,fail)=>{
        http.get(url,r=>{
            let b='';r.on('data',d=>b+=d);
            r.on('end',()=>ok({status:r.statusCode,headers:r.headers,body:b}));
        }).on('error',fail);
    });
}
async function run(){
    assert.strictEqual(api.PORT,PORT);
    const card={address:'127.0.0.1',family:'IPv4'};
    assert(!api.selected({wlan0:[card],eth0:[card]}));
    let up=true,tagged=false,opened=0,removed=0;
    const mock=new ReportNetwork({run:async args=>{
        if(args[0]==='-a')return 'unrelated # handle 777\n'+(tagged?
          'iifname "wlan_bridge" ip daddr 127.0.0.1 tcp dport 8472 accept comment "atm-link-report" # handle 21':'');
        if(args[0]==='insert'){
            assert(args.includes('"wlan_bridge"')&&args.includes('8472')&&args.includes('127.0.0.1'));
            tagged=true;opened++;return;
        }
        assert.strictEqual(args[0],'delete');assert.strictEqual(args[args.length-1],'21');
        tagged=false;removed++;
    }});
    const control=net.createServer();
    const stop=serve(control,mock,{addresses:()=>up?[card.address]:[],poll:50});
    await new Promise(resolve=>control.listen(0,card.address,resolve));
    const s=new Share({port:0,poll:30,network:()=>api.selected(up?{wlan_bridge:[card]}:{}),
        lease:(ip,watch)=>api.start(ip,watch,()=>net.connect(control.address().port,card.address))});
    const now=Date.now();
    const rows=Array.from({length:120},(_,i)=>({line:1,at:now-120000+i*1000,ps:i%5,cs:10,code:'25002',data:i%3,home:i%2?'310170':'26201',sim:i%2?0:6,profile:i%2?2:3,lsc:i%2,r360:i%2,startable:i%2,date:i%2?'12.01.2026':'13.01.2026',update:i%2?1:3}));
    const model=new (require('../apps/atm_link/model').Model)();
    const sel=model.list.find(s=>s.name==='SimProfileSelector');
    model.put(sel,'profiles',Array.from({length:255},(_,i)=>({profileStatus:i%2,lockStatus:false,iccid:'PRIVATE'})),now);
    const full=J.report(Object.assign(model.view(now,1),rows[119]),rows[0],rows,now,{state:'ok',slots:[{slot:1,status:4,mcc:'310'}]},{state:'partial',download:{state:'ok',targetMcc:'250',status:3},switch:{state:'rejected',nrc:36},network:{state:'ok',records:[{record:1,cdReason:8,domain:'PS'}]}},{state:'ok',mccs:['250','262'],listMatch:true,context:{observedMcc:'250'}});
    assert(full.events.length>900);
    assert.strictEqual(full.esim.selector.count,255);
    assert(!JSON.stringify(full).includes('PRIVATE'));
    try{
        await s.open(full);await until(()=>s.status==='ready');
        assert(tagged&&opened===1);
        assert(/^http:\/\/127\.0\.0\.1:\d+\/r\/[a-f0-9]{32}\/$/.test(s.url));
        let url=s.url;
        if(process.env.JSQR){
            const q=require('../kit/runtime/qr').encode(Buffer.from(url),{ecl:'M'});
            const {Canvas}=require('../kit/runtime/canvas');
            const c=new Canvas(1600,520);
            require('../apps/atm_link/view').draw(c,{page:5,v:full.current,
              transfer:{qr:q,status:s.status,left:600,downloads:0,report:full}});
            const payload=require(process.env.JSQR)(new Uint8ClampedArray(c.d),c.w,c.h);
            assert(payload);url=payload.data;assert.strictEqual(url,s.url);
        }
        const page=await get(url),path=page.body.match(/href="([^"]+)"/)[1];
        assert.strictEqual(path,'report.json');
        const result=await get(url+path);
        assert.strictEqual(result.status,200);
        assert(result.headers['content-disposition'].includes('ATM-Link-diagnostics-'));
        const report=JSON.parse(result.body);
        assert.strictEqual(report.history.length,120);assert.deepStrictEqual(report,full);
        assert.strictEqual(s.downloads,1);
        s.close();await until(()=>!tagged);assert.strictEqual(removed,1);
        const {Collector}=require('../apps/atm_link/provisioning');
        const c=new Collector({telematicAvailability:async()=>'available',provisioningChannel:async emit=>({formats:{},close(){},meta:async()=>null,
            filter:async names=>{for(const n of names)emit('xml',n,n==='prov'?'<prov><ota_reception_mode>joynr</ota_reception_mode><url>PRIVATE</url></prov>':
                n==='trigger_service'?'<trigger_service enabled="false" allowed="true" userLoginRequired="false" appStartType="autostart"/>':'<'+n+'><mcc>250,262</mcc><key>PRIVATE</key></'+n+'>');},
            query:async()=>({errorInfo:'INVALID_EXPRESSION'})})},()=>{});
        c.start();await until(()=>!c.job);
        const comparison=require('../apps/atm_link/atm-provisioning').summary({d0ce:{currentProvId:'20210120-0900-9999-9999-00007'},d0d3:{state:'ok',writeState:'idle'}},{currentProvId:'20210120-0900-9999-9999-00003'});
        comparison.d0d3.tasu={events:2,pending:1,maxBytes:59};
        const statusLesen=require('../apps/atm_link/status-lesen').safeReport(full.d26e,comparison,full.simEvidence);
        const snapshot=Object.assign({},full,{provisioning:c.result,atmProvisioning:comparison,statusLesen,connectivity:{check:'dataOnly',serviceChannel:{traffic:{state:'rxOnly'}},pdp:{privateData:false,atmInternet:'unverified'},lastConnection:{state:'ok',ip:'ipv4'},internet:{requested:false,verdict:'notRequested'},backendDiagnostics:{dns:{state:'notRequested'},timeline:{events:[],routeCaptures:{records:[]}},modem:{configuration:c.result.modem}}}});
        const prepare=require('../apps/atm_link/share').prepare;
        snapshot.provisioningUpdate={lastRequest:{target:'ATM2',rpc:'returned',atmChange:'same'},lastCheck:null,history:{requests:[{number:1,interface:{name:null,confirmed:false}}]}};
        const prepared=prepare(snapshot,c.docs);
        assert(!s.server&&!s.url&&!tagged&&prepared.archive);
        assert.strictEqual(prepare({data:'x'.repeat(262145)}).error,'size');
        assert.strictEqual(prepare(snapshot,null).archive,null);
        await s.open(snapshot,null,prepared);await until(()=>s.status==='ready');
        assert.strictEqual((await get(s.url)).body.match(/href="([^"]+)"/)[1],'report.zip');
        const download=await new Promise((resolve,reject)=>{
            http.get(s.url+'report.zip',r=>{
                const chunks=[];
                r.on('data',x=>chunks.push(x));r.on('error',reject);
                r.on('end',()=>resolve({code:r.statusCode,headers:r.headers,body:Buffer.concat(chunks)}));
            }).on('error',reject);
        });
        assert(download.body.equals(prepared.archive));
        assert.strictEqual(download.code,200);assert.strictEqual(download.headers['content-type'],'application/zip');
        assert(download.headers['content-disposition'].includes('.zip"'));
        const verify=require('child_process').spawnSync(process.env.PYTHON||'python',['-c',[
            'import io,json,sys,zipfile,xml.etree.ElementTree as ET',
            'z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))',
            'assert z.testzip() is None and len(z.namelist())==18',
            'assert all(b"PRIVATE" not in z.read(n) for n in z.namelist())',
            's=json.loads(z.read("provisioning-status.json"))',
            'd=json.loads(z.read("diagnostics.json"))',
            'assert d["provisioningUpdate"]==json.loads(z.read("provisioning-update.json"))',
            'assert d["provisioningUpdate"]["history"]==json.loads(z.read("ota-requests.json"))',
            'assert d["connectivity"]["backendDiagnostics"]==json.loads(z.read("backend-diagnostics.json"))',
            'assert d["connectivity"]["backendDiagnostics"]["timeline"]["routeCaptures"]==json.loads(z.read("route-captures.json"))',
            'assert d["connectivity"]["backendDiagnostics"]["modem"]==json.loads(z.read("modem.json"))',
            'assert d["connectivity"]["backendDiagnostics"]["timeline"]==json.loads(z.read("provisioning-timeline.json"))',
            'assert d["connectivity"]==json.loads(z.read("connectivity.json"))',
            'assert d["connectivity"]["serviceChannel"]==json.loads(z.read("service-channel.json"))',
            'assert d["connectivity"]["pdp"]==json.loads(z.read("pdp-apn.json"))',
            'assert d["connectivity"]["lastConnection"]==json.loads(z.read("last-connection.json"))',
            'assert d["connectivity"]["internet"]==json.loads(z.read("internet.json"))',
            'assert d["statusLesen"]==json.loads(z.read("status-lesen.json")) and not d["statusLesen"]["privateData"]',
            'assert d["atmProvisioning"]==json.loads(z.read("atm-provisioning.json"))',
            'assert d["atmProvisioning"]["d0d3"]["tasu"]["maxBytes"]==59',
            'assert d["atmProvisioning"]["documents"]["ota"]=="notRead" and d["atmProvisioning"]["originalXmlRead"] is False',
            'assert d["atmProvisioning"]["comparison"]["current"]=="different"',
            'm=json.loads(z.read("mgu-provisioning.json"))',
            'assert m["diagnostics"]==s["diagnostics"] and len(m["sections"])==53',
            'assert "prov" in m["sections"] and "trigger_service" in m["sections"]',
            'assert m["diagnostics"]["prov"]["ota_reception_mode"]["value"]=="joynr"',
            'assert m["diagnostics"]["trigger_service"]["userLoginRequired"]["value"] is False',
            'assert m["diagnostics"]["ProvisioningTelematicECU"]["state"]=="available"',
            'assert d["provisioning"]==s and s["knownReceived"]==53 and len(d["history"])==120',
            'j=json.loads(z.read("provisioning.json"))["sections"]',
            'x=ET.fromstring(z.read("provisioning.xml"))',
            'assert len(j)==len(x)==53 and set(j)==set(a.attrib["name"] for a in x)',
            'assert j["subscription_settings"]["data"]["mcc"]=="250,262"'
        ].join('\n')],{input:download.body});
        assert.strictEqual(verify.status,0,String(verify.stderr||verify.error));
        assert.deepStrictEqual(JSON.parse((await get(s.url+'report.json')).body),JSON.parse(JSON.stringify(snapshot)));
        const stale=s.prefix;
        s.close();await until(()=>!tagged);assert(!s.archive&&!s.summary);
        await s.open(full);await until(()=>s.status==='ready');
        assert.strictEqual((await get(s.url+'report.zip')).status,404);
        assert.strictEqual((await get('http://'+s.host+stale+'report.zip')).status,404);
        assert.notStrictEqual(s.url.split('/r/')[1],url.split('/r/')[1]);
        s.close();await until(()=>!tagged);
        await s.open({statusOnly:true,privateData:true,history:[],utc:full.utc,statusLesen:{test:'PRIVATE'}});
        await until(()=>s.status==='ready');
        assert(s.expires<=Date.now()+120000);
        assert((await get(s.url)).body.includes('VIN'));
        const personal=await get(s.url+'report.json');
        assert(personal.headers['content-disposition'].includes('ATM-Link-PRIVATE-'));
        assert.strictEqual(JSON.parse(personal.body).statusLesen.test,'PRIVATE');
        assert.strictEqual((await get(s.url+'report.zip')).status,404);
        up=false;await until(()=>!s.url&&!tagged);assert.strictEqual(removed,4);assert(!s.body);
        console.log('Report transfer OK: ZIP with 53 XML/JSON sections, full JSON, snapshot, 120/120 events, session rotation and Wi-Fi loss');
    }finally{s.close();await stop();}
}
run().catch(e=>{console.error(e);process.exit(1);});
