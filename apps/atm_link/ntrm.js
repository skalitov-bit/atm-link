'use strict';
// Compare only the public interface definitions. A catalog match is not a
// runtime provider, a trace subscription or evidence of any rejection.
const file='/etc/oap/someip/someip-interfaces.json';
const size=4851830,cap=5512511;
// Three distinct reviewed ID7 definitions. Only exact catalog matches count.
const reviewed={
    '645b929b273197df927dd45d958e82c823a3f1f843f71587baaba03c205c74e4':689,
    '25d91c40bfa6eae0f415caf5b4be2d3a8099db19f1ff927b2b0317dc1a166887':591,
    'a892d3143d75477fe573718beec33e837f7ac6a64a900dbb122ce20660ab2f61':728
};
const digest='645b929b273197df927dd45d958e82c823a3f1f843f71587baaba03c205c74e4';
function summary(state){
    const known=state==='matched';
    return {source:'ATM2/NTRM/REG',catalog:known?{state,interfaces:689,types:7411}:{state},
        direct:known?'noKnownReader':'unverified',subscribed:false,cause:'unknown'};
}
class Catalog {
    constructor(change){
        this.change=change;this.state='idle';this.job=null;
    }
    start(){
        if(this.job||this.state==='matched'||this.state==='different')return;
        this.review=null;
        this.apnProbe='unverified';
        const job=this.job={};
        this.state='checking';
        const finish=state=>{
            if(this.job!==job)return;
            this.job=null;clearTimeout(job.timer);
            if(job.stream)job.stream.destroy();
            this.state=state;this.change();
        };
        job.cancel=()=>finish('idle');
        job.timer=setTimeout(()=>finish('timeout'),4000);
        try{
            const fs=require('fs'),hash=require('crypto').createHash('sha256');
            let count=0,tail='',getter=false,service=false;
            // Keep only one chunk, and read at most one byte past the largest reviewed catalog.
            const stream=job.stream=fs.createReadStream(file,{highWaterMark:32768,end:cap});
            stream.on('error',()=>finish('unavailable'));
            stream.on('data',part=>{
                if(this.job!==job)return;
                count+=part.length;
                if(count>cap){this.apnProbe='incomplete';return finish('different');}
                // Name hints only, including matches split between read buffers.
                const chunk=tail+part.toString('utf8');
                getter=getter||/"getAccessPointName"/i.test(chunk);
                service=service||/"(?:[a-z0-9_.]+\.)?MobileNetworkInformation"/i.test(chunk);
                tail=chunk.slice(-96);
                hash.update(part);
            });
            stream.on('end',()=>{
                if(this.job!==job)return;
                const actual=hash.digest('hex');
                this.apnProbe=reviewed[actual]?'absent':getter?'nameSeen':service?'serviceSeen':count?'noNameSeen':'unverified';
                if(reviewed[actual])this.review={interfaces:reviewed[actual],at:Date.now()};
                finish(!count?'unavailable':count===size&&actual===digest?'matched':'different');
            });
        }catch(e){finish('unavailable');}
    }
    cancel(){if(this.job)this.job.cancel();}
    summary(){return summary(this.state);}
}
module.exports={Catalog,summary};
