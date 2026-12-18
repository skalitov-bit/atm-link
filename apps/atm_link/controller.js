'use strict';
const fs=require('fs');
const path=require('path');
const M=require('./model');
const V=require('./view');
const J=require('./journal');
const {Share}=require('./share');
function readSaved(file) {
    try {
        if(fs.statSync(file).size>2048)return null;
        const obj=JSON.parse(fs.readFileSync(file,'utf8'));
        if(!obj||obj.v!==1||!Number.isSafeInteger(obj.at)||obj.at<1||obj.at>8640000000000000||[1,2].indexOf(obj.line)<0)return null;
        const snap=M.snapshot(obj,obj.at);
        for(const k of M.cols) {
            if(!M.ok(snap[k]))continue;
            if(['operator','code','date'].indexOf(k)>=0){
                if(typeof snap[k]!=='string'||snap[k].length>23||/[\r\n]/.test(snap[k]))return null;
            }else if(!Number.isInteger(snap[k])||snap[k]<0||snap[k]>(k==='fStatus'?65535:31))return null;
        }
        return snap;
    } catch(e){return null;}
}
function start(ctx) {
    const ui=ctx.ui, model=new M.Model(), file=path.join(ctx.dataDir,'atm-link-v1.json');
    const subs={},health={}, journal=new J.Journal(path.join(ctx.dataDir,'atm-link-history.json'));
    const share=new Share();
    const inbox=new (require('./inbox').Inbox)(ctx.signals,()=>{dirty=true;});
    const reader=new (require('./d26e').Reader)(ctx.signals,()=>{dirty=true;});
    const batch=new (require('./localization').Batch)(ctx.signals,()=>{dirty=true;});
    const probe=new (require('./subscription').Probe)(()=>{dirty=true;});
    let report=null,qr=null,qrValue='',lastStatus='',lastCount=0;
    function sample(now){
        const a=model.view(now,1),b=model.view(now,2);
        if(a.home||a.counts.Telephone1||(!b.counts.Telephone2&&a.fields&&!journal.last[2]))journal.observe(a,now);
        if(b.home||b.counts.Telephone2)journal.observe(b,now);
    }
    function stopShare(){
        share.close();report=null;qr=null;qrValue='';
    }
    function freeze(v,now){
        stopShare();sample(now);journal.flush(now,true);
        report=J.report(v,saved,journal.rows,now,reader.result,batch.result,probe.result,inbox.summary());share.open(report);
    }
    let saved=readSaved(file),chosen=0,profilePage=0,page=0,visible=false,init=false;
    let pending='',deadline=0,note='',noteUntil=0,dirty=true,lastRender=0,beat=null,poll=null;
    function show(s){note=s;noteUntil=Date.now()+5500;dirty=true;}
    function state(){
        const now=Date.now();
        if(page===5&&report&&share.url){
            const value=share.url;
            if(value!==qrValue){
                qr=require('./kit/qr').encode(Buffer.from(value,'utf8'),{ecl:'M'});
                qrValue=value;
            }
        }
        return {v:model.view(now,chosen,health),page:page,profilePage:profilePage,d26e:reader.result,localization:batch.result,subscription:probe.result,inbox:inbox.summary(),rows:journal.rows,failed:journal.failed,
            transfer:{qr:share.url?qr:null,report:report,status:share.status,downloads:share.downloads,
               left:Math.max(0,Math.ceil((share.expires-now)/1000))},saved:saved,chosen:chosen,health:health,note:now<noteUntil?note:''};
    }
    function render(force){
        if(!visible)return;
        const now=Date.now();
        sample(now);journal.flush(now,false);
        if(page===5){
            if(lastStatus!==share.status||lastCount!==share.downloads)dirty=true;
            lastStatus=share.status;lastCount=share.downloads;
        }
        if(!force && (!dirty&&now-lastRender<5000 || now-lastRender<990))return;
        if(note && now>=noteUntil)note='';
        try {
            const g=ctx.canvas(1600,520);
            V.draw(g,state());
            dirty=false;lastRender=now;
            Promise.resolve(ui.image('VIEW',g)).catch(()=>{dirty=true;});
        } catch(e){ctx.log.warn('ATM Link: display unavailable');}
    }
    function click(k){
        if(!visible)return;
        const now=Date.now(),v=model.view(now,chosen,health);
        const confirm=pending===k&&now<deadline;
        pending='';note='';noteUntil=0;
        if(page===11&&k==='SAVE'){
            if(!inbox.start())show('Между запросами нужно подождать 10 секунд');
            render(true);return;
        }
        if(page===9&&k==='SAVE'){
            if(!probe.start(subs.Provisioning1,model.view(now,1),reader.result,batch.result,journal.rows))show('Повторная проверка через 10 секунд');
            else profilePage=0;
            render(true);return;
        }
        if(page===9&&k==='LINE'){
            const n=(probe.result.mccs||[]).length;
            if(n>12)profilePage=(profilePage+1)%Math.ceil(n/12);
            else show('«Линия» листает длинный список стран');
            render(true);return;
        }
        if(page===11&&k==='LINE'){
            show('Пока нет записей SMS для просмотра');render(true);return;
        }
        if(page===12&&k==='LINE'){
            const n=require('./registration').analyze(v,batch.result,journal.rows).russia.networks.length;
            if(n>5)profilePage=(profilePage+1)%Math.ceil(n/5);
            else show('«Линия» листает список, если сетей больше пяти');
            render(true);return;
        }
        if(page===10&&k==='LINE'){
            const n=((batch.result.network||{}).records||[]).length;
            if(n>1)profilePage=(profilePage+1)%n;
            else show('Нет других записей 03178A');
            render(true);return;
        }
        if((page===7||page===8||page===10||page===12)&&k==='SAVE'){
            if(page===10||page===12)profilePage=0;
            if(!(page===7?reader:batch).start())show('Между запросами нужно подождать 10 секунд');
            render(true);return;
        }
        if(page>=7&&k==='REMOVE'){
            show('Для удаления снимка откройте «Сравнение»');render(true);return;
        }
        if(k==='QR'&&(reader.job||batch.running||probe.job||inbox.job)){
            show('Дождитесь завершения проверки');render(true);return;
        }
        if(k==='QR'){
            if(page===5&&(share.status==='ready'||share.status==='starting')){
                stopShare();page=0;
            }else{page=5;freeze(v,now);}
            render(true);return;
        }
        if(k==='PAGE'){
            if(page===5){stopShare();page=0;}
            else {if(page===7)reader.cancel();if(page===8||page===10||page===12)batch.cancel();if(page===9)probe.cancel();if(page===11)inbox.cancel();page=page===4?6:page===12?0:page+1;}
            profilePage=0;
        }else if(page===5){
            if(k==='SAVE'){freeze(v,now);}
            else {stopShare();page=0;}
            render(true);return;
        }
        if(page===4&&k==='REMOVE'){
            if(!journal.rows.length)show('Журнал пуст');
            else if(!confirm){pending=k;deadline=now+5500;show('Ещё раз «Удалить» для очистки журнала');}
            else {
                try{journal.clear();show('Журнал очищен');}
                catch(e){show('Ошибка очистки журнала');}
            }
            render(true);return;
        }
        if(page===8&&k==='LINE'){
            const pages=V.faultPages(batch.result);
            if(pages>1)profilePage=(profilePage+1)%pages;
            else show('На этом экране «Линия» листает список ошибок');
            render(true);return;
        }
        if(k==='LINE'&&page===6&&v.esim.selector.count>4){
            profilePage=(profilePage+1)%Math.ceil(v.esim.selector.count/4);
            render(true);return;
        }
        if(k==='LINE'){
            chosen=(chosen+1)%3;
            show(chosen?'Выбрана линия '+chosen:'Автовыбор по полноте данных');
        }
        if(k==='SAVE'||k==='REMOVE'){
            if(k==='SAVE'&&!v.fields)show('Нет свежих данных для снимка');
            else if(k==='REMOVE'&&!saved)show('Снимка ещё нет');
            else if(saved&&!confirm){
                pending=k;deadline=now+5500;
                show(k==='SAVE'?'Нажмите «Снимок» ещё раз для замены':'Нажмите «Удалить» ещё раз для подтверждения');
            }else{
                const tmp=file+'.tmp';
                try {
                    if(k==='REMOVE'){
                        if(fs.existsSync(file))fs.unlinkSync(file);
                        saved=null;show('Снимок удалён');
                    }else{
                        const b=M.snapshot(v,now);
                        fs.writeFileSync(tmp,JSON.stringify(b),{mode:384});
                        fs.renameSync(tmp,file);
                        saved=b;show('Снимок сохранён на MGU');
                    }
                }catch(e){
                    try{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}catch(ignore){}
                    show(k==='SAVE'?'Не удалось сохранить снимок':'Не удалось удалить снимок');
                }
            }
        }
        render(true);
    }
    function refresh(){
        if(!visible)return;
        Object.keys(subs).forEach(k=>{try{if(subs[k].refresh)subs[k].refresh();}catch(e){health[k]='failed';}});
    }
    function connect(){
        init=true;
        model.list.forEach(s=>{
            const cb={};
            s.fields.forEach(f=>{cb[f]=val=>{
                if(!visible)return;
                const now=Date.now();
                delete health[s.key+'#'+f];
                model.put(s,f,val,now);
                sample(now);
                health[s.key]='ok';dirty=true;
            };});
            const opts={active:()=>visible,readError:f=>{
                if(!visible)return;
                if(f==='profiles'||s.name==='EsimProxy'||f==='nadInfo'){
                    health[s.key+'#'+f]='error';dirty=true;
                }
            },availability:a=>{
                health[s.key]=a?'ready':'offline';
                if(!a){model.drop(s);s.fields.forEach(f=>delete health[s.key+'#'+f]);}
                dirty=true;
            }};
            Promise.resolve().then(()=>ctx.signals.watch(s.iface,s.instance,cb,ctx.log,opts)).then(h=>{
                if(!h||h.error){health[s.key]='failed';dirty=true;return;}
                subs[s.key]=h;
                if(!visible&&h.invalidate)h.invalidate();
            }).catch(()=>{health[s.key]='failed';dirty=true;});
        });
    }
    function toggle(on){
        if(visible===on)return;
        if(!on){
            sample(Date.now());journal.flush(Date.now(),true);
            stopShare();reader.reset();batch.reset();probe.reset();inbox.reset();if(page===5)page=0;
        }
        visible=on;pending='';note='';model.reset();journal.reset();profilePage=0;
        Object.keys(health).forEach(k=>{if(k.indexOf('#')>=0)delete health[k];});
        if(on){
            render(true);
            if(!init)connect();else refresh();
            beat=setInterval(()=>render(false),500);
            poll=setInterval(refresh,15000);
        }else{
            clearInterval(beat);clearInterval(poll);
            Object.keys(subs).forEach(k=>{if(subs[k].invalidate)subs[k].invalidate();});
        }
    }
    ['PAGE','QR','LINE','SAVE','REMOVE'].forEach(k=>ui.onClick(k,()=>click(k)));
    ui.onVisible((name,on)=>{if(name==='MAIN')toggle(!!on);});
    if(ctx.onLayout)ctx.onLayout(()=>render(true));
    if(ui.isVisible('MAIN'))toggle(true);
    return {state:state,refresh:refresh};
}
module.exports={start,readSaved};
