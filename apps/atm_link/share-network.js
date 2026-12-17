'use strict';
// A single private transfer to a device on the vehicle hotspot.
const SOCKET='/dev/shm/atm-link-report/control.sock';
const PORT=8472;
function selected(interfaces){
    const cards=interfaces||require('os').networkInterfaces();
    const card=(cards.wlan_bridge||[]).find(a=>!a.internal&&(a.family==='IPv4'||a.family===4)&&
        /^(\d{1,3}\.){3}\d{1,3}$/.test(a.address)&&a.address.split('.').every(x=>Number(x)<=255));
    return card?{address:card.address,iface:'wlan_bridge'}:null;
}
function start(ip,watch,create){
    return new Promise((resolve,reject)=>{
        const socket=(create||require('net').connect)(SOCKET);
        let done=false,reply='';
        const timer=setTimeout(fail,11000);
        function fail(){
            if(done)return;
            done=true;clearTimeout(timer);socket.destroy();reject(Error('Report service unavailable'));
        }
        socket.on('error',fail);socket.once('close',fail);
        socket.once('connect',()=>socket.write('REPORT/1\n'));
        socket.on('data',data=>{
            if(done)return;
            reply+=data.toString();
            if(reply.length>64)return fail();
            if(reply.indexOf('\n')<0)return;
            if(reply!=='READY '+ip+'\n')return fail();
            done=true;clearTimeout(timer);resolve(socket);
        });
        watch(socket);
    });
}
module.exports={PORT,selected,start};
