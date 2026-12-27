'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert');
const src=path.resolve('dist/atm_link/source/javascript');
const {Timeline}=require(path.join(src,'timeline'));
const {RouteCapture}=require(path.join(src,'route-capture'));
const wait=n=>new Promise(r=>setTimeout(r,n));
const secret='PRIVATE_NOT_A_ROUTE';
function packet(n,m,http,delta){
    const net=Array.from({length:n},(_,i)=>'192.0.2.'+(i+(delta||0))+'/32');
    const net6=Array.from({length:m},(_,i)=>'2001:db8:'+i+'::/48');
    return {errorInfo:0,value:[JSON.stringify({net,net6}),JSON.stringify({
        http_response_timeout:http,http_request_processing_timeout:120,parallel_transfers:3,unexpected:secret})]};
}
async function run(){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atmroute-')),file=path.join(dir,'state.json');
    const t=new Timeline(file,[{at:100,line:1,profile:2},{at:200,line:1,profile:3}]);
    const read=()=>t.summary().routeCaptures;
    const change=profile=>t.observe(Date.now(),{profile});
    let calls=0;
    t.reader=async start=>{
        assert(start());calls++;const source=t.last.profile;
        await wait(8);return source===3?packet(14,6,10):packet(70,11,60);
    };
    try{
        assert.strictEqual(read().records.length,0);
        change(3);await wait(30);
        change(3);t.observe(Date.now(),{date:'14.03.2024'});
        change(2);await wait(590);change(3);await wait(30);
        assert.strictEqual(calls,3);
        const first=read();
        assert.deepStrictEqual(first.records.map(x=>[x.kind,x.source,x.net,x.net6]),[
            ['initial','OTA',14,6],['switch','DAS',70,11],['switch','OTA',14,6]]);
        assert.strictEqual(first.capturedSwitches,2);
        assert.deepStrictEqual(first.records[1].comparison.dummChanges,['http_response_timeout']);
        assert.strictEqual(first.records[2].comparison.net.delta,-56);
        assert.strictEqual(first.records[2].comparison.net6.delta,-5);
        let release;
        t.reader=start=>{assert(start());return new Promise(f=>{release=f;});};
        change(2);
        t.reader=start=>{assert(start());return packet(14,6,10,1);};
        change(3);release(packet(70,11,60));await wait(5);
        const last=read().records.slice(-2);
        assert.strictEqual(last[0].state,'superseded');assert.strictEqual(last[0].net,undefined);
        assert.strictEqual(last[1].comparison.net.contents,'different');
        assert.strictEqual(last[1].comparison.net6.contents,'same');
        assert.strictEqual(first.records.length,3);
        let late;
        t.reader=dispatch=>new Promise(()=>{late=dispatch;});
        change(2);change(0);assert.strictEqual(late(),false);
        assert.strictEqual(read().records.slice(-1)[0].state,'offline');
        t.flush(Date.now(),true);
        const disk=fs.readFileSync(file,'utf8'),exported=JSON.stringify(read());
        for(const x of ['192.0.2.','2001:db8:',secret])assert(!disk.includes(x)&&!exported.includes(x));
        assert(!exported.includes(t.key)&&!exported.includes('netTag'));
        const restored=new Timeline(file);assert.deepStrictEqual(restored.summary().routeCaptures,read());
        restored.reader=start=>{assert(start());return packet(14,6,10,1);};
        restored.observe(Date.now(),{profile:3});await wait(10);
        assert.strictEqual(restored.summary().routeCaptures.records.slice(-1)[0].comparison.net.contents,'same');
        t.reader=start=>{assert(start());return new Promise(f=>{release=f;});};
        change(3);t.clear();release(packet(1,1,1));await wait(10);
        assert(!fs.existsSync(file));assert.strictEqual(read().records.length,0);
        const monitor=new RouteCapture(()=>{},()=>t.key,35);
        const push=async f=>{
            monitor.capture({kind:'switch',from:2,profile:3,at:Date.now()},f);
            await wait(5);return monitor.summary().records.slice(-1)[0].state;
        };
        assert.strictEqual(await push(start=>{start();return {errorInfo:1};}),'invalidExpression');
        assert.strictEqual(await push(start=>{start();return {errorInfo:2};}),'notReady');
        assert.strictEqual(await push(start=>{start();return {errorInfo:0,value:['','']};}),'empty');
        assert.strictEqual(await push(start=>{start();return {errorInfo:0,value:['{}']};}),'format');
        assert.strictEqual(await push(start=>{start();return {errorInfo:0,value:['{"net":[]}','{}']};}),'partial');
        await push(start=>{start();return new Promise(()=>{});});await wait(45);
        assert.strictEqual(monitor.summary().records.slice(-1)[0].state,'timeout');
        for(let i=0;i<20;i++)await push(start=>{start();return packet(1,1,1);});
        assert.strictEqual(monitor.rows.length,16);
        assert.strictEqual(monitor.rows[15].state,'limited');
        console.log('Route capture: 590 ms return, stale reply, conflict, privacy, restart, limits and clear OK');
    }finally{
        t.clear();fs.rmdirSync(dir);
    }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
