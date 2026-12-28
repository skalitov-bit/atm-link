'use strict';
// A single in-memory snapshot. Only the OAP app handles the report and HTTP.
const hotspot=require('./share-network');
function page(count,p,hasZip,statusOnly,privateData){
    if(statusOnly)return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
        '<title>ATM Link · STATUS_LESEN</title><style>body{background:#071423;color:white;font:18px/1.5 system-ui;margin:9vh auto;max-width:31em;padding:22px}a{display:block;color:#071423;background:#52d9ff;padding:14px;text-decoration:none;border-radius:12px;text-align:center}strong{color:#ffbe68}</style>'+
        '<h1>ATM2 · STATUS_LESEN</h1><p>D0D3 · D0CE · D26E · D25F · D035</p><p>'+
        (privateData?'<strong>Личный файл с полными ответами UDS. Может содержать IP, VIN, IMEI, IMSI и номера SIM. Не публикуйте файл.</strong>':'Личные идентификаторы и полные положительные ответы скрыты.')+
        '</p><a download href="report.json">Скачать JSON</a><p>Запросы выполнены через MGU. Статусы и поля расшифрованы ATM Link. После загрузки закройте QR.</p></html>';
    const warning=privateData?'<p><strong>Личный отчёт без маскировки. В файле могут быть VIN, данные SIM и служебные адреса. Не публикуйте файл или QR.</strong></p>':'';
    const summary=p?'<p>Provisioning · '+p.knownReceived+' из '+p.known+' известных разделов. Разделов с открытыми значениями — '+p.usable+'. Скрыто полей — '+p.redacted+'.</p>'+
        (hasZip?'<a download href="report.zip">Скачать отчёт ZIP</a><p>В service-channel.json собраны проверка APN и замеры трафика BMW. В pdp-apn.json собраны данные D035, E405 и MGU с указанием источников. В last-connection.json находятся показания ATM2 D035. В internet.json собраны проверки связи MGU. В route-captures.json находятся автоматические замеры при смене DAS/OTA. В modem.json доступны параметры подключения, повторное чтение маршрутов и сравнение замеров. В connectivity.json собрана диагностика связи BMW. В backend-diagnostics.json доступны статусы NECEMA и HTTP, проверки IPv4 и IPv6, сравнение маршрутов и журнал DAS/OTA. В mgu-provisioning.json находятся ответы по форматам, режим OTA и доступность сервиса. В atm-provisioning.json — данные ATM2. XML и JSON разделов получены через MGU. Исходных файлов OTA и DAS блока ATM2 в архиве нет.</p>':'<p>Ошибка создания ZIP. Диагностика доступна отдельно.</p>'):'';

    return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
      '<title>ATM Link · Диагностика</title><style>body{background:#071423;color:white;font:18px/1.5 system-ui;margin:10vh auto;max-width:28em;padding:24px}b{color:#52d9ff}a{display:block;color:#071423;background:#52d9ff;padding:16px;border-radius:12px;text-align:center;text-decoration:none;font-weight:bold}p{color:#bfd1e7}</style>'+
      '<b>ATM LINK &nbsp; / &nbsp; 1.29.0</b><h1>Отчёт о связи</h1><p>Сверка SIM в разделе simEvidence, показания сети и eSIM на момент сбора, сохранённый снимок и журнал. Записей в журнале — '+count+'.</p>'+
      warning+summary+'<a download href="report.json">Скачать диагностику JSON</a><p>В отчёте есть время и коды сетей. Передавайте файл только тем, кому доверяете. Оставьте экран QR открытым до завершения загрузки.</p></html>';
}
// Build the files locally. No hotspot, server, lease or URL exists at this stage.
function prepare(report,docs){
    let body,archive=null,summary=null;
    body=JSON.stringify(report,null,2)+'\n';
    const limit=report.privateData?3145728:262144;
    if(Buffer.byteLength(body)>limit)body=JSON.stringify(report)+'\n';
    if(Buffer.byteLength(body)>limit)return {error:'size'};
    if(report.provisioning){
        summary=report.provisioning;
        if(docs)try{
            const files={'diagnostics.json':body,
                'provisioning.xml':docs.xml,'provisioning.json':docs.json,
                'provisioning-status.json':JSON.stringify(summary,null,2)+'\n'};
            if(report.connectivity&&report.connectivity.backendDiagnostics)
                files['backend-diagnostics.json']=JSON.stringify(report.connectivity.backendDiagnostics,null,2)+'\n';
            if(report.connectivity&&report.connectivity.backendDiagnostics&&report.connectivity.backendDiagnostics.timeline)
                files['provisioning-timeline.json']=JSON.stringify(report.connectivity.backendDiagnostics.timeline,null,2)+'\n';
            if(report.connectivity&&report.connectivity.backendDiagnostics&&report.connectivity.backendDiagnostics.modem)
                files['modem.json']=JSON.stringify(report.connectivity.backendDiagnostics.modem,null,2)+'\n';
            const history=report.connectivity&&report.connectivity.backendDiagnostics&&report.connectivity.backendDiagnostics.timeline;
            if(history&&history.routeCaptures)files['route-captures.json']=JSON.stringify(history.routeCaptures,null,2)+'\n';
            if(report.connectivity&&report.connectivity.serviceChannel)files['service-channel.json']=JSON.stringify(report.connectivity.serviceChannel,null,2)+'\n';
            if(report.connectivity&&report.connectivity.pdp)files['pdp-apn.json']=JSON.stringify(report.connectivity.pdp,null,2)+'\n';
            if(report.connectivity&&report.connectivity.lastConnection)files['last-connection.json']=JSON.stringify(report.connectivity.lastConnection,null,2)+'\n';
            if(report.connectivity&&report.connectivity.internet)files['internet.json']=JSON.stringify(report.connectivity.internet,null,2)+'\n';
            if(report.connectivity)files['connectivity.json']=JSON.stringify(report.connectivity,null,2)+'\n';
            if(report.statusLesen)files['status-lesen.json']=JSON.stringify(report.statusLesen,null,2)+'\n';
            if(docs.details)files['mgu-provisioning.json']=docs.details;
            if(report.atmProvisioning)files['atm-provisioning.json']=JSON.stringify(report.atmProvisioning,null,2)+'\n';
            if(report.provisioningUpdate)files['provisioning-update.json']=JSON.stringify(report.provisioningUpdate,null,2)+'\n';
            if(report.provisioningUpdate&&report.provisioningUpdate.history)
                files['ota-requests.json']=JSON.stringify(report.provisioningUpdate.history,null,2)+'\n';
            archive=require('./archive').zip(files);
        }catch(e){archive=null;}
    }
    return {body,archive,summary,privateData:!!report.privateData,bytes:archive?archive.length:Buffer.byteLength(body)};
}
class Share{
    constructor(options){
        this.opts=options||{};this.epoch=0;this.clients=new Set();this.close();
    }
    close(state){
        this.epoch++;clearInterval(this.timer);
        this.url=null;this.body=null;this.archive=null;this.summary=null;this.status=state||'offline';this.expires=0;
        if(this.pending)this.pending.destroy();
        this.pending=null;
        if(this.lease)this.lease.destroy();
        this.lease=null;
        if(this.server){try{this.server.close();}catch(e){}}
        this.server=null;this.clients.forEach(s=>s.destroy());this.clients.clear();
    }
    async open(report,docs,prepared){
        this.close('starting');
        const id=this.epoch,o=this.opts,selected=o.network||hotspot.selected;
        const stop=s=>{if(id===this.epoch)this.close(s);};
        try{
            this.statusOnly=!!report.statusOnly;this.privateData=!!(report.privateData||prepared&&prepared.privateData);
            const n=selected();
            if(!n)return stop('wifi');
            const token=require('crypto').randomBytes(16).toString('hex');
            const payload=prepared||prepare(report,docs);
            if(payload.error)return stop(payload.error);
            this.body=payload.body;this.archive=payload.archive;this.summary=payload.summary;
            this.count=report.history.length;this.downloads=0;
            this.filename=(report.statusOnly?(report.privateData?'ATM-Link-PRIVATE-':'ATM-Link-STATUS-'):this.privateData?'ATM-Link-PRIVATE-diagnostics-':'ATM-Link-diagnostics-')+report.utc.replace(/[^0-9TZ]/g,'-')+'.json';
            const server=this.server=require('http').createServer((req,res)=>this.respond(req,res));
            server.timeout=12000;server.maxConnections=4;server.maxHeadersCount=32;
            server.on('connection',s=>{this.clients.add(s);s.on('close',()=>this.clients.delete(s));});
            server.on('clientError',(e,s)=>s.destroy());
            server.on('error',e=>stop(e.code==='EADDRINUSE'?'busy':'helper'));
            server.listen(o.port===undefined?hotspot.PORT:o.port,n.address,async()=>{
                if(this.epoch!==id){server.close();return;}
                try{
                    const lease=await (o.lease||hotspot.start)(n.address,socket=>{this.pending=socket;});
                    if(id!==this.epoch){lease.destroy();return;}
                    this.pending=null;this.lease=lease;
                    lease.on('error',()=>stop('helper'));lease.on('close',()=>stop(this.expires&&Date.now()+1500>=this.expires?'expired':'helper'));
                    if(lease.destroyed)return stop('helper');
                    const same=()=>{const a=selected();return a&&a.iface===n.iface&&a.address===n.address;};
                    if(!same())return stop('wifi');
                    this.host=n.address+':'+server.address().port;this.prefix='/r/'+token+'/';
                    this.url='http://'+this.host+this.prefix;this.status='ready';
                    this.expires=Date.now()+(o.ttl||(this.privateData?120000:600000));
                    this.timer=setInterval(()=>{
                        if(Date.now()>=this.expires)return stop('expired');
                        try{if(!same())stop('wifi');}catch(e){stop('wifi');}
                    },o.poll||1000);
                }catch(e){stop('helper');}
            });
        }catch(e){stop('helper');}
    }
    respond(req,res){
        const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Connection':'close',
            'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"};
        function send(code,type,b){
            res.writeHead(code,Object.assign(headers,{'Content-Type':type==='application/zip'?type:type+'; charset=utf-8','Content-Length':Buffer.byteLength(b)}));
            res.end(req.method==='HEAD'?undefined:b);
        }
        if(!this.url||Date.now()>=this.expires||req.headers.host!==this.host)return send(404,'text/plain','Unavailable');
        if(req.method!=='GET'&&req.method!=='HEAD')return send(405,'text/plain','Read only');
        if(req.url===this.prefix)return send(200,'text/html',page(this.count,this.summary,!!this.archive,this.statusOnly,this.privateData));
        const zipped=this.archive&&req.url===this.prefix+'report.zip';
        if(!zipped&&req.url!==this.prefix+'report.json')return send(404,'text/plain','Unavailable');
        headers['Content-Disposition']='attachment; filename="'+(zipped?this.filename.slice(0,-5)+'.zip':this.filename)+'"';
        if(req.method==='GET')res.once('finish',()=>{this.downloads++;});
        if(zipped)return send(200,'application/zip',this.archive);
        send(200,'application/json',this.body);
    }
}
module.exports={Share,prepare};
