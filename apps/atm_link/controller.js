'use strict';
const B=require('./backend');
const channel=require('./service-channel');
const modem=require('./modem');
const fs=require('fs');
const path=require('path');
const M=require('./model');
const V=require('./view');
const J=require('./journal');
const {Share,prepare}=require('./share');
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
    const timeline=new (require('./timeline').Timeline)(path.join(ctx.dataDir,'atm-link-provisioning-history.json'),journal.rows);
    const share=new Share();
    const catalog=new (require('./ntrm').Catalog)(()=>{dirty=true;});
    const inbox=new (require('./inbox').Inbox)(ctx.signals,()=>{dirty=true;});
    const reader=new (require('./d26e').Reader)(ctx.signals,()=>{dirty=true;});
    const batch=new (require('./localization').Batch)(ctx.signals,()=>{dirty=true;});
    const probe=new (require('./subscription').Probe)(()=>{dirty=true;});
    const provision=new (require('./provisioning').Collector)(ctx.signals,()=>{dirty=true;},null,()=>timeline.key,()=>model.view(Date.now(),1));
    const atmProv=new (require('./atm-provisioning').Pair)(ctx.signals,()=>{dirty=true;});
    const ota=new (require('./ota').Ota)(ctx.signals,()=>subs.Provisioning1,()=>{dirty=true;},
        path.join(ctx.dataDir,'atm-link-ota-time.txt'),null,catalog);
    let staged=null,asking=false,personal=null;
    let lastConnectivity=null,lastProvision=null,frozenSim=null,report=null,qr=null,qrValue='',lastStatus='',lastCount=0;
    let routeReader=null;
    timeline.changed=()=>{dirty=true;};
    timeline.reader=dispatch=>{
        const read=routeReader||(subs.Provisioning1||{}).readRouteSnapshot;
        if(!visible||!read)return null;
        return read(()=>visible&&dispatch());
    };
    function sample(now){
        const a=model.view(now,1),b=model.view(now,2);
        if(a.home||a.counts.Telephone1||(!b.counts.Telephone2&&a.fields&&!journal.last[2]))journal.observe(a,now);
        if(b.home||b.counts.Telephone2)journal.observe(b,now);
    }
    function stopShare(keep){
        if(!keep)provision.reset();
        asking=false;share.close();report=null;qr=null;qrValue='';
    }
    function askToShare(){
        report=staged.report;page=5;profilePage=0;asking=true;dirty=true;
    }
    function openPrepared(){
        if(!staged||staged.report!==report||staged.payload.error)return;
        asking=false;qr=null;qrValue='';dirty=true;
        share.open(report,null,staged.payload);
    }
    function radioSnapshot(now){
        return [1,2].map(line=>{
            const v=model.view(now,line,health),row=J.clean(v);
            const out={line,fields:v.counts['Telephone'+line]||0};
            for(const k of ['sim','cs','ps','rat','rssi','code','home'])if(row[k]!==undefined)out[k]=row[k];
            return out;
        });
    }
    function freeze(v,now,collection,traffic,observations,log,s){
        stopShare(!!collection);sample(now);journal.flush(now,true);
        report=J.report(v,saved,journal.rows,now,reader.result,batch.result,probe.result,inbox.summary(),catalog.summary(),atmProv.result);
        if(ota.lastRequest||ota.lastCheck)report.provisioningUpdate=ota.report();
        report.downloadReadings=batch.observations.slice();
        if(atmProv.result.comparison)report.atmProvisioning=atmProv.result;
        if(collection)report.connectivity=require('./connectivity').analyze(v,atmProv.result,provision.result,batch.result,journal.rows,now);
        if(collection){report.connectivity.traffic=traffic;
            report.connectivity.backendDiagnostics=B.summary(observations,v,provision.result,journal.rows,now,report.connectivity);
            const diag=report.connectivity.backendDiagnostics;
            diag.routes.analysis=report.connectivity.routes.analysis;
            diag.routes.comparison=timeline.compare(report.connectivity.routes,v,now,traffic.after);
            timeline.flush(now,true);
            diag.timeline=timeline.summary();
            diag.modem=modem.report(log,report.connectivity,provision.result,diag.routes.comparison,diag.timeline);
            report.connectivity.lastConnection=require('./last-connection').summarize(atmProv.result,v,personal);
            report.connectivity.internet=require('./internet').summarize(diag.internetControl,report.connectivity,provision.result,personal.jobs,personal);
            report.connectivity.pdp=require('./pdp').summarize(report.connectivity,v,personal,catalog.review,report.ntrm.catalog);
            report.connectivity.serviceChannel=channel.summarize(report.connectivity,s.points,catalog.apnProbe,s.minute,s.changed);
            delete diag.internetControl;
            lastConnectivity=report.connectivity;report.statusLesen=require('./status-lesen').safeReport(reader.result,atmProv.result,report.simEvidence);lastProvision=provision.result;report.collection=collection;report.provisioning=provision.result;}
        if(collection){
            report.radioLines=radioSnapshot(now);
            let full,safe;
            try{full=personal.build(report);}catch(e){full={error:'format'};}
            personal=null;
            try{safe=prepare(report,provision.docs);}catch(e){safe={error:'format'};}
            staged={report,full,safe,payload:full};
            askToShare();
        }else{
            report.provisioningTimeline=timeline.summary();
            share.open(report);
        }
    }
    let saved=readSaved(file),chosen=0,profilePage=0,page=0,visible=false,init=false;
    let pending='',deadline=0,note='',noteUntil=0,dirty=true,lastRender=0,beat=null,poll=null;
    function show(s){note=s;noteUntil=Date.now()+5500;dirty=true;}
    // Use the existing foreground heartbeat. One reader owns the transport at
    // a time. Never start a second request from a completion callback.
    const statusApi=require('./status-lesen');
    const statusReads=new statusApi.StatusReads(ctx.signals,()=>{dirty=true;},(results,raw)=>{
        const now=Date.now(),v=model.view(now,chosen,health);
        const simEvidence=require('./sim-evidence').analyze(v,results.d26e,results,now);
        const statusLesen=statusApi.summary(results,simEvidence,raw);
        // Keep private frames only in the short-lived local download, never in the UI model.
        report={app:'ATM Link',version:'1.29.0',utc:new Date(now).toISOString(),
            history:[],simEvidence,statusOnly:true,privateData:!!raw,
            matched:statusLesen.network310170.seenIn,
            successful:Object.keys(statusLesen.jobs).filter(k=>statusLesen.jobs[k].JOB_STATUS==='POSITIVE').length};
        page=5;dirty=true;share.open(Object.assign({},report,{statusLesen}));
        render(true);
    });
    const checks=[reader,batch,probe,inbox,provision,atmProv],keys=['network','d26e','localization','subscription','mguTrace','provisioning','atmProvisioning'];
    let run=null;
    function busy(){return !!ota.job||!!statusReads.job||checks.some(c=>c.job||c.running);}
    function advance(now){
        if(!run)return;
        if(provision.job&&run.received!==provision.result.received){run.received=provision.result.received;dirty=true;}
        const s=run;
        if(s.withInternet&&s.before&&s.before.state!=='pending'&&!s.control){
            s.control=require('./internet').start(()=>model.view(Date.now(),s.line,health));
        }
        if(s.before){
            const left=s.secondsLeft;
            channel.tick(s,now,model.view(now,s.line,health),()=>require('./connectivity').sample(subs.ACM1,()=>run===s));
            if(left!==s.secondsLeft)dirty=true;
        }
        if(busy())return;
        if(!s.step){
            const v=model.view(now,chosen,health);
            const ready=v.code&&v.home&&M.ok(v.ps)&&M.ok(v.cs);
            if(!ready&&now>=s.start&&now-s.start<8000)return;
            s.line=v.line;
            s.log={events:[],omitted:0};modem.observe(s.log,v,now);
            s.observer=B.observe(ctx.signals,s.withDns);
            s.before=require('./connectivity').sample(subs.ACM1,()=>run===s);
            s.results.network=ready?'ok':'partial';
            s.step=1;
        }
        if(s.started){
            const c=checks[s.step-1];
            s.results[keys[s.step]]=(c===inbox?c.trace:c.result).state;
            s.step++;s.started=false;
        }
        if(s.step===2&&s.results.d26e==='occupied'){
            batch.result={state:'occupied'};s.results.localization='occupied';s.step++;
        }
        if(s.step===keys.length-1){
            const blocked=['occupied','timeout','transport','offline','noInterface'];
            const why=[s.results.d26e].concat(Object.keys(batch.result).map(k=>(batch.result[k]||{}).state)).find(v=>blocked.includes(v));
            if(why){atmProv.skip(why,provision.result.metadata);s.results.atmProvisioning=why;s.step++;}
        }
        if(s.step===keys.length){
            if(catalog.job||s.observer.pending()||s.before.state==='pending'||(s.control&&s.control.pending()))return;
            if(s.secondsLeft>0||s.points.some(p=>p.state==='pending'))return;
            if(!s.after)s.after=require('./connectivity').sample(subs.ACM1,()=>run===s);
            if(s.after.state==='pending')return;
            if(timeline.capture.job){
                if(s.waitCapture==null)s.waitCapture=now;
                if(now>=s.waitCapture&&now-s.waitCapture<3000)return;
            }
            const v=model.view(now,s.line,health);
            if(!v.code||!v.home||!M.ok(v.ps)||!M.ok(v.cs))s.results.network='partial';
            const ok=keys.filter(k=>s.results[k]==='ok').length;
            modem.observe(s.log,v,now);
            const observation=s.observer.close();
            if(s.control)observation.internetControl=s.control.close();
            run=null;page=5;profilePage=0;dirty=true;
            freeze(v,now,{mode:'automatic',scope:s.withDns?'maximum':'standard',dnsRequested:s.withDns,startedAt:s.start,finishedAt:now,line:s.line,
                state:ok===keys.length?'ok':'partial',ok,total:keys.length,steps:s.results},require('./connectivity').traffic(s.before,s.after),observation,s.log,s);
            return;
        }
        const c=checks[s.step-1];
        const delay=c.last!==null&&now>=c.last?Math.max(0,c.last+10000-now):0;
        s.wait=Math.ceil(delay/1000);dirty=true;
        if(delay)return;
        s.started=c===atmProv?atmProv.start(provision.result.metadata,null,true,personal):c===probe?probe.start(subs.Provisioning1,model.view(now,1),reader.result,batch.result,journal.rows):c===reader||c===provision?c.start(personal):c.start();
    }
    function cancelRun(){
        if(run&&run.control)run.control.close();
        if(run&&run.observer)run.observer.close();
        run=null;personal=null;
        catalog.cancel();checks.forEach(c=>c.cancel());
    }
    function state(){
        const now=Date.now();
        if(page===5&&report&&share.url){
            const value=share.url;
            if(value!==qrValue){
                qr=require('./kit/qr').encode(Buffer.from(value,'utf8'),{ecl:'M'});
                qrValue=value;
            }
        }
        return {now,frozenSim,prepared:!!staged&&(!staged.full.error||!staged.safe.error),lastProvision,lastConnectivity,timeline:page===19?timeline.summary():null,statusReads:statusReads.status,v:model.view(now,run&&run.line||chosen,health),collection:run,atmProvisioning:atmProv.result,page:page,profilePage:profilePage,d26e:reader.result,localization:batch.result,subscription:probe.result,inbox:inbox.summary(),ntrm:catalog.summary(),rows:journal.rows,failed:journal.failed,
               ota:ota.view(now),
               otaHistory:page===21?ota.history.report():null,
               transfer:{personal:!!(staged&&staged.report===report&&staged.payload===staged.full),qr:share.url?qr:null,report:report,status:share.status,
               confirmation:asking?{zip:!!staged.payload.archive,bytes:staged.payload.bytes,error:staged.payload.error}:null,downloads:share.downloads,
               left:Math.max(0,Math.ceil((share.expires-now)/1000))},saved:saved,chosen:chosen,health:health,note:now<noteUntil?note:''};
    }
    function render(force){
        if(!visible)return;
        const now=Date.now();
        sample(now);journal.flush(now,false);timeline.flush(now,false);
        if(run)advance(now);
        if(page===20&&ota.job){ota.tick(now);dirty=true;}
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
        if(run){
            if(k==='PAGE'){cancelRun();show('Сбор отменён');}
            render(true);return;
        }
        if(asking){
            if(k==='LINE'){
                staged.payload=staged.payload===staged.full?staged.safe:staged.full;
                dirty=true;
            }else if(k==='QR'&&!staged.payload.error)openPrepared();
            else if(k==='PAGE'){
                const ok=!staged.full.error||!staged.safe.error;
                stopShare();page=0;profilePage=0;
                if(!ok)staged=null;
                show(ok?'Доступ закрыт. «QR» вернёт готовый отчёт.':'Передача не запускалась');
            }
            render(true);return;
        }
        if(page===0&&staged&&k==='QR'){
            askToShare();render(true);return;
        }
        if(page===20){
            if(k==='PAGE'){
                ota.leave();page=21;profilePage=0;catalog.start();render(true);return;
            }
            if(k==='LINE'){ota.select();render(true);return;}
            if(k==='SAVE'){
                if(ota.result.phase==='confirm'){
                    staged=null;lastProvision=null;lastConnectivity=null;
                    ota.confirm();
                }else if(!busy()){
                    staged=null;catalog.start();refresh();ota.prepare();
                }
                render(true);return;
            }
            if(ota.job||k==='REMOVE'){
                if(ota.result.phase==='confirm')ota.leave();
                render(true);return;
            }
        }
        if(page===21){
            if(k==='PAGE'){page=1;profilePage=0;render(true);return;}
            if(k==='LINE'){
                profilePage=(profilePage+1)%Math.max(1,Math.ceil(ota.history.rows.length/4));
                render(true);return;
            }
            if(k==='SAVE'){show('Только просмотр. Для запуска откройте «Обновление OTA»');render(true);return;}
            if(k==='REMOVE'){
                if(!ota.lastRequest&&!ota.lastCheck)show('Журнал OTA пуст');
                else if(!confirm){pending=k;deadline=now+5500;show('Ещё раз «Удалить» для очистки журнала OTA');}
                else{
                    ota.history.clear();ota.lastCheck=null;ota.lastRequest=null;ota.result={phase:'idle'};
                    profilePage=0;staged=null;show('Журнал OTA очищен');
                }
                render(true);return;
            }
        }
        if(page===18){
            if(statusReads.job){
                if(k==='PAGE'){statusReads.cancel();show('Чтение отменено');}
                render(true);return;
            }
            if(k==='LINE'||k==='SAVE'||k==='QR'){
                if(busy()){show('Дождитесь текущей проверки');render(true);return;}
                if(k==='LINE'&&!confirm){
                    pending=k;deadline=now+5500;
                    show('Ещё раз «Линия» для выдачи IP, VIN, IMEI и номеров SIM по QR');
                }else{
                    stopShare();refresh();
                    if(!statusReads.start(k==='LINE'))show('Между проверками должно пройти 10 секунд');
                }
                render(true);return;
            }
            if(k==='REMOVE'){statusReads.reset();render(true);return;}
        }
        if(page===5&&report&&report.statusOnly&&k!=='REPORT'){
            stopShare();page=k==='PAGE'?0:18;profilePage=0;render(true);return;
        }
        if(page===5&&k==='LINE'&&report){
            frozenSim=report.simEvidence;
            stopShare();page=16;profilePage=0;render(true);return;
        }
        if(page===19&&k==='LINE'){
            // Keep stable subpage IDs. D035 follows the BMW connection summary.
            const order=[0,9,10,11,1,2,3,4,5,6,7,8];
            profilePage=order[(order.indexOf(profilePage)+1)%order.length];
            refresh();render(true);return;
        }
        if(page===16)frozenSim=null;
        if(page===17&&k==='LINE'){show('Разделы MGU общие для обеих линий');render(true);return;}
        if(k==='REPORT'||((page===17||page===19)&&(k==='SAVE'||k==='QR'))){
            if(busy()){show('Дождитесь текущей проверки');render(true);return;}
            const withInternet=page===19&&k==='REPORT';
            if(withInternet&&!confirm){
                pending=k;deadline=now+5500;
                show('Ещё раз «Отчёт» для TLS к Cloudflare по IPv4 и IPv6, DNS Cloudflare и BMW');
                render(true);return;
            }
            const withDns=k==='REPORT'||(page===19&&profilePage===2&&k==='SAVE');
            if(withDns&&k==='SAVE'&&!confirm){
                pending=k;deadline=now+5500;
                show('Ещё раз «Снимок» для трёх проверок www.bmw.com по IPv4 и IPv6');
                render(true);return;
            }
            const minute=page===19&&profilePage===11&&k==='SAVE';
            staged=null;stopShare();lastConnectivity=null;lastProvision=null;page=0;profilePage=0;
            checks.forEach(c=>c.reset());
            catalog.start();
            personal=new (require('./personal').Personal)();
            run={withInternet,withDns,minute,points:[],start:now,step:0,results:{}};
            refresh();render(true);return;
        }
        if(page===16&&k==='SAVE'){
            refresh();show('Обновляем NAD. Для сверки всех источников нажмите «Отчёт»');render(true);return;
        }
        if(page===15&&k==='SAVE'){
            if(!atmProv.start(null,subs.Provisioning1))show('Повторная проверка через 10 секунд');
            render(true);return;
        }
        if(page===15&&k==='LINE'){
            show('Идентификаторы относятся к блокам автомобиля');render(true);return;
        }
        if((page===11||page===14)&&k==='SAVE'){
            if(page===14)catalog.start();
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
        if(page===14&&k==='LINE'){
            show('Каталог MGU общий для обеих линий');render(true);return;
        }
        if(page===11&&k==='LINE'){
            show('Пока нет записей SMS для просмотра');render(true);return;
        }
        if(page===13&&k==='LINE'){
            show('B7F314 хранится в памяти блока без номера линии');render(true);return;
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
        if((page===7||page===8||page===10||page===12||page===13)&&k==='SAVE'){
            if(page===10||page===12||page===13)profilePage=0;
            if(!(page===7?reader:batch).start())show('Между запросами нужно подождать 10 секунд');
            render(true);return;
        }
        if(page>=7&&k==='REMOVE'){
            show('Для удаления снимка откройте «Сравнение»');render(true);return;
        }
        if(k==='QR'&&(busy()||catalog.job)){
            show('Дождитесь завершения проверки');render(true);return;
        }
        if(k==='QR'){
            if(page===5&&(share.status==='ready'||share.status==='starting')){
                stopShare();page=0;
            }else if(page===5&&report&&report.collection){
                // Retry a failed Wi-Fi transfer with the same diagnostic results.
                openPrepared();
            }else{page=5;freeze(v,now);}
            render(true);return;
        }
        if(k==='PAGE'){
            if(page===5){stopShare();page=0;}
            else {if(page===7)reader.cancel();if(page===8||page===10||page===12||page===13)batch.cancel();if(page===9)probe.cancel();if(page===11||page===14)inbox.cancel();if(page===15)atmProv.cancel();page=page===0?18:page===18?19:page===19?20:page===4?6:page===17?0:page+1;
                if(page===14)catalog.start();}
            profilePage=page===19&&lastConnectivity&&lastConnectivity.internet.requested?8:0;
        }else if(page===5){
            if(k==='SAVE'){if(report&&report.collection){openPrepared();}else freeze(v,now);}
            else {stopShare();page=0;}
            render(true);return;
        }
        if(page===4&&k==='REMOVE'){
            if(!journal.rows.length&&!batch.observations.length&&!timeline.rows.length&&!timeline.capture.rows.length&&!timeline.baseline)show('Журнал пуст');
            else if(!confirm){pending=k;deadline=now+5500;show('Ещё раз «Удалить» для очистки журнала');}
            else {
                try{journal.clear();timeline.clear();staged=null;lastConnectivity=null;batch.observations=[];show('Журнал очищен');}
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
                if(run&&run.log)modem.observe(run.log,model.view(now,run.line),now);
                if(s.name==='Provisioning'){
                    const item=M.parse(f,val);
                    timeline.observe(now,item);
                    if(item&&f==='provisioningUpdateState')ota.observe(item.update);
                    if(item)ota.changedGate(item);
                }
                sample(now);
                health[s.key]='ok';dirty=true;
            };});
            const opts={active:()=>visible,routeReader:read=>{if(s.key==='Provisioning1')routeReader=read;},readError:f=>{
                if(!visible)return;
                if(f==='profiles'||s.name==='EsimProxy'||f==='nadInfo'){
                    health[s.key+'#'+f]='error';dirty=true;
                }
            },availability:a=>{
                health[s.key]=a?'ready':'offline';
                if(!a&&s.name==='Provisioning')ota.offline();
                if(!a){if(s.name==='Provisioning'){timeline.capture.cancel('offline');timeline.reset();}model.drop(s);if(run&&run.log)modem.observe(run.log,model.view(Date.now(),run.line),Date.now());s.fields.forEach(f=>delete health[s.key+'#'+f]);}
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
            ota.leave();
            if(run)cancelRun();
            timeline.capture.cancel();
            sample(Date.now());journal.flush(Date.now(),true);timeline.flush(Date.now(),true);
            staged=null;lastConnectivity=null;lastProvision=null;statusReads.reset();stopShare();atmProv.reset();reader.reset();batch.reset();probe.reset();inbox.reset();catalog.cancel();if(page===5)page=0;
        }
        require('./sim-evidence').reset();
        frozenSim=null;visible=on;pending='';note='';model.reset();journal.reset();timeline.reset();profilePage=0;
        Object.keys(health).forEach(k=>{if(k.indexOf('#')>=0)delete health[k];});
        if(on){
            if(page===14||page===21)catalog.start();
            render(true);
            if(!init)connect();else refresh();
            beat=setInterval(()=>render(false),500);
            poll=setInterval(refresh,15000);
        }else{
            clearInterval(beat);clearInterval(poll);
            Object.keys(subs).forEach(k=>{if(subs[k].invalidate)subs[k].invalidate();});
        }
    }
    ['PAGE','REPORT','QR','LINE','SAVE','REMOVE'].forEach(k=>ui.onClick(k,()=>click(k)));
    ui.onVisible((name,on)=>{if(name==='MAIN')toggle(!!on);});
    if(ctx.onLayout)ctx.onLayout(()=>render(true));
    if(ui.isVisible('MAIN'))toggle(true);
    return {state:state,refresh:refresh};
}
module.exports={start,readSaved};
