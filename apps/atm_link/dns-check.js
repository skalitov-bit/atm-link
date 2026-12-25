'use strict';
// A single user-confirmed run. System lookup may use cache or another interface.
const net=require('net');
const target='www.bmw.com';
function start(finish,lookup,timing){
    const limit=timing?timing.limit:10000,pause=timing?timing.pause:1000;
    const result={target,source:'MGU.lookup',startedAt:Date.now(),timeoutMs:limit,intervalMs:pause,
        rounds:3,families:{ipv4:{attempts:[]},ipv6:{attempts:[]}}};
    let stopped=false,round=0,waiting=0;
    const timers=new Set();
    function later(fn,ms){
        const id=setTimeout(()=>{timers.delete(id);if(!stopped)fn();},ms);
        timers.add(id);return id;
    }
    function done(){
        const parts=Object.values(result.families);
        for(const f of parts){
            f.successes=f.attempts.filter(x=>x.state==='resolved').length;
            f.timeouts=f.attempts.filter(x=>x.state==='timeout').length;
            f.state=f.attempts.every(x=>x.state===f.attempts[0].state)?f.attempts[0].state:
                f.successes?'intermittent':'failed';
        }
        result.at=Date.now();
        result.ipv4=result.families.ipv4.successes>0;
        result.ipv6=result.families.ipv6.successes>0;
        result.state=parts[0].state===parts[1].state?parts[0].state:result.ipv4||result.ipv6?'partial':'failed';
        stopped=true;finish(result);
    }
    function request(family){
        const start=Date.now(),f=result.families['ipv'+family];
        let ended=false;
        const end=(state,details)=>{
            if(stopped||ended)return;
            ended=true;clearTimeout(timer);timers.delete(timer);
            f.attempts.push(Object.assign({round,at:start,elapsedMs:Math.max(0,Date.now()-start),state},details));
            if(--waiting===0){
                if(round>=result.rounds||Object.values(result.families).every(g=>g.attempts.every(x=>x.state==='unsupported')))done();
                else later(next,pause);
            }
        };
        const timer=later(()=>end('timeout'),limit);
        try{
            const fn=lookup||require('dns').lookup;
            fn(target,{family,all:true},(err,rows)=>{
                if(ended||stopped)return;
                if(err)return end('failed',{error:['ENOTFOUND','EAI_AGAIN','ENODATA','EAI_FAIL','ETIMEOUT','EAI_ADDRFAMILY'].includes(err.code)?err.code:'other'});
                if(!Array.isArray(rows)||rows.length>128)return end('format');
                if(!rows.length)return end('empty');
                if(rows.some(r=>!r||r.family!==family||typeof r.address!=='string'||net.isIP(r.address)!==family))return end('format');
                end('resolved',{answers:rows.length});
            });
        }catch(e){end('unsupported');}
    }
    function next(){round++;waiting=2;request(4);request(6);}
    next();
    return {
        progress:()=>({round,done:stopped}),
        cancel(){stopped=true;timers.forEach(id=>clearTimeout(id));timers.clear();}
    };
}
module.exports={start};
