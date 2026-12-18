'use strict';
// Compare only the public interface definitions. A catalog match is not a
// runtime provider, a trace subscription or evidence of any rejection.
const file='/etc/oap/someip/someip-interfaces.json';
const size=4851830;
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
            let count=0;
            // Keep only one chunk, and read at most one byte past the reference.
            const stream=job.stream=fs.createReadStream(file,{highWaterMark:32768,end:size});
            stream.on('error',()=>finish('unavailable'));
            stream.on('data',part=>{
                if(this.job!==job)return;
                count+=part.length;
                if(count>size)return finish('different');
                hash.update(part);
            });
            stream.on('end',()=>{
                if(this.job!==job)return;
                finish(!count?'unavailable':count===size&&hash.digest('hex')===digest?'matched':'different');
            });
        }catch(e){finish('unavailable');}
    }
    cancel(){if(this.job)this.job.cancel();}
    summary(){return summary(this.state);}
}
module.exports={Catalog,summary};
