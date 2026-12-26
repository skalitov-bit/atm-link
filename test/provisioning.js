'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),vm=require('vm'),Module=require('module');
const base=path.resolve('dist/atm_link/source/javascript');
const {Collector,sections}=require(path.join(base,'provisioning'));
const {sanitize}=require(path.join(base,'prov-format'));
const wait=n=>new Promise(r=>setTimeout(r,n));
const timing={windows:[6,6],limit:1600};
const privateText='PRIVATE_DO_NOT_EXPORT';
const id='01234567-89ab-cdef-0123-456789012345';
async function until(c){for(let i=0;i<200&&c.job;i++)await wait(10);assert(!c.job);}
function adapter(){
    const filters=[],methods=[],callbacks={},seen={shutdown:0};
    const proxy={init:async()=>{},shutdown:()=>{seen.shutdown++;},
        subscribe:async({name,onReceive})=>{callbacks[name]=onReceive;},
        getValue:async key=>key==='otaID'?id:{currentProvId:id,smcc:'232',smnc:'003',vin:privateText},
        callMethod:async(name,args)=>{
            methods.push(name);
            if(name==='setFilterForProvisioningData'){
                filters.push(args.section);
                if(filters.length===1){
                    callbacks.provisioningDataXML({section:'subscription_settings',data:
                        '<?xml version="1.0"?><subscription_settings><mcc_info><mcc>250,262</mcc><mcc>232</mcc></mcc_info><pwd>1234</pwd></subscription_settings>'});
                    callbacks.provisioningDataJSON('modem',JSON.stringify({networkRegistrationTimerNAD:17,token:privateText}));
                    callbacks.provisioningDataMap(['lsc',{enabled:'true',password:'1234'}]);
                    callbacks.provisioningDataXML('wifi','<!DOCTYPE x><x>99</x>');
                    callbacks.provisioningDataJSON({section:'gps_xtra',data:'{"url":"' + privateText+'","useGalileo":true}'});
                    callbacks.provisioningDataJSON('dns','a'.repeat(65537));
                    callbacks.provisioningDataJSON('additional_section','{"active":true}');
                    callbacks.provisioningDataJSON('../../path','{"bad":1}');
                }else callbacks.provisioningDataXML('Firewall_Log','<Firewall_Log enabled="true"/>');
                return;
            }
            assert.strictEqual(name,'getValueJSON');
            if(filters.length===2){
                if(args.expression.length===1&&args.expression[0]==='firewall')return {errorInfo:0,value:['{"enabled":true}']};
                return {errorInfo:1};
            }
            return {errorInfo:'NO_ERROR',value:args.expression.map(x=>x==='gprs'?'{"usefromsim":true}':'')};
        }};
    const src=path.join(base,'kit/signals.js'),mod={exports:{}};
    const imports={fs:{readFileSync(){return '{}';}},path,someip:{buildProxy:async()=>proxy}};
    vm.runInNewContext(Module.wrap(fs.readFileSync(src,'utf8')),{setImmediate})(mod.exports,k=>imports[k],mod,src,path.dirname(src));
    return {signals:mod.exports,filters,methods,callbacks,seen};
}
async function main(){
    assert.strictEqual(new Set(sections).size,53);
    const a=adapter(),c=new Collector(a.signals,()=>{},timing);
    assert(c.start());assert(!c.start());await until(c);await wait(20);
    assert.deepStrictEqual(a.filters.flat(),Array.from(sections));assert.deepStrictEqual(a.filters.map(g=>g.length),[40,13]);
    assert.deepStrictEqual(a.methods,['setFilterForProvisioningData','getValueJSON','setFilterForProvisioningData','getValueJSON',...Array(17).fill('getValueJSON')]);
    assert.strictEqual(a.seen.shutdown,2);
    const r=c.result;
    assert.deepStrictEqual(r.modem.attempts.map(x=>x.expression),['modem/ip_version','modem.ip_version']);
    assert.strictEqual(r.modem.repeat.state,'invalidExpression');
    assert.strictEqual(r.modem.sourcePolicy.value,'sim');
    assert.strictEqual(r.metadata.otaID,id);assert.strictEqual(r.metadata.smnc,'003');
    assert.strictEqual(r.knownReceived,7);assert.strictEqual(r.received,8);assert.strictEqual(r.state,'partial');
    assert.strictEqual(r.sections.firewall.jsonSource,'query');assert.strictEqual(r.sections.wifi.xml,'format');assert.strictEqual(r.sections.dns.json,'limit');
    assert.strictEqual(r.sections.subscription_settings.jsonSource,'xml');assert.strictEqual(r.sections.modem.xmlSource,'json');
    assert.strictEqual(r.sections.gprs.xmlSource,'query');assert.strictEqual(r.sections.lsc.xmlSource,'map');
    const json=JSON.parse(c.docs.json);
    assert.deepStrictEqual(json.sections.subscription_settings.data.mcc_info.mcc,['250,262','232']);
    assert(c.docs.xml.includes('networkRegistrationTimerNAD'));
    const snapshot=JSON.stringify([r,c.docs]);
    assert(!snapshot.includes(privateText));assert(!snapshot.includes('1234</'));assert(!snapshot.includes('../../path'));
    a.callbacks.provisioningDataJSON('wifi','{"enabled":true}');assert.strictEqual(JSON.stringify([r,c.docs]),snapshot);
    for(const v of ['<foo><bar></foo>','<!DOCTYPE x SYSTEM "x"><x/>','<x>&external;</x>','<x>'+('<a>'.repeat(22))]){
        assert.throws(()=>sanitize('xml',v,'foo'));
    }
    const kv=sanitize('xml','<lsc><key>private</key><mcc>250</mcc><entry name="password" value="1234">5432</entry></lsc>','lsc');
    assert.strictEqual(kv.value.mcc,'250');assert(!/1234|5432|private/.test(JSON.stringify(kv)));
    const bounded=sanitize('json','{"password":1,"vin":"1234","iccid":"1234","__proto__":{"bad":true},"active":true}', 'lsc');
    assert.strictEqual(bounded.hidden,4);assert(!({}).bad);assert.strictEqual(bounded.value.active,true);
    const empty=new Collector({provisioningChannel:async()=>({formats:{},meta:async()=>null,close(){},
        filter:async()=>{},query:async()=>({errorInfo:2})})},()=>{},timing);
    empty.start();await until(empty);assert.strictEqual(empty.result.state,'noData');
    assert.strictEqual(empty.result.groups[1].query,'notReady');assert.deepStrictEqual(JSON.parse(empty.docs.json).sections,{});
    const missing=new Collector({},()=>{},timing);missing.start();await until(missing);
    assert.strictEqual(missing.result.state,'noInterface');assert(missing.docs.xml);
    let resolve,closed=0;
    const slow=new Collector({provisioningChannel:()=>new Promise(r=>{resolve=r;})},()=>{},{limit:15,windows:[1,1]});
    slow.start();slow.cancel();resolve({close(){closed++;}});await wait(20);
    assert.strictEqual(slow.result.state,'cancelled');assert.strictEqual(slow.docs,null);assert.strictEqual(closed,1);
    slow.start();await until(slow);assert.strictEqual(slow.result.state,'timeout');
    resolve({close(){closed++;}});await wait(10);assert.strictEqual(closed,2);
    console.log('Provisioning: packaged adapter, 40+13, XML, JSON, map, fallback, filtering, limits, timeout and cancellation OK');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
