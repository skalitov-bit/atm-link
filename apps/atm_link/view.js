'use strict';
const M=require('./model');
const C={base:'#070f1c',panel:'#101f32',stripe:'#13263d',line:'#273b53',white:'#f6faff',soft:'#b6c8de',
    muted:'#8ca6c2',cyan:'#52d9ff',good:'#54dfb4',warn:'#ffbe68',bad:'#ff847f',neutral:'#b4cbe0'};
function text(g,s,x,y,w,z,col,align){
    const o={font:'bold',align:align||'left',literal:true};
    s=String(s);
    const sz=Math.max(21,Math.min(z,Math.floor(z*w/Math.max(1,g.textWidth(s,z,o)))));
    if(g.textWidth(s,sz,o)>w){
        let t=s;
        while(t.length && g.textWidth(t+'...',sz,o)>w)t=t.slice(0,-1);
        s=t+'...';
    }
    g.text(s,x,y,sz,col,o);
}
function bars(g,x,y,h,n,active,off){
    const a=h/5;
    for(let i=0;i<5;i++){
        const t=h*(i+1)/5;
        g.roundRect(x+a*i*1.35,y-t,a,t,Math.min(3,a/3),i<n?active:off);
    }
}
function lineColor(k,v){
    if(!M.ok(v))return C.muted;
    switch(k){
    case 'ps':case 'cs':return v===1||v===4?C.good:v===3?C.bad:C.warn;
    case 'data':return v===2?C.good:C.warn;
    case 'sim':return v===0?C.good:C.warn;
    case 'send':case 'lsc':return v===0?C.warn:C.white;
    case 'update':return v===3?C.bad:C.white;
    default:return C.white;
    }
}
function header(g,m){
    const v=m.v, d=new Date(v.at);
    bars(g,30,51,32,5,C.cyan,C.line);
    text(g,'ATM LINK',87,50,189,34,C.white);
    g.fillRect(277,19,2,36,C.line);
    text(g,['Сводка','Сравнение','Источники'][m.page],307,50,305,34,C.white);
    for(let i=0;i<3;i++)g.roundRect(626+43*i,32,33,7,3,i===m.page?C.cyan:C.line);
    text(g,(m.chosen?'Линия ':'Авто / линия ')+v.line,1120,47,319,28,C.cyan,'right');
    text(g,v.at?'Данные  '+M.pad(d.getHours())+':'+M.pad(d.getMinutes())+':'+M.pad(d.getSeconds()):'Ожидание данных',1560,47,403,28,C.soft,'right');
}
function row(g,v,x,y,w,k,key){
    const label=M.label(v,key), wd=Math.min(w*0.68,g.textWidth(label,30,{font:'bold',literal:true})+6);
    text(g,k,x,y,w-wd-14,27,C.soft);
    text(g,label,x+w,y,wd,30,lineColor(key,v[key]),'right');
}
function outline(g,x,width,name,tag){
    g.roundRect(x,80,width,300,18,C.panel);
    text(g,name,x+25,124,width-125,28,C.cyan);
    text(g,tag,x+width-24,124,89,24,C.muted,'right');
    g.fillRect(x+25,143,width-50,2,C.line);
}
function summary(g,m){
    const v=m.v, x=30;
    outline(g,x,493,'Оператор','SIM');
    text(g,v.operator||v.code||'Нет данных',x+25,200,325,42,v.operator||v.code?C.white:C.muted);
    bars(g,409,199,46,M.ok(v.rssi)?Math.ceil(v.rssi*5/31):0,C.cyan,'#30445c');
    row(g,v,x+25,252,441,'Код сети','code');
    row(g,v,x+25,301,441,'Сигнал','rssi');
    row(g,v,x+25,350,441,'Карта','sim');
    outline(g,543,493,'Канал данных','MGU');
    text(g,M.label(v,'data'),568,200,440,41,lineColor('data',v.data));
    row(g,v,568,252,440,'Голос','cs');
    row(g,v,568,301,440,'Данные','ps');
    row(g,v,568,350,440,'Технология','rat');
    outline(g,1056,514,'ConnectedDrive','LSC');
    text(g,M.label(v,'profile'),1081,200,225,42,M.ok(v.profile)?C.white:C.muted);
    text(g,M.label(v,'date'),1545,197,225,30,C.soft,'right');
    row(g,v,1081,252,464,'Обновление','update');
    row(g,v,1081,301,464,'Допуск LSC','lsc');
    row(g,v,1081,350,464,'Отправка','send');
    const verdict=M.verdict(v);
    footer(g,m,verdict[1],verdict[2],C[verdict[0]]);
}
function footer(g,m,title,sub,accent){
    g.roundRect(30,406,7,85,3,m.note?C.cyan:accent);
    text(g,m.note||title,59,441,1479,34,m.note?C.cyan:accent);
    text(g,sub,59,484,1498,27,C.soft);
}
function compare(g,m){
    const v=m.v, b=m.saved||{};
    const sets=[[['Оператор','operator'],['Код сети','code'],['Карта','sim'],['Сигнал','rssi'],['Голос','cs'],['Данные','ps']],
        [['Радиосеть','rat'],['Канал','data'],['Профиль','profile'],['Обновление','update'],['Допуск LSC','lsc'],['Отправка','send']]];
    let count=0,total=0;
    sets.forEach((items,i)=>{
        const x=30+i*782;
        g.roundRect(x,80,756,305,16,C.panel);
        text(g,'Параметр',x+20,117,185,24,C.muted);
        text(g,'Сейчас',x+470,117,245,24,C.cyan,'right');
        text(g,m.saved?M.formatDate(b.at):'Нет снимка',x+734,117,240,24,C.soft,'right');
        items.forEach((row,n)=>{
            const y=157+n*41, key=row[1], now=M.label(v,key), saved=M.label(b,key);
            const both=now!=='—'&&saved!=='—',changed=both&&now!==saved;
            if(both)total++;if(changed)count++;
            if(n%2===0)g.fillRect(x+5,y-30,746,40,C.stripe);
            if(changed)g.fillRect(x+5,y-27,5,33,C.cyan);
            text(g,row[0],x+20,y,182,25,C.soft);
            text(g,now,x+470,y,260,26,changed?C.cyan:C.white,'right');
            text(g,saved,x+734,y,253,26,C.soft,'right');
        });
    });
    footer(g,m,m.saved?'Изменилось '+count+' из '+total+' пар значений':'Сохраните первый снимок',
        m.saved?'Снимок линии '+b.line+' от '+M.formatDate(b.at)+'. Сравниваются только доступные значения.':'Кнопка «Снимок» запомнит показания для сравнения после поездки.',C.cyan);
}
function sources(g,m){
    const v=m.v;
    const items=[['Telephone1','Линия 1','Карта, регистрация, оператор, сигнал',4],['Telephone2','Линия 2','Карта, регистрация, оператор, сигнал',4],
      ['DataCommunication1','Канал данных','Состояние соединения',1],['Provisioning1','Профиль','Источник, обновление, дата',3],
      ['RemoteServices1','Last State Call','Допуск и переключатель отправки',2]];
    items.forEach((a,i)=>{
        const x=30,y=82+i*61,c=v.counts[a[0]],s=m.health[a[0]];
        g.roundRect(x,y,1540,55,9,i%2?C.panel:C.stripe);
        g.circle(x+27,y+27,7,c===a[3]?C.good:c?C.cyan:C.muted);
        text(g,a[1]+(i<2&&v.line===i+1?'  *':''),x+53,y+37,306,28,C.white);
        text(g,a[2],x+363,y+37,647,26,C.soft);
        text(g,c+' / '+a[3],x+1116,y+37,118,27,C.white,'right');
        text(g,c===a[3]?'Все поля':c?'Часть полей':s==='failed'?'Нет интерфейса':s==='offline'?'Недоступно':'Нет показаний',1537,y+37,364,27,c?C.cyan:C.muted,'right');
    });
    footer(g,m,'* Выбранная линия телефона','Кнопка «Линия» меняет источник показаний. Номер линии не определяет номер SIM.',C.cyan);
}
function draw(g,m){
    g.clear(C.base);
    header(g,m);
    [summary,compare,sources][m.page](g,m);
}
module.exports={draw,bars};
