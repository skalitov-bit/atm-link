'use strict';
// A single local client can request ten minutes on the fixed car hotspot endpoint.
// No file, JSON, shell command, address or port is accepted from the client.
const net=require('net');
const {ReportNetwork,addresses,PORT}=require('./network');
function serve(server,network,options){
    const opts=options||{},getAddress=opts.addresses||addresses;
    let active=null,stopping=false,idle;
    function cleanup(){return network.close().catch(()=>{process.exitCode=1;});}
    function standby(){
        clearTimeout(idle);
        if(!active&&!stopping&&opts.onIdle)idle=setTimeout(opts.onIdle,30000);
    }
    function end(s){
        if(active!==s)return;
        active=null;
        clearTimeout(s.limit);clearInterval(s.poll);
        s.socket.destroy();cleanup();standby();
    }
    server.on('connection',socket=>{
        if(stopping||active){socket.destroy();return;}
        clearTimeout(idle);
        const s=active={socket,buf:'',starting:false};
        s.limit=setTimeout(()=>end(s),12000);
        socket.on('error',()=>end(s));socket.once('close',()=>end(s));
        socket.on('data',async data=>{
            if(s!==active||s.starting||data.length>16)return end(s);
            s.buf+=data.toString('utf8');
            if(!'REPORT/1\n'.startsWith(s.buf))return end(s);
            if(s.buf!=='REPORT/1\n')return;
            s.starting=true;
            try{
                const ip=getAddress()[0];
                if(!ip)return end(s);
                await network.ensure(ip,PORT);
                if(s!==active)return;
                if(getAddress()[0]!==ip)return end(s);
                clearTimeout(s.limit);
                s.limit=setTimeout(()=>end(s),opts.ttl||600000);
                socket.write('READY '+ip+'\n');
                let busy=false;
                s.poll=setInterval(async()=>{
                    if(busy||s!==active)return;
                    busy=true;
                    try{
                        if(getAddress()[0]!==ip)return end(s);
                        await network.ensure(ip,PORT);
                    }catch(e){end(s);}
                    finally{busy=false;}
                },opts.poll||30000);
            }catch(e){end(s);}
        });
    });
    standby();
    return function stop(){
        stopping=true;clearTimeout(idle);
        if(active)end(active);
        if(server.listening)server.close();
        return cleanup();
    };
}
if(require.main===module){
    const network=new ReportNetwork(),server=net.createServer();
    const shutdown=()=>stop().then(()=>process.exit(process.exitCode||0));
    const stop=serve(server,network,{onIdle:shutdown});
    process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
    server.on('error',()=>{process.exitCode=1;shutdown();});
    network.close().then(()=>server.listen({fd:3})).catch(()=>{process.exitCode=1;shutdown();});
}
module.exports={serve};
