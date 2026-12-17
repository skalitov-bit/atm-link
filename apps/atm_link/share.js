'use strict';
// Adapted from skalitov-bit/logger 0.22.x. Optional Logger Log Transfer client.
// Only an in-memory report is served. Never serve paths on disk.

const SOCKET='/dev/shm/logger-share/control.sock';
function firewall(){
 return new Promise((resolve,reject)=>{
  const socket=require('net').connect(SOCKET);let settled=false,buf='';
  const timer=setTimeout(()=>fail(new Error('Share helper did not respond')),6000);
  function fail(e){if(!settled){settled=true;clearTimeout(timer);socket.destroy();reject(e);}}
  socket.on('error',fail);socket.on('close',()=>fail(new Error('Share helper unavailable')));
  socket.on('connect',()=>socket.write('{"cmd":"open"}\n'));
  socket.on('data',b=>{
   buf+=b.toString();if(buf.length>2048)return fail(new Error('Invalid share helper response'));
   const end=buf.indexOf('\n');if(end<0||settled)return;
   let m;try{m=JSON.parse(buf.slice(0,end));}catch(e){return fail(e);}
   if(m.event!=='ready')return fail(new Error('Share helper could not open access'));
   settled=true;clearTimeout(timer);resolve(socket);
  });
 });
}

function page(count){
    return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
      '<title>ATM Link · Диагностика</title><style>body{background:#071423;color:white;font:18px/1.5 system-ui;margin:10vh auto;max-width:28em;padding:24px}b{color:#52d9ff}a{display:block;color:#071423;background:#52d9ff;padding:16px;border-radius:12px;text-align:center;text-decoration:none;font-weight:bold}p{color:#bfd1e7}</style>'+
      '<b>ATM LINK &nbsp; / &nbsp; 1.1.0</b><h1>Отчёт о связи</h1><p>Показания на момент открытия QR, сохранённый снимок и журнал. Записей в журнале — '+count+'.</p>'+
      '<a download href="ATM-Link.json">Скачать отчёт JSON</a><p>В отчёте есть время и коды сетей. Передавайте файл только тем, кому доверяете. Оставьте экран QR открытым до завершения загрузки.</p></html>';
}
class Share{
    constructor(options){
        this.opts=options||{};this.epoch=0;this.clients=new Set();this.close();
    }
    close(state){
        this.epoch++;clearInterval(this.timer);
        this.url=null;this.body=null;this.status=state||'offline';this.expires=0;
        if(this.lease)this.lease.destroy();
        this.lease=null;
        if(this.server){try{this.server.close();}catch(e){}}
        this.server=null;this.clients.forEach(s=>s.destroy());this.clients.clear();
    }
    async open(report){
        this.close('starting');
        const id=this.epoch, o=this.opts, selected=o.network||(()=>require('./share-network').selected());
        const stop=s=>{if(id===this.epoch)this.close(s);};
        try{
            const n=selected();
            if(!n||(!o.network&&!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address)))return stop('wifi');
            const token=require('crypto').randomBytes(16).toString('hex');
            const http=require('http');
            const lease=await (o.lease||firewall)();
            if(id!==this.epoch){lease.destroy();return;}
            this.lease=lease;
            lease.on('error',()=>stop('helper'));lease.on('close',()=>stop('helper'));
            this.body=JSON.stringify(report,null,2);this.count=report.history.length;this.downloads=0;
            const server=this.server=http.createServer((req,res)=>this.respond(req,res));
            server.timeout=12000;server.maxConnections=4;server.maxHeadersCount=32;
            server.on('connection',s=>{this.clients.add(s);s.on('close',()=>this.clients.delete(s));});
            server.on('clientError',(e,s)=>s.destroy());
            server.on('error',e=>stop(e.code==='EADDRINUSE'?'busy':'helper'));
            server.listen(o.port===undefined?8768:o.port,n.address,()=>{
                if(this.epoch!==id){server.close();return;}
                this.host=n.address+':'+server.address().port;this.prefix='/'+token+'/';
                this.url='http://'+this.host+this.prefix;this.status='ready';this.mode=n.mode;
                this.expires=Date.now()+300000;
                this.timer=setInterval(()=>{
                    if(Date.now()>=this.expires)return stop('expired');
                    try{const a=selected();if(!a||a.iface!==n.iface||a.address!==n.address)stop('wifi');}
                    catch(e){stop('wifi');}
                },1000);
            });
        }catch(e){stop('helper');}
    }
    respond(req,res){
        const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Connection':'close',
            'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"};
        function send(code,type,b){
            res.writeHead(code,Object.assign(headers,{'Content-Type':type+'; charset=utf-8','Content-Length':Buffer.byteLength(b)}));
            res.end(req.method==='HEAD'?undefined:b);
        }
        if(!this.url||Date.now()>=this.expires||req.headers.host!==this.host)return send(404,'text/plain','Unavailable');
        if(req.method!=='GET'&&req.method!=='HEAD')return send(405,'text/plain','Read only');
        if(req.url===this.prefix)return send(200,'text/html',page(this.count));
        if(req.url!==this.prefix+'ATM-Link.json')return send(404,'text/plain','Unavailable');
        headers['Content-Disposition']='attachment; filename="ATM-Link.json"';
        if(req.method==='GET')res.once('finish',()=>{this.downloads++;});
        send(200,'application/json',this.body);
    }
}
module.exports={Share};
