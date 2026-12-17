'use strict';
const fs=require('fs');
const path=require('path');
const M=require('./model');
const V=require('./view');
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
            }else if(!Number.isInteger(snap[k])||snap[k]<0||snap[k]>31)return null;
        }
        return snap;
    } catch(e){return null;}
}
function start(ctx) {
    const ui=ctx.ui, model=new M.Model(), file=path.join(ctx.dataDir,'atm-link-v1.json');
    const subs={},health={};
    let saved=readSaved(file),chosen=0,page=0,visible=false,init=false;
    let pending='',deadline=0,note='',noteUntil=0,dirty=true,lastRender=0,beat=null,poll=null;
    function show(s){note=s;noteUntil=Date.now()+5500;dirty=true;}
    function state(){
        const now=Date.now();
        return {v:model.view(now,chosen),page:page,saved:saved,chosen:chosen,health:health,note:now<noteUntil?note:''};
    }
    function render(force){
        if(!visible)return;
        const now=Date.now();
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
        const now=Date.now(),v=model.view(now,chosen);
        const confirm=pending===k&&now<deadline;
        pending='';note='';noteUntil=0;
        if(k==='PAGE')page=(page+1)%3;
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
                model.put(s,f,val,Date.now());
                health[s.key]='ok';dirty=true;
            };});
            const opts={active:()=>visible,availability:a=>{
                health[s.key]=a?'ready':'offline';
                if(!a)model.drop(s);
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
        visible=on;pending='';note='';model.reset();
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
    ['PAGE','LINE','SAVE','REMOVE'].forEach(k=>ui.onClick(k,()=>click(k)));
    ui.onVisible((name,on)=>{if(name==='MAIN')toggle(!!on);});
    if(ctx.onLayout)ctx.onLayout(()=>render(true));
    if(ui.isVisible('MAIN'))toggle(true);
    return {state:state,refresh:refresh};
}
module.exports={start,readSaved};
