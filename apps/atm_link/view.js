'use strict';
const M=require('./model');
const J=require('./journal');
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
    text(g,m.page===19&&m.profilePage===11?'Служебный APN':m.page===19&&m.profilePage===10?'PDP / APN':['Сводка','Сравнение','Источники','Диагностика','Журнал','Экспорт QR','eSIM','ATM2  /  D26E','Локализация','Подписка SIM','Регистрация','Входящие SMS','Сети РФ','B7F314','NTRM / REG','ID Provisioning','Сверка SIM','Разделы MGU','STATUS_LESEN','Связь с BMW','Обновление OTA','Запросы OTA'][m.page],307,50,305,34,C.white);
    const pos=m.page===5?21:m.page===18?1:m.page===19?2:m.page===20?3:m.page===21?4:m.page>5?m.page+3:m.page?m.page+4:0;
    for(let i=0;i<22;i++)g.roundRect(614+11*i,32,9,7,3,i===pos?C.cyan:C.line);
    if(m.page===21){
        text(g,'Только чтение',1130,47,251,26,C.cyan,'right');
        text(g,'Вызовов за сеанс   '+(m.otaHistory.requests.length+m.otaHistory.omitted),1560,47,392,27,C.soft,'right');
        return;
    }
    if(m.page===20){
        text(g,'На стоянке',1130,47,256,26,C.warn,'right');
        text(g,'Provisioning   /   '+m.ota.target,1560,47,380,28,C.cyan,'right');
        return;
    }
    if(m.page>=6){
        text(g,'Только чтение',1120,47,319,28,C.cyan,'right');
        text(g,m.page===19?'ATM2   /   MGU':m.page===18?'ATM2   /   UDS 22':m.page===17?'Provisioning   /   ID7':m.page===16?(m.frozenSim?'Отчёт':'Сейчас')+'   /   Линия '+(m.frozenSim||v).line:m.page===15?'ATM2   /   MGU':m.page===14?'MGU   /   ATM2':m.page===13?'ATM2   /   Память событий':m.page===12?'Линия '+v.line+'   /   MCC 250':m.page===11?'ATM2   /   SMS':m.page===10?'Линия '+v.line+'   /   ATM2':m.page===9?'MGU   /   Provisioning':m.page===8?'ATM2   /   SIM':m.page===7?'Диагностика SIM':'Профили и модем',1560,47,403,28,C.soft,'right');
        return;
    }
    if(m.page===5){
        text(g,'Отчёт от  '+J.stamp(Date.parse(m.transfer.report.utc)),1560,47,650,28,C.soft,'right');
        return;
    }
    text(g,(m.chosen?'Линия ':'Авто / линия ')+v.line,1120,47,319,28,C.cyan,'right');
    if(m.page===0){
        text(g,m.prepared?'«QR»   /   готовый отчёт':'«Отчёт»   /   все проверки и DNS',1560,47,422,26,C.soft,'right');
        return;
    }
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
      ['DataCommunication1','Канал данных','Состояние соединения, адреса IP',2],['Provisioning1','Профиль','Источник, дата, обновление, старт, тест',5],
      ['RemoteServices1','RemoteServices','LSC, F-статус, дилер, 360, поиск',6]];
    items.forEach((a,i)=>{
        const x=30,y=82+i*61,c=v.counts[a[0]],s=m.health[a[0]];
        g.roundRect(x,y,1540,55,9,i%2?C.panel:C.stripe);
        g.circle(x+27,y+27,7,c===a[3]?C.good:c?C.cyan:C.muted);
        text(g,a[1]+(i<2&&v.line===i+1?'  *':''),x+53,y+37,306,28,C.white);
        text(g,a[2],x+363,y+37,647,26,C.soft);
        text(g,c+' / '+a[3],x+1116,y+37,118,27,C.white,'right');
        text(g,c===a[3]?'Все поля':c?'Часть полей':s==='failed'?'Нет интерфейса':s==='offline'?'Недоступно':'Нет показаний',1537,y+37,364,27,c?C.cyan:C.muted,'right');
    });
    footer(g,m,'* Выбранная линия телефона','Кнопка «Линия» меняет источник показаний. Профили eSIM и модем — на экране после журнала.',C.cyan);
}
function draw(g,m){
    g.clear(C.base);
    if(m.collection){progress(g,m);return;}
    header(g,m);
    [summary,compare,sources,details,journal,exportQR,esim,atmProfiles,localization,subscription,registration,incoming,networks,simFault,registrationTrace,atmComparison,simCheck,provisioningScreen,statusScreen,connectivityScreen,otaScreen,otaHistory][m.page](g,m);
}
module.exports={draw,bars,faultPages};

// A dash means no fresh sample. Zero is a valid status, including for SIM and LSC.
function details(g,m){
    const v=m.v;
    const groups=[
      ['Сеть',['SIM','sim'],['Голос  /  CS','cs'],['Данные  /  PS','ps'],['Радиосеть','rat'],['Канал MGU','data']],
      ['Provisioning',['Профиль','profile'],['Дата','date'],['Обновление','update'],['Можно начать','startable'],['Тестовая OTA','testOTA']],
      ['RemoteServices',['Допуск LSC','lsc'],['Отправка','send'],['Дилер','dealer'],['Remote 360','r360'],['Поиск авто','finder']]
    ];
    groups.forEach((list,i)=>{
        const x=30+i*518;
        outline(g,x,504,list[0],'Код');
        list.slice(1).forEach((a,j)=>{
            const k=a[1],y=184+j*44;
            text(g,a[0],x+24,y,204,26,C.soft);
            text(g,M.label(v,k),x+403,y,178,26,lineColor(k,v[k]),'right');
            text(g,k==='date'||!M.ok(v[k])?'—':v[k],x+475,y,60,27,C.cyan,'right');
        });
    });
    footer(g,m,'LSC  /  OTD F-статус   '+M.label(v,'fStatus')+(v.lsc===0&&v.send===1?'     /     Отправка включена, допуска нет':''),
       v.ps===3?'PS = 3 означает отказ регистрации. Причину отказа модем через это поле не передаёт.':'Коды SOME/IP. Готовность к обновлению и положение переключателей не подтверждают связь с BMW.',C.cyan);
}
function journal(g,m){
    const rows=m.rows.slice(-6).reverse();
    const columns=[['Время',56,237],['Линия',308,108],['Сеть',443,145],['Радио',616,139],['Сигнал',782,146],['Голос',950,186],['Данные',1155,188],['Канал',1366,177]];
    g.roundRect(30,80,1540,306,16,C.panel);
    columns.forEach(a=>text(g,a[0],a[1],118,a[2],25,C.cyan));
    if(!rows.length)text(g,'Записи появятся при получении новых данных',64,253,1400,34,C.soft);
    rows.forEach((r,i)=>{
        const y=162+i*41;
        if(i%2===0)g.fillRect(35,y-30,1530,39,C.stripe);
        const keys=['at','line','code','rat','rssi','cs','ps','data'];
        columns.forEach((a,j)=>{
            const k=keys[j];
            text(g,j===0?J.stamp(r.at):M.label(r,k),a[1],y,a[2],25,lineColor(k,r[k]));
        });
    });
    const denied=m.rows.filter(r=>r.ps===3&&r.code).map(r=>r.code);
    const nets=Array.from(new Set(denied)).length;
    footer(g,m,m.failed?'Не удалось записать журнал на MGU':m.rows.length+' / 120 записей     /     Кодов сетей при PS = 3     '+nets,
        'Новые сверху. Весь журнал доступен через QR по Wi-Fi. Два нажатия «Удалить» очистят только журнал.',m.failed?C.warn:C.cyan);
}
function progress(g,m){
    const s=m.collection;
    const steps=[['network','Сеть и eSIM'],['d26e','Профили ATM2  /  D26E'],
        ['localization','Локализация, регистрация и ошибки ATM2'],
        ['subscription','Настройки подписки SIM'],['mguTrace','Статус трассировки MGU'],
        ['provisioning','MGU  /  53 раздела, режим OTA и доступность сервиса'],['atmProvisioning','ATM2  /  D0D3, D0CE, D25F, E405 и D035']];
    bars(g,30,51,32,5,C.cyan,C.line);
    text(g,s.minute?'Служебный APN и трафик BMW':s.withInternet?'Интернет MGU и диагностика ATM2':s.withDns?'Максимальный отчёт':'Полный отчёт',87,50,680,36,C.white);
    text(g,s.secondsLeft>0?'Замер ACM   ·   осталось '+s.secondsLeft+' с':s.step===steps.length?'Сверка каталога и счётчиков ACM':'Шаг '+(s.step+1)+' из '+steps.length,1550,50,530,32,C.cyan,'right');
    steps.forEach(([key,title],i)=>{
        const y=77+i*46,active=i===s.step,done=i<s.step,ok=s.results[key]==='ok';
        const color=active?C.cyan:done?(ok?C.good:C.warn):C.muted;
        g.roundRect(30,y,1540,42,10,active?'#193754':C.panel);
        if(active)g.roundRect(30,y,6,42,3,C.cyan);
        text(g,i+1,60,y+32,55,27,color);
        text(g,title,132,y+32,950,28,active||done?C.white:C.soft);
        const status=active?(s.wait?'Пауза  '+s.wait+' с':key==='provisioning'?'Получено  '+(s.received||0):'Чтение…'):done?(ok?'Готово':'Неполные данные'):'Ожидание';
        text(g,status,1540,y+32,420,27,color,'right');
    });
    const dns=s.observer&&s.observer.dnsProgress&&s.observer.dnsProgress();
    footer(g,m,dns&&!dns.done?'DNS www.bmw.com    ·    попытка '+dns.round+' из 3    ·    IPv4 и IPv6':'После сбора выберите, открыть ли отчёт по QR',
        'Оставьте приложение открытым. «Экран» отменит сбор. Сохранённый снимок останется на месте.',C.cyan);
}
function exportQR(g,m){
    const t=m.transfer,q=t.qr,s=t.status;
    if(t.confirmation)return shareQuestion(g,m);
    if(!q){
        const messages={
            starting:['Подготовка отчёта','Проверяем точку доступа и запускаем передачу.'],
            wifi:['Включите точку доступа автомобиля','Подключите телефон к Wi-Fi автомобиля. Интернет не нужен.'],
            helper:['Нет связи с ATM Link Report','Проверьте установку ATM Link Report в MGU Store и точку доступа автомобиля.'],
            expired:['Срок ссылки истёк','Предыдущая ссылка уже не действует. Нажмите «QR» для новой ссылки.'],
            size:['Не удалось создать отчёт','Превышен допустимый размер файла.'],
            busy:['Передача уже запущена','Закройте другую передачу ATM Link и повторите попытку.']
        };
        const hint=messages[s]||messages.helper;
        g.roundRect(30,85,1540,275,20,C.panel);
        text(g,t.personal?'ЛИЧНЫЙ ОТЧЁТ  /  БЕЗ МАСКИРОВКИ':t.report&&t.report.provisioning?'ПОЛНЫЙ ОТЧЁТ  /  ZIP':'ДИАГНОСТИКА  /  JSON',68,145,1420,30,C.cyan);
        text(g,hint[0],68,226,1410,49,C.white);
        text(g,hint[1],68,300,1420,32,C.soft);
        if(t.report&&t.report.statusOnly){
            footer(g,m,s==='starting'?'Дождитесь QR-кода':'Нажмите «QR», чтобы вернуться к чтению',
                'Проверьте точку доступа перед повторным сбором. Ответы не сохраняются на диске MGU.',C.warn);
            return;
        }
        footer(g,m,s==='starting'?'Дождитесь появления QR-кода':'Нажмите «QR» для повторной попытки',
            '«Линия» откроет сверку SIM и закроет доступ. «Экран» вернёт сводку.',C.cyan);
        return;
    }
    const n=Math.floor(424/(q.size+8)),side=q.size*n;
    const x=Math.floor(274-side/2),y=Math.floor(289-side/2);
    g.roundRect(60,75,428,428,12,'#ffffff');
    for(let j=0;j<q.size;j++){
        for(let i=0;i<q.size;){
            if(!q.get(i,j)){i++;continue;}
            const start=i;
            while(i<q.size&&q.get(i,j))i++;
            g.fillRect(x+start*n,y+j*n,(i-start)*n,n,'#000000');
        }
    }
    if(t.report.statusOnly){
        const r=t.report,full=r.privateData;
        text(g,full?'Личный отчёт UDS':'Статусы ATM2',546,128,994,45,full?C.warn:C.cyan);
        text(g,'Ответов 62   '+r.successful+' из 5     /     Скачано   '+t.downloads,546,179,995,30,C.white);
        const names={subscriber:'IMSI NAD',nad:'NAD',activeProfile:'D26E',d0ce:'D0CE',mgu:'MGU'};
        text(g,'310 / 170     '+(r.matched.length?r.matched.map(k=>names[k]).join('  ·  '):'Совпадений нет или данных мало'),546,229,988,30,C.soft);
        g.roundRect(544,254,1000,99,16,C.panel);
        text(g,full?'Файл может содержать VIN, IMEI и номера SIM.':'Личные идентификаторы скрыты.',568,295,950,30,full?C.warn:C.good);
        text(g,full?'Не публикуйте файл и не пересылайте QR.':'Полные ответы доступны через «Линия» на экране чтения.',568,333,950,25,C.soft);
        text(g,'Подключитесь к Wi-Fi автомобиля и скачайте JSON.',546,412,996,31,C.white);
        text(g,'Осталось '+t.left+' с.    «QR» закроет доступ и вернёт к чтению.',546,470,996,27,C.cyan);
        return;
    }
    const auto=t.report.collection;
    text(g,t.personal?'Личный отчёт без маскировки':auto?'Отчёт по Wi-Fi   ·   Полных ответов '+auto.ok+' из '+auto.total:'Полный отчёт по Wi-Fi',546,133,984,47,auto&&auto.state==='partial'?C.warn:C.white);
    text(g,'1. Подключите телефон к Wi-Fi автомобиля.',546,185,995,30,C.soft);
    const prov=t.report.provisioning;
    text(g,prov?'2. Сканируйте код и нажмите «Скачать отчёт ZIP».':'2. Сканируйте код и скачайте JSON. Для ZIP нажмите «Отчёт».',546,232,995,30,C.soft);
    g.roundRect(544,257,1000,90,16,C.panel);
    text(g,(prov?'Разделов MGU   '+prov.knownReceived+' из '+prov.known:'Записей в журнале   '+t.report.history.length)+'     /     Скачано   '+t.downloads,568,314,950,32,C.cyan);
    text(g,'Ссылка действует ещё '+Math.ceil(t.left/60)+' мин.    «QR» закроет доступ.',546,398,990,32,C.good);
    const cv=t.report.atmProvisioning;
    const status=cv&&cv.comparison?{sameField:'Совпадение в поле D0CE',different:'Различаются',prefixOnly:'Совпали 29 символов',unavailable:'Нет данных для сравнения'}[cv.comparison.current]:null;
    text(g,t.personal?'Не публикуйте файл и QR. Ссылка доступна в сети автомобиля.':status?'ID ATM2 и MGU   /   '+status:prov?(prov.received?'В ZIP есть XML, JSON и статус каждого раздела.':'MGU не вернул разделы. В ZIP есть диагностика и статус запросов.'):'Оставьте экран открытым до завершения загрузки.',546,444,995,27,C.soft);
    text(g,prov?'«Линия» закроет QR и откроет SIM. Затем «Экран» покажет разделы MGU.':'«Линия» откроет сверку SIM и закроет доступ по QR.',546,485,995,25,C.muted);
}

function simCheck(g,m){
    const r=m.frozenSim||require('./sim-evidence').analyze(m.v,m.d26e,m.atmProvisioning,m.now);
    const c=r.codes,q=r.checks;
    const fmt=v=>v?v.slice(0,3)+' / '+v.slice(3):'—';
    const field={unsupported:'Не распознано',placeholder:'Заглушка',missing:'Пусто',unavailable:'Нет данных'};
    const active={multiple:'Несколько',none:'Нет активного',unavailable:'Нет данных'};
    const verdicts={same:'Совпадает',different:'Отличается',unavailable:'Нет данных'};
    function rowAt(x,i,k,v,color){
        const y=180+45*i;
        text(g,k,x+25,y,437,26,C.soft);
        text(g,v,x+728,y,253,27,color||C.white,'right');
    }
    function result(i,label,value){
        rowAt(810,i,label,verdicts[value],value==='same'?C.good:value==='different'?C.warn:C.muted);
    }
    outline(g,30,760,'Домашняя сеть SIM  ·  MCC / MNC','NAD');
    rowAt(30,0,'По IMSI из NAD',c.subscriber?fmt(c.subscriber):field[r.subscriberField],c.subscriber?C.cyan:C.muted);
    rowAt(30,1,'Коды модема NAD',fmt(c.nad));
    rowAt(30,2,'ATM2 · D0CE',fmt(c.d0ce));
    rowAt(30,3,'Provisioning MGU',fmt(c.mgu));
    rowAt(30,4,'Активный профиль D26E',active[r.active]||fmt(c.activeProfile));
    outline(g,810,760,'Сравнение без вывода номеров','SIM');
    result(0,'Сеть по IMSI и коды NAD',q.subscriberVsNad);
    result(1,'Сеть по IMSI и MGU',q.subscriberVsMgu);
    result(2,'IMSI · NAD и профиль D26E',q.subscriptionNadVsProfile);
    result(3,'ICCID · NAD и профиль D26E',q.cardNadVsProfile);
    result(4,'ICCID · D0CE и профиль D26E',q.cardD0ceVsProfile);
    const label={different:'Есть расхождения. Проверьте раздел simEvidence в JSON',
        identifierMatch:'Есть совпадение по идентификатору активного профиля',
        prefixOnly:'Видна домашняя сеть. Нет сверки номеров с активным профилем',
        insufficient:'Недостаточно данных для сверки с активным профилем'};
    footer(g,m,label[r.state],m.frozenSim?'Снимок из отчёта. Тип физической SIM не подтверждён. «Экран» вернёт сводку.':
        '«Отчёт» обновит все источники. NAD и D0CE могут использовать одни и те же данные ATM2.',
        r.state==='different'?C.warn:C.cyan);
}
function esim(g,m){
    const e=m.v.esim,s=e.selector,p=e.proxy,profiles=s.profiles||[];
    const states={readError:'Ошибка чтения',noValue:'Нет значений',waiting:'Нет ответа',offline:'Сервис недоступен',unavailable:'Нет интерфейса',
        stale:'Данные устарели',unknown:'Неизвестный формат',empty:'Список пуст',ok:'Есть данные',partial:'Часть данных'};
    const status=['Включён','Выключен','Нет профиля','Настройка','Ошибка связи','Подтверждение','В другом авто'];
    const locks=['Нет','Пользователь','PIN','PUK','Постоянная'];
    const yes=v=>v===true?'Вкл.':v===false?'Выкл.':'—';
    const page=(m.profilePage||0)%Math.max(1,Math.ceil(profiles.length/4));
    outline(g,30,606,'Профили cSIM',s.count===undefined?'—':s.count+' шт.');
    outline(g,656,493,'EsimProxy',p.state==='ok'?'MGU':'—');
    outline(g,1169,401,'Модем','NAD');
    if(profiles.length){
        text(g,'Профиль',55,180,132,23,C.muted);
        text(g,'Статус',201,180,167,23,C.muted);
        text(g,'Блокировка',611,180,209,23,C.muted,'right');
        profiles.slice(page*4,page*4+4).forEach((r,i)=>{
            const y=224+i*43;
            if(i%2===0)g.fillRect(40,y-30,586,40,C.stripe);
            g.circle(67,y-9,7,r.status===0?C.good:C.muted);
            text(g,'№ '+r.index,88,y,108,27,C.white);
            text(g,status[r.status]||'—',201,y,195,27,r.status===0?C.good:C.soft);
            text(g,r.locked===true?'Да':r.locked===false?'Нет':'—',611,y,196,27,r.locked?C.warn:C.white,'right');
        });
    }else{
        text(g,states[s.state],55,233,552,39,s.state==='empty'?C.cyan:C.soft);
        text(g,s.state==='empty'?'MGU вернул 0 записей cSIM.':'Число профилей неизвестно.',55,291,554,26,C.muted);
    }
    const items=[['Статус',status[p.status]],['Блокировка',locks[p.lockStatus]],
        ['Роуминг',yes(p.roamingEnabled)],['Данные',yes(p.dataEnabled)],['Телефония',yes(p.telephonyEnabled)]];
    if(p.state==='ok')items.forEach((a,i)=>{
        text(g,a[0],681,185+i*44,188,26,C.soft);
        text(g,a[1]||'—',1124,185+i*44,248,27,C.white,'right');
    });
    else text(g,states[p.state],681,246,444,35,C.soft);
    [1,2].forEach((line,i)=>{
        const r=e.modems[line],v=r.nadInfo,y=182+i*105;
        text(g,'Линия '+line,1194,y,135,24,C.muted);
        text(g,v?[v.smcc,v.smnc].filter(Boolean).join(' / ')||'—':states[r.state],1545,y,211,26,v?C.cyan:C.soft,'right');
        text(g,v?[v.vendor,v.version].filter(Boolean).join('  ')||'Версия неизвестна':'—',1194,y+43,351,26,C.white);
        if(!i)g.fillRect(1194,y+63,351,2,C.line);
    });
    const title=profiles.length>4?'Страница '+(page+1)+' из '+Math.ceil(profiles.length/4)+'    /    «Линия» листает профили':
        s.state==='partial'?'Часть статусов неизвестна    /    Подтверждено включённых    '+s.enabled.length:
        profiles.length?'Включено профилей cSIM    '+s.enabled.length:
        'SimProfileSelector    /    '+states[s.state];
    footer(g,m,title,'Список cSIM может не включать служебную SIM BMW. «Экран» откроет проверку D26E.',C.cyan);
}

function atmProfiles(g,m){
    const r=m.d26e||{state:'idle'},slots=r.slots||[],v=m.v;
    const names=['Доступен','Персонализирован','Отключён','Скрыт','Активирован'];
    const errors={idle:'Запрос не выполнялся',connecting:'Подключение к TASU',reading:'Ожидание ATM2',
        noInterface:'Нет интерфейса TASU',offline:'Сервис TASU недоступен',occupied:'Диагностика занята',
        timeout:'Время ожидания истекло',transport:'Ошибка передачи TASU',format:'Формат не распознан',
        busy:'SIM занята',unavailable:'Список недоступен',noRecords:'Нет заполненных записей',
        cancelled:'Запрос отменён',rejected:'Отказ ATM2  /  NRC 0x'+('0'+(r.nrc||0).toString(16).toUpperCase()).slice(-2)};
    g.roundRect(30,80,867,300,18,C.panel);
    text(g,'Профили ATM2',55,124,475,29,C.cyan);
    text(g,r.at?J.stamp(r.at):'D26E',872,124,354,25,C.muted,'right');
    g.fillRect(55,143,817,2,C.line);
    if(!slots.length){
        text(g,errors[r.state]||'Нет данных',55,227,810,40,C.white);
        text(g,r.state==='idle'?'На стоянке нажмите «Снимок» для чтения.':'Число установленных профилей неизвестно.',55,295,812,27,C.soft);
    }else{
        text(g,'Запись',55,183,170,24,C.muted);
        text(g,'Статус',240,183,365,24,C.muted);
        text(g,'Код',692,183,95,24,C.muted,'right');
        text(g,'MCC',872,183,145,24,C.muted,'right');
        slots.forEach((s,i)=>{
            const y=233+i*54;
            if(i%2===0)g.fillRect(40,y-35,847,50,C.stripe);
            text(g,'№ '+s.slot,55,y,150,29,C.white);
            text(g,names[s.status]||'Неизвестен',240,y,385,29,s.status===4?C.good:C.white);
            text(g,s.status===null?'—':'0'+s.status,692,y,95,27,C.cyan,'right');
            text(g,s.mcc||'—',872,y,150,27,C.white,'right');
        });
    }
    const events=J.events(m.rows.filter(x=>x.line===v.line));
    outline(g,917,653,'Связь и журнал','Лин. '+v.line);
    const list=[['Домашняя сеть',v.home||'—'],['Наблюдаемая сеть',v.code||'—'],
        ['Смены домашней сети',events.filter(e=>e.key==='home').length],
        ['Ошибки SIM',events.filter(e=>e.key==='sim'&&e.to===6).length],
        ['Сбои обновления OTA',events.filter(e=>e.key==='update'&&e.to===3).length]];
    list.forEach((a,i)=>{
        text(g,a[0],942,184+i*44,436,26,C.soft);
        text(g,a[1],1545,184+i*44,162,28,i>=2&&a[1]?C.warn:C.white,'right');
    });
    const working=r.state==='connecting'||r.state==='reading';
    footer(g,m,working?'Дождитесь ответа перед экспортом QR':slots.length?'Получены записи из кэша ATM2    /    «QR» откроет отчёт':
        '«Снимок» читает D26E один раз. Снимок для сравнения останется прежним',
        '«Экран» откроет статусы локализации SIM. Ошибка D26E не означает отсутствие SIM.',C.cyan);
}

function faultRows(r){
    const L=require('./localization'),rows=[];
    const reasons=require('./registration').reasons;
    const sua={0x1001:'SUA отключён',0x1002:'Ожидание сети',0x1003:'Ожидание MCC',
        0x1004:'Готово к отправке',0x1005:'Ожидание завершения',0x1006:'Активация закрыта',
        0x100a:'Нельзя отправить',0x100b:'Сбой отправки',0x100c:'Ожидание ответа',
        0x1120:'Ожидание',0x1130:'Парковка, поиск сети',0x1131:'Парковка, обновление',
        0x1140:'Смена, поиск сети',0x1141:'Смена, согласование',0x1148:'Смена завершена',0x1150:'Возврат',0x1160:'Внутренняя ошибка'};
    const fallback={17:'Нет сети',18:'Сбой ответа',19:'Сбой согласования',20:'Ошибка HTTP',21:'Сбой обновления',23:'Нет данных SM-SR',32:'Возврат по команде'};
    function add(label,value,name){
        rows.push({label,detail:true,name:name||'Код из записи',value:'0x'+('0000'+value.toString(16).toUpperCase()).slice(label==='E383'?-4:-2)});
    }
    for(const key of ['dtc','info']){
        const o=r[key]||{},label=key==='dtc'?'Ошибки':'Инфо';
        if(o.state!=='ok'){rows.push({label,error:o});continue;}
        if(!o.matches.length)rows.push({label,name:'Нет совпадений',value:'—'});
        for(const row of o.matches){
            const cycle=require('./b7f314').status(row,o.availability).cycle;
            const active=cycle==='failed';
            rows.push({label:row.code,name:L.faults[row.code],active,
                value:active?'В этом цикле':cycle==='notCompleted'?'Тест не готов':cycle==='inconsistent'?'Спорные биты':
                    row.status&o.availability&8?'Подтверждена':'В памяти'});
            const sub=({'03178A':'network',B7F352:'fallback',B7F353:'sua'})[row.code];
            if(!sub)continue;
            const x=r[sub]||{};
            if(!x.records){rows.push({label:'Запись',error:x});continue;}
            for(const item of x.records){
                if(item.cdReason!==undefined)add('17F0',item.cdReason,(reasons[item.cdReason]||'Код BMW')+(item.domain?' / '+item.domain:''));
                if(item.ps!==undefined)rows.push({label:'17F5',name:'Регистрация PS / CS',value:item.ps+' / '+item.cs});
                if(item.suaState!==undefined)add('E383',item.suaState,sua[item.suaState]);
                if(item.fallbackReason!==undefined)add('E382',item.fallbackReason,fallback[item.fallbackReason]);
            }
        }
    }
    return rows;
}
function faultPages(r){return Math.max(1,Math.ceil(faultRows(r).length/4));}
function localization(g,m){
    const r=m.localization||{state:'idle'};
    const states=['Неизвестно','Выполняется','Завершено','Ошибка','Не запущено','Неизвестный профиль','Ожидание парковки'];
    const errors={connecting:'Связь с TASU',reading:'Ожидание ATM2',noInterface:'Нет интерфейса',
        offline:'Нет связи с TASU',timeout:'Нет ответа',transport:'Ошибка TASU',cancelled:'Отменено',
        occupied:'Диагностика занята',format:'Неизвестный формат',unsupportedMask:'Маска недоступна',
        noRecords:'Нет полей',skipped:'Пропущено',invalid:'Нет значения (FF)'};
    function error(x){
        if(!x||!x.state)return r.state==='reading'?'В очереди':'Нет чтения';
        if(x.state==='rejected')return 'Отказ   NRC 0x'+('0'+x.nrc.toString(16).toUpperCase()).slice(-2);
        return errors[x.state]||'—';
    }
    function panel(x,width,title,info){
        g.roundRect(x,80,width,300,18,C.panel);
        text(g,title,x+24,123,width-265,29,C.cyan);
        text(g,info,x+width-24,123,210,24,C.muted,'right');
        g.fillRect(x+24,141,width-48,2,C.line);
    }
    panel(30,765,'Операции с SIM',r.at?J.stamp(r.at):'ATM2');
    [['Загрузка','A0EF',r.download],['Переключение','A0EE',r.switch]].forEach(([label,id,o],i)=>{
        const y=188+72*i,ok=o&&o.state==='ok';
        text(g,label,54,y,275,29,C.white);
        text(g,id,54,y+28,190,22,C.muted);
        text(g,ok?'0'+o.status+'   '+states[o.status]:error(o),770,y+10,418,29,
            !ok?C.soft:o.status===2?C.good:o.status===3||o.status===5?C.bad:C.white,'right');
    });
    g.fillRect(54,306,717,2,C.line);
    const dl=r.download||{}, tag=dl.nameKind;
    const marker=dl.state!=='ok'?'—':tag==='empty'?'Пусто':tag==='eraMarker'?'RUSSIA · ЭРА':
        tag==='other'?'Другое · скрыто':dl.targetMcc?'MCC '+dl.targetMcc:'Нет данных';
    text(g,'Имя в ответе A0EF',54,352,360,26,C.soft);
    text(g,marker,770,352,340,28,C.white,'right');
    const rows=faultRows(r),pages=faultPages(r);
    const page=(m.profilePage||0)%pages;
    panel(815,755,'Сеть и SIM',pages>1?'Лист '+(page+1)+' / '+pages:'Память ATM2');
    if(r.state==='idle'){
        text(g,'Ошибки и события',840,217,700,34,C.white);
        text(g,'Регистрация, загрузка, возврат профиля',840,272,700,27,C.soft);
        text(g,'Сведения из сохранённых записей ATM2',840,325,700,24,C.muted);
    }else{
        rows.slice(page*4,page*4+4).forEach((row,i)=>{
            const y=187+i*54;
            if(i%2)g.fillRect(826,y-35,732,49,C.stripe);
            text(g,row.label,840,y,129,26,row.detail?C.muted:C.cyan);
            if(row.error)text(g,error(row.error),1545,y,530,26,C.soft,'right');
            else{
                text(g,row.name,982,y,376,25,C.white);
                text(g,row.value,1545,y,178,23,row.active?C.bad:row.detail?C.cyan:C.soft,'right');
            }
        });
    }
    const waiting=r.state==='reading',idle=r.state==='idle';
    const title=idle?'На стоянке нажмите «Снимок» для проверки SIM и сети':
        waiting?'Идёт проверка ATM2. Оставайтесь на этом экране':
        ({ok:'Проверка завершена',partial:'Получена часть ответов',failed:'Нет распознанных ответов',cancelled:'Проверка отменена'}[r.state]||'Проверка')+
        (pages>1?'    /    «Линия» листает записи':'')+'    /    «QR» откроет отчёт';
    footer(g,m,title,idle?'Загрузка и переключение профилей не запускаются. Сохранённый снимок останется прежним.':
        dl.state==='ok'&&dl.status===4?'Статус 04 бывает и после сброса. По имени нельзя подтвердить загрузку профиля.':
        '«Экран» откроет проверку подписки. NRC относится к диагностическому запросу.',r.state==='ok'?C.good:idle||waiting?C.cyan:C.warn);
}

function subscription(g,m){
    const r=m.subscription||{state:'idle'},c=r.context||{},countries=r.mccs||[];
    const status={idle:'Запрос не выполнялся',reading:'Чтение настроек…',noInterface:'Нет интерфейса',
        offline:'Сервис недоступен',invalidExpression:'Путь отклонён',notReady:'Данные ещё не готовы',
        timeout:'Нет ответа',transport:'Ошибка запроса',format:'Формат не распознан',empty:'Получено пустое поле',
        conflict:'Ответы расходятся',directOnly:'Только поле mcc',cancelled:'Проверка отменена'};
    const pages=Math.max(1,Math.ceil(countries.length/12)),page=(m.profilePage||0)%pages;
    const source=['—','Нет данных','DAS','OTA'][c.source]||'—';
    outline(g,30,747,'Список MCC в настройках MGU',pages>1?(page+1)+'/'+pages:'MCC');
    outline(g,797,773,'Условия локализации',source);
    if(countries.length){
        countries.slice(page*12,page*12+12).forEach((value,i)=>{
            const x=55+i%6*118,y=158+58*Math.floor(i/6),match=value===c.observedMcc;
            g.roundRect(x,y,102,48,9,match?C.good:C.line);
            text(g,value,x+51,y+34,94,29,match?C.base:C.white,'center');
        });
    }else{
        text(g,status[r.state]||'Нет данных',55,222,690,36,C.white);
    }
    text(g,'Повторы загрузки',55,306,416,25,C.soft);
    text(g,r.retries===undefined?'—':r.retries,750,306,201,28,C.white,'right');
    text(g,'Таймер загрузки',55,352,416,25,C.soft);
    text(g,r.timer===undefined?'—':r.timer,750,352,201,28,C.white,'right');
    const voice=c.cs===10?'Только SOS':c.cs===1||c.cs===4?'Полная':c.cs===undefined?'—':'Нет регистрации';
    const rows=[['MCC сети на линии 1',c.observedMcc||'—'],
        ['MCC найден в списке',r.listMatch===undefined?'—':r.listMatch?'Да':'Нет'],
        ['Голосовая регистрация',voice],
        ['Профиль с этим MCC в D26E',c.cacheMatch===undefined?'—':c.cacheMatch?'Найден':'Не виден'],
        ['Загрузка A0EF',['Неизвестно','Выполняется','Завершена','Ошибка','Не запущена'][c.download]||'—']];
    rows.forEach(([label,value],i)=>{
        text(g,label,822,183+44*i,456,26,C.soft);
        text(g,value,1545,183+44*i,258,26,value==='Нет'||value==='Только SOS'?C.warn:C.white,'right');
    });
    let title='Состав списка неизвестен. Сохраните результат через «QR»';
    if(r.state==='idle')title='На стоянке нажмите «Снимок» для чтения настроек подписки';
    else if(r.state==='reading')title='Проверяю доступ к полям подписки. Дождитесь окончания';
    else if(r.listMatch===false)title='В ответе MGU нет MCC '+c.observedMcc+'. Условие по стране не выполнено для этого списка';
    else if(r.listMatch===true&&c.cacheMatch)title='MCC есть в списке и в D26E. Возможен пропуск повторной загрузки';
    else if(r.listMatch===true&&c.cs===10)title='MCC '+c.observedMcc+' есть в списке. Режим SOS допускает запуск, но сам его не вызывает';
    else if(r.listMatch===true)title='MCC '+c.observedMcc+' есть в списке MGU. Момент запуска по нему неизвестен';
    else if(r.state==='ok')title='Список получен. Не удалось определить MCC сети на линии 1';
    const sub=r.state==='idle'?'Для сравнения сначала прочитайте D26E и «Локализацию». Данные учитываются в течение 5 минут.':
        pages>1?'«Линия» листает страны. Список MGU может отличаться от действующего списка ATM2.':
        'Список MGU может отличаться от настроек ATM2. Прочерк означает отсутствие данных.';
    footer(g,m,title,sub,r.listMatch===false?C.warn:C.cyan);
}

function registration(g,m){
    const R=require('./registration'),N=require('./networks'),o=R.analyze(m.v,m.localization,m.rows);
    const b=o.bmw,rows=b.records,p=(m.profilePage||0)%Math.max(1,rows.length),r=rows[p],d=r&&b.decoded[p];
    const wait=b.state==='reading',denied=r&&r.reason17F0==='0x08';
    outline(g,30,747,'Сейчас   /   '+(o.plmn||'сеть неизвестна')+'  '+(N.name(o.plmn)||''),'MGU');
    outline(g,797,773,'Память ATM2   /   03178A'+(r?'   /   № '+r.record:''),r?(p+1)+'/'+rows.length:'BMW');
    function pair(x,i,k,value,color){
        const y=178+36*i;
        text(g,k,x,y,252,25,C.soft);
        text(g,value,x+693,y,431,26,color||C.white,'right');
    }
    for(const [i,k] of ['ps','cs'].entries()){
        pair(55,i,i?'Голос  /  CS':'Данные  /  PS',o[k]===undefined?'—':o[k]+' · '+o.liveLabels[k],lineColor(k,o[k]));
    }
    pair(55,2,'Кадры с отказом PS',o.psFrames?o.deniedFrames+' из '+o.psFrames:'—');
    pair(55,3,'IMS и код модема','Нет данных MGU',C.muted);
    for(const [i,code] of ['B7F314','610036'].entries()){
        const hit=(b.faults||[]).find(x=>x.code===code),ok=!wait&&b.state!=='cancelled'&&((m.localization||{}).info||{}).state==='ok';
        const note=code==='B7F314'&&o.b7f314.cycle==='notCompleted'?'Тест не завершён':hit&&hit.label;
        pair(55,4+i,'Память  /  '+code,hit?note:ok?'Нет по фильтру':'—',hit?C.warn:C.muted);
    }
    if(r){
        const network=r.plmn?[r.plmn,r.name].filter(Boolean).join('  ·  '):r.mcc||r.mnc?(r.mcc||'—')+' / '+(r.mnc||'—'):'—';
        pair(822,0,'Сеть  /  17EE, EF',network);
        pair(822,1,'Событие  /  17F0',r.reason17F0?r.reason17F0+' · '+d.reason:'—',denied?C.bad:C.cyan);
        pair(822,2,'Время  /  17F1',r.time17F1Invalid?'Дата недостоверна':r.time17F1?r.time17F1.value.replace('T','  '):'—');
        pair(822,3,'Радиосеть  /  RSSI',d.radio+'   /   '+d.signal);
        pair(822,4,'17F5  /  PS, CS',d.ps+'   /   '+d.cs);
        pair(822,5,'Метка  /  17F6, F7',r.labelConflict?'Конфликт меток':r.domain?d.domain:r.info?d.info:r.task?d.task:'Неизвестно',r.domain?C.cyan:C.warn);
    }else{
        const states={idle:'Нет снимка',reading:'Чтение ATM2…',noMatch:'Нет 03178A по фильтру',
            noSnapshot:'Нет снимка 03178A',noRecords:'Нет записей',format:'Формат неизвестен',
            rejected:'Запрос отклонён',cancelled:'Чтение отменено',timeout:'Время истекло'};
        text(g,(states[b.state]||'Данные недоступны')+(b.nrc?' · NRC '+b.nrc:''),822,224,710,34,C.white);
        text(g,wait?'Оставайтесь на экране':'«Снимок» обновит также «Сети РФ»',822,310,710,26,C.soft);
    }
    footer(g,m,r?(denied?'В памяти есть отказ регистрации. Точный код модема неизвестен':
        'Событие из памяти ATM2 могло произойти раньше текущего сеанса'):
        wait?'Дождитесь завершения диагностики':'На стоянке нажмите «Снимок» для чтения памяти ATM2',
        (rows.length>1?'«Линия» листает записи. ':'')+(o.possibleReasons?'См. «B7F314» после «Сети РФ». Значения 17F0 и 17F5 не определяют код модема.':
        '17F5 может отражать только голосовую связь. Для определения PS или CS нужна метка ATM2.'),
        denied?C.warn:C.cyan);
}

function networks(g,m){
    const a=require('./registration').analyze(m.v,m.localization,m.rows).russia;
    const count=a.networks.length,pages=Math.max(1,Math.ceil(count/5)),p=(m.profilePage||0)%pages;
    const columns=[['Сеть  /  PLMN',54,302],['Отказ PS / всего',378,235],['PS в сети',642,150],
        ['Отказ CS / всего',820,226],['Только SOS',1073,166],['ATM2  ·  PS / CS / ?',1261,284]];
    g.roundRect(30,80,1540,302,18,C.panel);
    function cell(i,y,s,c,z){
        const col=columns[i],right=i>0;
        text(g,s,col[1]+(right?col[2]:0),y,col[2],z,c,right?'right':'left');
    }
    columns.forEach((col,i)=>cell(i,120,col[0],C.cyan,25));
    g.fillRect(54,136,1490,2,C.line);
    a.networks.slice(5*p,5*p+5).forEach((row,i)=>{
        const t=row.live,s=row.stored,y=175+i*47,current=row.plmn===m.v.code;
        if(i%2||current)g.roundRect(37,y-32,1526,44,7,current?'#193754':C.stripe);
        if(current)g.roundRect(37,y-32,5,44,2,C.cyan);
        cell(0,y,row.plmn+'   '+(row.name||''),current?C.cyan:C.white,28);
        for(const [j,k] of ['ps','cs'].entries()){
            const n=t[k+'Known'],bad=t[k+'Denied'];
            cell(1+j*2,y,n?bad+' / '+n:'—',bad?C.bad:n?C.white:C.muted,28);
        }
        cell(2,y,t.psKnown?t.psRegistered:'—',t.psRegistered?C.good:C.muted,28);
        cell(4,y,t.csKnown?t.csSos:'—',t.csSos?C.warn:C.muted,28);
        cell(5,y,s.knownReasons?[s.ps,s.cs,s.unknown].join('  /  '):'—',s.ps+s.cs+s.unknown?C.warn:C.muted,28);
    });
    const current=a.networks.find(row=>row.plmn===m.v.code);
    if(current&&current.live.frames&&count<5){
        const t=current.live;
        const signal=t.minSignal===undefined?'—':(t.minSignal===t.maxSignal?t.minSignal:t.minSignal+'–'+t.maxSignal)+' / 31';
        g.fillRect(54,316,1490,2,C.line);
        text(g,current.plmn+'    ·    '+(t.radio.join(', ')||'—')+'    ·    Сигнал '+signal,54,358,945,26,C.soft);
        text(g,'Домашняя сеть   '+(a.home||'—'),1545,358,495,26,C.soft,'right');
    }
    if(!count){
        text(g,'Нет записей о сетях с MCC 250',54,228,1450,35,C.white);
        text(g,'Оставьте приложение открытым для записи показаний выбранной линии.',54,291,1450,28,C.soft);
    }
    const label=a.memory==='reading'?'Чтение ATM2…':a.memory==='idle'?'«Снимок» прочитает память ATM2':
        a.memory==='ok'?'ATM2 · отказы без кода сети — '+a.unassigned:
        a.memory==='noMatch'||a.memory==='noRecords'?'Нет записей 03178A по фильтру':'Нет данных 03178A. См. «Регистрация»';
    footer(g,m,(pages>1?'«Линия» '+(p+1)+'/'+pages+'   ·   ':'')+label,
        'Один отказ может повторяться в нескольких кадрах. Справа — отказы из памяти ATM2. «?» — область неизвестна.',C.cyan);
}

function incoming(g,m){
    const inbox=m.inbox||{},trace=inbox.mguTrace||{state:'idle'};
    const traceLabel=traceStatus(trace);
    outline(g,30,747,'Источники данных','ID7');
    function entry(i,label,value,color){
        text(g,label,55,184+54*i,357,27,C.soft);
        text(g,value,751,184+54*i,322,27,color||C.white,'right');
    }
    entry(0,'События SMS от ATM2','Нет канала',C.warn);
    entry(1,'Трассировка MGU',traceLabel||'—',trace.state==='ok'?C.cyan:C.muted);
    entry(2,'Статус SMS через IMS','Нет данных',C.muted);
    entry(3,'Текст сообщений','Недоступен',C.muted);
    outline(g,797,773,'Журнал приёма SMS','ATM2');
    text(g,'Нет данных о приёме',825,218,702,36,C.white);
    text(g,'MGU не передаёт события SMS через',825,274,690,27,C.soft);
    text(g,'проверенные интерфейсы.',825,312,690,27,C.soft);
    footer(g,m,trace.state==='reading'?'Читаю статус трассировки MGU…':'«Снимок» проверит статус трассировки MGU',
        'Состояние трассировки MGU не подтверждает приём SMS на ATM2. «QR» откроет отчёт.',C.cyan);
}

function simFault(g,m){
    const x=require('./b7f314').analyze(m.localization),hit=x.state==='stored',f=x.flags||{};
    const states={idle:'Ещё не читали',reading:'Чтение…',cancelled:'Отменено',noMatch:'Нет по фильтру',
        notRead:'Нет ответа',noInterface:'Нет интерфейса',timeout:'Время истекло',offline:'Нет связи',
        occupied:'Канал занят',unsupportedMask:'Маска недоступна',format:'Неясный формат',rejected:'Отказ диагностики'};
    const cycles={notCompleted:'Тест не завершён',failed:'Обнаружена ошибка',noFailure:'Тест без ошибки',
        unknown:'Нет данных',inconsistent:'Противоречие флагов'};
    const yes=v=>v===true?'Да':v===false?'Нет':'—';
    outline(g,30,747,'Память событий ATM2','IS');
    outline(g,797,773,'Возможные причины по коду ATM2','RIL');
    function row(i,label,value,color){
        const y=181+43*i;
        text(g,label,55,y,303,26,C.soft);
        text(g,value,752,y,380,27,color||C.white,'right');
    }
    row(0,'Запись B7F314',hit?'Есть   /   '+(x.status||'—'):states[x.state]||'Нет данных',hit?C.warn:C.soft);
    row(1,'Текущий цикл',hit?cycles[x.cycle]:'—',x.cycle==='failed'?C.bad:C.white);
    row(2,'Подтверждена',yes(f.confirmedDTC));
    row(3,'Ошибка в этом цикле',f.testFailedThisOperationCycle===false?'Не отмечена':yes(f.testFailedThisOperationCycle));
    row(4,'Код отказа модема','Нет в ответах MGU',C.muted);
    if(hit){
        x.possibleTriggers.forEach((v,i)=>{
            const y=188+53*i;
            text(g,v.domain+' '+v.code,823,y,95,28,C.cyan);
            text(g,v.meaning,930,y,615,27,C.white);
        });
        text(g,'Три варианта для прошивки '+x.referenceFirmware,823,352,715,24,C.soft);
    }else{
        text(g,x.state==='noMatch'?'B7F314 не найден по фильтру':'Нет записи для анализа',823,216,710,34,C.white);
        text(g,x.diagnosticNrc?'Диагностический NRC '+x.diagnosticNrc:'Фильтр 0x0C учитывает ожидающие',823,274,705,27,C.soft);
        if(!x.diagnosticNrc)text(g,'подтверждения и подтверждённые записи.',823,312,705,27,C.soft);
    }
    const msg={notCompleted:'Запись сохранена. Проверка этого цикла ещё не завершена',
        failed:'Ошибка была в этом цикле. Точный код неизвестен',
        noFailure:'Запись сохранена. В этом цикле тест прошёл без ошибки',
        inconsistent:'Статус проверки противоречив. Повторите чтение'};
    footer(g,m,hit?msg[x.cycle]||'Запись сохранена. Когда возникла ошибка, неизвестно':
        x.state==='reading'?'Дождитесь ответа ATM2':'«Снимок» читает память ATM2. «Отчёт» запускает все проверки',
        hit?'У B7F314 нет привязки к оператору или записи 03178A. По статусу SIM нельзя выбрать одну из трёх причин.':
        'Отсутствие записи по фильтру не подтверждает успешную регистрацию SIM.',hit?C.warn:C.cyan);
}

function otaScreen(g,m){
    const o=m.ota,r=o.result,p=r.phase,b=r.before||{},a=r.after||{},atm=o.target==='ATM2';
    const target=atm?'ATM2':'MGU',live=m.v,asking=p==='confirm';
    const status={idle:'Ожидание',checking:'Проверка…',confirm:'Подтвердите',sending:'Проверка допуска…',
        monitor:'Наблюдение',verifying:'Сверка ID…',blocked:'Нет запуска',finished:'Завершено'};
    const why={unavailable:'Сервис '+target+' не обнаружен или вызов недоступен',disabled:'MGU пока не разрешает запуск обновления',
        noStatus:'Нет достоверного статуса для проверки',active:'Уже идёт обновление или запись',noId:'Не получен исходный ID блока ATM2',
        testMode:'MGU сообщает о тестовом режиме OTA',storage:'Не удалось сохранить время запроса',
        expired:'Время подтверждения истекло',cancelled:'Запрос отменён',stillActive:'MGU всё ещё обновляется. Повторный запуск не нужен',
        timeout:'Время проверки истекло',cooldown:'После запроса нужно подождать',
        observationStopped:'Наблюдение прекращено. Запрос мог быть принят'};
    function field(x,i,k,v,c){
        const y=192+i*55;
        text(g,k,x+25,y,258,26,C.soft);
        text(g,v||'—',x+736,y,460,28,c||C.white,'right');
    }
    const change=k=>({same:'Без изменения',changed:'ID изменился',unknown:'Нет сравнения'})[k]||'—';
    const badge=k=>k==='changed'?C.cyan:C.white;
    outline(g,30,760,'Цель запроса',target);
    field(30,0,'Сервис',atm?'ProvisioningTelematicECU':'Provisioning',C.cyan);
    field(30,1,'Запуск в MGU',M.label(live,'startable'),live.startable===1?C.good:C.warn);
    field(30,2,'SMCC блока',b.smcc==='250'?'250 · ограничение ISTA по кабелю':b.smcc,b.smcc==='250'?C.warn:C.white);
    field(30,3,'Запрос OTA',r.rpc==='returned'?'Вызов завершён':r.rpc==='unknown'?'Ответ неизвестен':
        r.rpc==='calling'?'Вызов отправлен':status[p],asking||p==='blocked'?C.warn:C.white);
    outline(g,810,760,'Проверка результата','ID7');
    field(810,0,'Состояние MGU',M.label(live,'update'),live.update===3?C.bad:C.white);
    field(810,1,'ID блока ATM2',r.atmChange?change(r.atmChange):b.atm,badge(r.atmChange));
    field(810,2,'ID сервиса MGU',r.mguChange?change(r.mguChange):b.mgu,badge(r.mguChange));
    field(810,3,'Запись D0D3',({idle:'Ожидание',active:'Идёт запись',failed:'Ошибка',success:'Успешно'})[a.write||b.write]);
    let title='Выбрано обновление через '+target,sub='«Линия» меняет цель. «Снимок» проверит условия без отправки запроса.',color=C.cyan;
    if(p==='checking'||p==='sending'||p==='verifying'){
        title=status[p];sub='«Экран» завершит наблюдение. Отправленный запрос отменить нельзя.';
    }else if(asking){
        title='Запросить обновление через '+target+'?  ·  '+o.seconds+' с';color=C.warn;
        sub='BMW может изменить настройки сервисов. Для запуска снова нажмите «Снимок». «Экран» отменит запрос.';
    }else if(p==='monitor'){
        title='Ожидаем сведения об обновлении  ·  '+o.seconds+' с';
        sub='Статус MGU не подтверждает установку в ATM2. «Экран» остановит только наблюдение.';
    }else if(p==='finished'||p==='blocked'){
        title=why[r.reason]||(r.atmChange==='changed'?'ID Provisioning ATM2 изменился':
            r.atmChange==='same'?'ID ATM2 остался прежним':'Изменение ID ATM2 не подтверждено');
        color=r.atmChange==='changed'?C.cyan:C.warn;
        sub=r.sentAt?(r.terminal===3?'MGU сообщил об ошибке. ':r.terminal===4?'MGU сообщил об успехе. ':'')+
            '«Экран» откроет журнал запросов. «Отчёт» сохранит результат.':
            'Команда не отправлена. «Линия» меняет цель. «Снимок» повторит проверку.';
    }
    if(o.cooldown&&!m.note&&p!=='monitor'&&p!=='verifying')sub='До следующего запроса '+o.cooldown+' с. «Экран» откроет журнал. «Отчёт» сохранит результат.';
    footer(g,m,title,sub,color);
}
function otaHistory(g,m){
    const h=m.otaHistory,all=h.requests,pages=Math.max(1,Math.ceil(all.length/4));
    const page=(m.profilePage||0)%pages;
    const rows=all.slice().reverse().slice(4*page,4*page+4);
    const x=[55,151,407,640,956,1325],w=[90,245,225,310,358,223];
    const headings=['№','Время UTC','Цель','Ответ сервиса','Интерфейс сети','ID блока ATM2'];
    g.roundRect(30,80,1540,306,18,C.panel);
    headings.forEach((v,i)=>text(g,v,x[i],124,w[i],26,C.cyan));
    g.fillRect(55,143,1490,2,C.line);
    rows.forEach((r,i)=>{
        const net=r.interface,top=148+i*58;
        if(i%2===0)g.fillRect(33,top,1534,56,C.stripe);
        const t=new Date(r.at).toISOString();
        const fields=[r.number,t.slice(8,10)+'.'+t.slice(5,7)+'  '+t.slice(11,19),r.target,
            ({calling:'Ожидание',unknown:'Неизвестен',returned:'Получен'})[r.rpc]||'—',
            net.confirmed?net.name:'Не подтверждён',
            ({same:'Прежний',changed:'Изменился'})[r.atmChange]||'—'];
        fields.forEach((v,k)=>text(g,v,x[k],top+39,w[k],28,k===4?(net.confirmed?C.good:C.muted):
            k===3&&r.rpc==='unknown'?C.warn:k===2?C.cyan:C.white));
    });
    const check=m.ota.result;
    if(!rows.length){
        text(g,'Команды обновления ещё не отправлялись',800,244,1410,35,C.white,'center');
        text(g,check.phase==='blocked'?'Предыдущая проверка завершилась до отправки команды.':
            'Здесь появятся только вызовы из ATM Link после вашего подтверждения.',800,302,1410,28,C.soft,'center');
    }
    const reviewed=h.catalog.state==='reviewed',mixed=rows.some(r=>r.interface.reason==='contractMismatch');
    const title=mixed?'Ответ сервиса не совпал с описанием. Интерфейс не подтверждён':
        reviewed?'В этой версии ID7 ответ OTA не содержит имени интерфейса':
        rows.some(r=>r.interface.confirmed)?'Источник имени сети — прямой ответ на вызов OTA':
        'Для определения сети нужен прямой ответ сервиса OTA';
    const line=pages>1?'«Линия» · страница '+(page+1)+' из '+pages+'. ':'';
    footer(g,m,title,line+'Ответ сервиса не подтверждает загрузку. «Отчёт» добавит журнал в ZIP.',mixed?C.warn:C.cyan);
}
function atmComparison(g,m){
    const r=m.atmProvisioning||{state:'idle'},a=r.d0ce||{},s=r.d0d3||{},h=r.mgu||{};
    const status={idle:'Не запускалась',active:'Идёт запись',success:'Успешно',failed:'Ошибка',undefined:'Нет статуса'};
    const errors={skipped:'Пропущено',rejected:'Отказ',timeout:'Нет ответа',format:'Формат неизвестен',
        noInterface:'Нет интерфейса',offline:'Нет связи',occupied:'Канал занят',transport:'Ошибка связи'};
    function why(x){
        if(x.state==='rejected'&&Number.isInteger(x.nrc))return 'Отказ NRC 0x'+x.nrc.toString(16).toUpperCase();
        if(x.reason==='writeActive')return 'Идёт запись';
        return errors[x.reason]||errors[x.state]||(x.idState==='empty'?'Пусто':x.idState==='unsupportedFormat'?'Формат ID неизвестен':'—');
    }
    function pair(x,i,k,v,color){
        const y=188+54*i;
        text(g,k,x+24,y,183,26,C.soft);
        text(g,v||'—',x+735,y,544,27,color||C.white,'right');
    }
    outline(g,30,760,'ATM2'+(a.ecu?'   /   '+a.ecu+'   ·   SIM '+a.smcc+' '+a.smnc:''),'D0CE');
    pair(30,0,'ID',a.currentProvId||why(a),a.currentProvId?C.white:C.muted);
    pair(30,1,'DAS из ПО',a.dasIdMatch?'Совпал ID DAS № '+a.dasIdMatch.index:a.currentProvId?'Нет совпадения ID':'—');
    pair(30,2,'D0D3 · запись',status[s.writeState]||why(s),s.writeState==='active'||s.writeState==='failed'?C.warn:C.white);
    pair(30,3,'D0D3 · ID',s.currentProvId||why(s),s.currentProvId?C.white:C.muted);
    outline(g,810,760,'Данные сервиса MGU','ID7');
    pair(810,0,'Текущий ID',h.currentProvId);
    pair(810,1,'Блок / SIM',(h.ecu||'—')+'   /   '+(h.smcc||'—')+' '+(h.smnc||'—'));
    pair(810,2,'ID OTA',h.otaID);
    const rel={sameField:'Совпадает в поле D0CE',different:'Отличается от D0CE',prefixOnly:'Совпал префикс ID'};
    pair(810,3,'OTA и D0CE',rel[(r.comparison||{}).ota]||'—');
    const which=(r.comparison||{}).current;
    const label={sameField:'Текущие ID совпали в пределах поля D0CE',prefixOnly:'Совпали первые 29 символов. Полный ID неизвестен',
        different:'Текущие ID ATM2 и сервиса MGU различаются',unavailable:'Для сравнения нужны оба текущих ID'};
    const title=r.state==='reading'?'Чтение '+({d0ce:'D0CE',d0d3:'D0D3',mgu:'MGU'}[r.step]||'ATM2')+'…':
        s.writeState==='active'?'Чтение D0CE пропущено до окончания записи':label[which]||'Нажмите «Снимок» для чтения ID ATM2 и MGU';
    const stats=[s.tasu,a.tasu].filter(Boolean);
    const total=k=>stats.reduce((n,x)=>n+(x[k]||0),0);
    const detail=stats.length?'TASU   ·   Событий '+total('events')+'   ·   Ожиданий '+total('pending')+
        '   ·   Коротких кадров '+total('shortFrames')+'   ·   XML ATM2 не получены':
        'D0D3 показывает статус записи. Совпадение ID не подтверждает совпадение XML.';
    footer(g,m,title,detail,which==='sameField'?C.good:C.cyan);
}

function traceStatus(trace){
    const status={idle:'Ещё не проверено',reading:'Ожидание…',timeout:'Нет ответа',noInterface:'Нет интерфейса',
        cancelled:'Отменено',transport:'Ошибка связи',invalid:'Нет значения',format:'Неясный ответ',rejected:'Запрос отклонён'};
    const traceLabel=trace.state==='ok'?['Отключена','Не включена','Не включена','Включена','Есть записи'][trace.code]:status[trace.state];
    return traceLabel||'—';
}
function registrationTrace(g,m){
    const trace=(m.inbox||{}).mguTrace||{state:'idle'};
    const state=m.ntrm?m.ntrm.catalog.state:'idle',known=state==='matched';
    const labels={idle:'Ещё не проверен',checking:'Сверка…',matched:'Совпадает',different:'Отличается',
        unavailable:'Нет доступа',timeout:'Нет ответа'};
    outline(g,30,747,'Проверка интерфейсов','MGU');
    function entry(i,label,value,color){
        text(g,label,55,184+54*i,346,27,C.soft);
        text(g,value,751,184+54*i,340,27,color||C.white,'right');
    }
    entry(0,'Каталог ID7',labels[state]||'—',known?C.cyan:C.muted);
    entry(1,'Чтение NTRM / REG',known?'Канал не найден':'Не подтверждено',C.warn);
    entry(2,'Трассировка MGU',traceStatus(trace),trace.state==='ok'?C.cyan:C.muted);
    entry(3,'Причина отказа','Не получена',C.warn);
    outline(g,797,773,'Коды в журнале ATM2','DLT');
    for(const [i,code,label] of [[0,'PS 7','Запрещены услуги GPRS'],[1,'PS 8','Запрещены услуги GPRS и non-GPRS'],
        [2,'CS 2','Абонент не найден в HLR']]){
        text(g,code,823,191+i*54,106,29,C.cyan);
        text(g,label,946,191+i*54,597,27,C.soft);
    }
    text(g,'Справка по кодам. События ATM2 не прочитаны.',823,352,710,25,C.muted);
    footer(g,m,known?'В каталоге MGU нет известного способа читать события ATM2':
        state==='different'?'Каталог отличается от изученного. Нужна проверка интерфейсов':
        state==='checking'?'Проверяем каталог интерфейсов MGU…':'Сверить каталог MGU не удалось',
        '«Снимок» проверяет статус трассировки MGU. Для точного кода нужна запись отказа из ATM2.',C.warn);
}

function provisioningScreen(g,m){
    const r=m.lastProvision,d=r&&r.diagnostics, t=d&&d.trigger_service;
    const counts=d&&d.counts, sections=d&&d.formatsBySection;
    const service=d&&d.ProvisioningTelematicECU.state;
    const labels={received:'Получено',empty:'Пусто',noResponse:'Нет ответа',format:'Ошибка формата',
        limit:'Лимит',redacted:'Скрыто',conflict:'Расхождение',missing:'Нет поля',unrecognized:'Неизвестно',
        available:'Доступен',notSeen:'Не обнаружен',unknown:'Не определено',timeout:'Нет ответа',
        noConfig:'Нет описания',error:'Ошибка проверки',noRuntime:'Нет SOME/IP',notChecked:'Не проверен'};
    function row(x,i,key,val,color){
        const y=182+i*44;
        text(g,key,x+25,y,416,27,C.soft);
        text(g,val==null?'—':val,x+732,y,291,27,color||C.white,'right');
    }
    function field(x,i,k,f){
        const v=f&&f.value, flag=typeof v==='boolean';
        row(x,i,k,flag?(v?'Да':'Нет'):v!=null?v:f?labels[f.state]:null,
            f&&f.state==='conflict'?C.warn:v==null?C.muted:C.cyan);
    }
    outline(g,30,760,'Получение OTA','MGU');
    const n=counts&&counts.received;
    row(30,0,'Разделов получено',r?n+' из '+r.known:null,n?C.cyan:C.muted);
    row(30,1,'Секция prov',sections&&labels[sections.prov.state],sections&&sections.prov.state==='received'?C.good:C.muted);
    field(30,2,'ota_reception_mode',d&&d.prov.ota_reception_mode);
    row(30,3,'ProvisioningTelematicECU',labels[service],service==='available'?C.good:C.muted);
    row(30,4,'Пустых ответов',counts&&counts.empty,C.soft);
    outline(g,810,760,'Управление запуском','MGU');
    row(810,0,'Секция trigger_service',sections&&labels[sections.trigger_service.state],
        sections&&sections.trigger_service.state==='received'?C.good:C.muted);
    field(810,1,'Включено',t&&t.enabled);
    field(810,2,'Запуск разрешён',t&&t.allowed);
    field(810,3,'Режим запуска',t&&t.appStartType);
    field(810,4,'Требуется вход',t&&t.userLoginRequired);
    footer(g,m,r?'Данные MGU на '+J.stamp(r.finishedAt)+'   ·   Обновление ATM2 не запускалось':'Нажмите «Отчёт» для проверки 53 разделов MGU',
        r?'«QR» повторит сбор полного отчёта. Статус сервиса не подтверждает связь с сервером BMW.':
        'После сканирования QR нажмите «Линия», затем «Экран», чтобы вернуться к результатам.',C.cyan);
}

function statusScreen(g,m){
    const s=m.statusReads||{state:'idle',rows:{}},reading=s.state==='reading';
    const labels={ok:'Прочитано',format:'Формат неизвестен',rejected:'Отказ',skipped:'Пропущено',
        timeout:'Нет ответа',transport:'Ошибка канала',offline:'Нет связи',noInterface:'Нет интерфейса',
        busy:'Занято',occupied:'Канал занят',unavailable:'Нет данных',noRecords:'Нет записей',partial:'Частично',empty:'Пусто'};
    const rows=[['d0d3','Статус записи Provisioning'],['d0ce','Параметры Provisioning'],['d26e','Профили SIM'],['d25f','Идентификатор eUICC'],['d035','Последнее соединение ATM2']];
    for(let i=0;i<rows.length;i++){
        const key=rows[i][0],y=81+61*i,done=s.rows[key],wait=reading&&s.key===key;
        g.roundRect(30,y,1540,56,12,wait?C.line:i%2?C.panel:C.stripe);
        text(g,'0'+(i+1),54,y+39,65,28,C.muted);
        text(g,'ID;0x'+key.toUpperCase(),144,y+39,302,31,C.cyan);
        text(g,rows[i][1],486,y+39,681,31,C.white);
        text(g,wait?'Чтение…':labels[done]||'—',1536,y+39,363,28,wait?C.cyan:done==='ok'?C.good:done?C.warn:C.muted,'right');
    }
    footer(g,m,reading?(s.privateData?'Личный отчёт с полными ответами':'Чтение пяти параметров ATM2'):
        '«Снимок» — отчёт без личных номеров. Дважды «Линия» — полный ответ.',
        reading?'«Экран» отменит сбор. После завершения откроется QR.':
        'В личном файле есть VIN, IP и номера SIM. Сначала подключите телефон к Wi-Fi автомобиля.',reading?C.cyan:C.warn);
}

function connectivityScreen(g,m){
    if(m.profilePage===11)return serviceScreen(g,m);
    if(m.profilePage===10)return pdpScreen(g,m);
    if(m.profilePage===9)return lastConnectionScreen(g,m);
    if(m.profilePage===8)return internetScreen(g,m);
    if(m.profilePage===1)return necemaScreen(g,m);
    if(m.profilePage===2)return ipScreen(g,m);
    if(m.profilePage===3)return routeScreen(g,m);
    if(m.profilePage===4)return timelineScreen(g,m);
    if(m.profilePage===7)return captureScreen(g,m);
    if(m.profilePage===6)return modemScreen(g,m);
    if(m.profilePage===5)return trafficScreen(g,m.lastConnectivity||{backend:{storedIssues:[]}},m);
    const link=require('./connectivity'),v=m.v,pair=m.atmProvisioning||{},prov=m.lastProvision||{};
    const info=link.analyze(v,pair,prov,m.localization||{},m.rows||[],m.now);
    const a=info.publicApn,r=info.routes,c=info.acm,ip=info.ipSummary;
    const none='—',yes=b=>b===true||b===1?'Да':b===false||b===0?'Нет':none;
    const count=x=>Number.isInteger(x)?String(x):none;
    function item(x,i,k,t,color){
        const y=187+52*i;
        text(g,k,x+25,y,212,26,C.soft);
        text(g,t,x+474,y,232,28,t===none?C.muted:color||C.white,'right');
    }
    outline(g,30,499,'Канал данных','MGU');
    item(30,0,'Регистрация',M.label(v,'ps'),lineColor('ps',v.ps));
    item(30,1,'Соединение',M.label(v,'data'),lineColor('data',v.data));
    item(30,2,'IP v4 / v6',ip&&ip.ipv4+ip.ipv6+ip.empty>0?ip.ipv4+' / '+ip.ipv6:none);
    const devices={BMW:'BMW',customer:'Клиент'};
    item(30,3,'ACM · '+(devices[c.device]||'?'),{connected:'Подключён',disconnected:'Отключён',noDevice:'Нет устройства',ecall:'eCall',unknown:'Неизвестно'}[c.connection]||none,
         c.connection==='connected'?C.good:C.warn);
    outline(g,550,499,'Публичный APN','E405');
    const apn=link.displayName(pair.e405)||{inactive:'Неактивен',empty:'Пусто',hidden:'Скрыто'}[a.apn]||
        (a.nrc!=null?'NRC '+a.nrc.toString(16).toUpperCase():
        {timeout:'Нет ответа',format:'Формат неизвестен',occupied:'Канал занят',skipped:'Пропущено',notRead:none}[a.state]||'Недоступно');
    item(550,0,'Имя APN',apn,C.cyan);
    item(550,1,'Публичный IP',{ipv4:'IPv4',ipv6:'IPv6',empty:'Не указан'}[a.ip]||none);
    item(550,2,'Служебный APN','Нет данных',C.muted);
    item(550,3,'MGU · net / net6',r.net==null&&r.net6==null?none:count(r.net)+' / '+count(r.net6),r.disagreement?C.warn:C.white);
    outline(g,1070,500,'Сервисы BMW','ID7');
    item(1070,0,'Сертификаты',yes(v.backendCerts),v.backendCerts===false?C.warn:C.white);
    item(1070,1,'Обновление',M.label(v,'update'),lineColor('update',v.update));
    item(1070,2,'Можно начать',yes(v.startable));
    item(1070,3,'Отправка LSC',M.label(v,'send'));
    const title={registrationDenied:'Сеть отклонила регистрацию данных',dataDisconnected:'Канал данных отключён',
        bmwChannelDisconnected:'ACM сообщает об отключении канала BMW',noValidCertificatesReported:'MGU не подтверждает наличие действующих сертификатов',
        updateFailed:'MGU сообщает об ошибке обновления сервисов',updating:'MGU обновляет сервисы',
        updateSuccessReported:'MGU сообщает об успешном обновлении',dataOnly:'Канал подключён. Связь с My BMW пока не подтверждена.'};
    footer(g,m,title[info.check]||'Доступность My BMW пока неизвестна',
        'Дважды «Отчёт» — TLS и DNS Cloudflare, DNS BMW. «Линия» откроет D035.',
        ['registrationDenied','dataDisconnected','bmwChannelDisconnected','noValidCertificatesReported','updateFailed'].includes(info.check)?C.warn:C.cyan);
}

function trafficScreen(g,d,m){
    const t=d.traffic||{},first=t.before||{},last=t.after||{},back=d.backend;
    const duration=last.at>=first.at?Math.round((last.at-first.at)/1000)+' с':'—';
    outline(g,30,747,'Трафик ACM за время сбора',duration);
    outline(g,797,773,'Память ошибок ATM2','03178A');
    const bytes=n=>n>=1048576?(n/1048576).toFixed(1)+' МиБ':n>=1024?(n/1024).toFixed(1)+' КиБ':n+' Б';
    text(g,'Канал',56,191,181,26,C.soft);
    text(g,'Получено',502,191,222,26,C.soft,'right');
    text(g,'Отправлено',748,191,233,26,C.soft,'right');
    ['bmw','customer'].forEach((key,i)=>{
        const x=t[key],y=253+i*68;
        text(g,i?'Клиент':'BMW',56,y,190,32,C.white);
        if(!x||x.state!=='difference'){
            text(g,x?'Счётчики несопоставимы':'Нет двух замеров',748,y,453,27,C.muted,'right');return;
        }
        text(g,bytes(x.receivedBytes),502,y,222,33,x.receivedBytes?C.cyan:C.soft,'right');
        text(g,bytes(x.sentBytes),748,y,233,33,x.sentBytes?C.cyan:C.soft,'right');
    });
    const mem=back.storedIssues;
    const labels={2:'Канал данных',3:'HTTP',4:'Ответ сервера',7:'Сертификат SSL',13:'Запрет или сбой услуги',14:'Шифрование',15:'Декодирование',16:'Передача IP'};
    if(!mem.length)text(g,back.snapshotRead==='ok'?'Нет записей HTTP, SSL или передачи данных':back.snapshotReason==='noMatchingDtc'?'В списке ошибок нет 03178A':'Нет данных об ошибках соединения',823,202,712,29,C.soft);
    mem.slice(-3).forEach((x,i)=>{
        const y=197+53*i;
        text(g,labels[x.code]||'Другая ошибка',823,y,368,27,C.white);
        text(g,x.ecuTime?x.ecuTime.replace('T',' '):'Нет даты',1541,y,318,27,C.warn,'right');
    });
    text(g,'Время блока. Записи могут быть старыми.',823,355,704,25,C.muted);
    footer(g,m,(d.at?'Отчёт от '+J.stamp(d.at):'Сначала нажмите «Отчёт»')+'    ·    «Линия» откроет параметры модема',
        'Счётчики относятся ко всему каналу. Любой трафик BMW ещё не подтверждает доставку в My BMW.',C.cyan);
}

function backendPanel(g,x,w,title,tag,items){
    outline(g,x,w,title,tag);
    items.forEach(([key,value,color],i)=>{
        const y=182+i*43;
        text(g,key,x+25,y,361,26,C.soft);
        text(g,value==null?'—':String(value),x+w-24,y,w-418,27,value==null?C.muted:color||C.white,'right');
    });
}
function serviceScreen(g,m){
    const s=(m.lastConnectivity||{}).serviceChannel||{},t=s.traffic||{},p=s.getAccessPointName||{},a=s.apn||{};
    const names={absent:'В каталоге нет',nameSeen:'Есть имя метода',serviceSeen:'Есть имя сервиса',
        noNameSeen:'Имя не найдено',incomplete:'Проверено частично',unverified:'Не проверено'};
    const labels={both:'Приём и передача',txOnly:'Только отправка',rxOnly:'Только приём',idle:'Без изменений',
        networkChanged:'Смена сети',notComparable:'Несопоставимо',partial:'Есть пропуски',missing:'Нет пары замеров'};
    const colors={both:C.good,txOnly:C.warn,rxOnly:C.warn,idle:C.soft,partial:C.warn,networkChanged:C.warn,notComparable:C.warn};
    function bytes(n){return !Number.isSafeInteger(n)?null:n>=1048576?(n/1048576).toFixed(2)+' МиБ':n>=10240?(n/1024).toFixed(1)+' КиБ':n+' Б';}
    const prev=s.previousDeviceTotals||{};
    backendPanel(g,30,747,'Источник APN',p.catalog&&p.catalog.interfaces?String(p.catalog.interfaces):'ID7',[
        ['GetAccessPointName',names[p.inspection]],
        ['APN активной сессии',a.active?'Не подтверждён':null,C.warn],
        ['Публичный E405',({named:'Имя получено',inactive:'Неактивен',empty:'Пусто'})[a.publicE405]],
        ['Последний IP · D035',({ipv4:'IPv4',ipv6:'IPv6',empty:'Нет адреса'})[a.lastIp]],
        ['MGU · тайм-ауты DUMM',s.transfers&&s.transfers.total?s.transfers.timeouts+' из '+s.transfers.total:s.transfers&&s.transfers.state==='subscribed'?'Нет событий':null]]);
    backendPanel(g,797,773,'Трафик BMW в ACM',t.spanMs?Math.round(t.spanMs/1000)+' с':'MGU',[
        ['Сравнимых интервалов',t.samples?t.valid+' из '+(t.samples.length-1):null],
        ['Получено · RX',bytes(t.receivedBytes),t.receivedBytes?C.cyan:C.soft],
        ['Отправлено · TX',bytes(t.sentBytes),t.sentBytes?C.cyan:C.soft],
        ['За время сбора',labels[t.state],colors[t.state]],
        ['С прошлого отчёта',labels[prev.state],colors[prev.state]]]);
    const msg=s.packetRegistration===3?'Сеть отклонила регистрацию данных':!t.state?'«Снимок» запустит замер на 60 секунд':
        t.state==='both'?'Счётчики выросли в обе стороны. Ответ сервера BMW не подтверждён.':
        t.state==='txOnly'?'Отправка выросла, приём остался прежним. Адресат неизвестен.':
        t.state==='rxOnly'?'Приём вырос, отправка осталась прежней. Источник неизвестен.':
        t.state==='idle'?'За время замера счётчики BMW не изменились':'Нет непрерывной серии для одной сети';
    footer(g,m,msg,t.state?'«Снимок» — 60 с. ACM считает байты устройства BMW без привязки к APN. «Линия» — NECEMA.':
        'Оставьте приложение открытым. По завершении можно скачать отчёт по QR. «Линия» — NECEMA.',C.cyan);
}
function pdpScreen(g,m){
    const c=m.lastConnectivity||{},p=c.pdp||{},a=p.atm2||{},u=a.publicApn||{},h=p.mgu||{};
    const dns=h.resolvers||{},cmp=p.comparison||{};
    const absent=p.observedAt?'Нет данных':null;
    const field=x=>!x?null:x.state==='noKnownReader'?'Нет в каталоге':'Не подтверждено';
    const address={ipv4:'IPv4',ipv6:'IPv6',empty:'Пусто',unspecified:'Нулевой IP'};
    const apn={named:'Имя получено',inactive:'Неактивен',hidden:'Скрыто',empty:'Пусто'};
    const state={timeout:'Тайм-аут',rejected:'Отказ',skipped:'Пропущено',format:'Формат неизвестен'};
    const comparison={same:'Совпадают',different:'Различаются',unavailable:'Нет сравнения'};
    const review=(p.access||{}).at;
    const mguIp=(h.dataCommunication||{}).addresses;
    const count=x=>x?x.ipv4+' / '+x.ipv6:absent;
    const catalog=p.catalog||{};
    const tag=catalog.interfaces?String(catalog.interfaces):'ID7';
    backendPanel(g,30,747,'Каталог MGU · интерфейсы',tag,[
        ['AT / RIL',!review?null:review==='noKnownReader'?'В каталоге нет':'Не подтверждено'],
        ['PDP / активные CID',field(a.contexts)],
        ['Service APN',field(a.serviceApn)],
        ['Шлюз / DNS модема',field(a.gateway)],
        ['Public и Service APN',comparison[cmp.publicVsService]]]);
    const stamp=p.observedAt?'  ·  '+new Date(p.observedAt).toISOString().slice(11,19)+' UTC':'';
    backendPanel(g,797,773,'Данные отчёта'+stamp,'IP',[
        ['Public APN · E405',apn[u.apn]||state[u.state]||absent,C.cyan],
        ['Последний IP · D035',address[(a.lastIp||{}).ip]||state[(a.lastIp||{}).state]||absent,C.cyan],
        ['MGU · IP v4 / v6',count(mguIp)],
        ['MGU · DNS v4 / v6',dns.state==='read'?count(dns):absent],
        ['Public и APN из MGU',comparison[cmp.publicVsConfigured]]]);
    const titles={lastWithInactivePublic:'D035 содержит адрес при неактивном Public APN',
        lastUnknown:'Нет подтверждённого ответа D035 с адресом',noLastAddress:'В D035 нет ненулевого IP',
        publicUnknown:'Есть адрес D035, данных E405 недостаточно',sameAddress:'Адреса D035 и E405 совпали',
        differentAddresses:'В D035 и E405 разные адреса',lastOnly:'В D035 есть адрес, сравнение пока недоступно'};
    footer(g,m,titles[p.outcome]||'Для чтения нажмите «Снимок» или соберите отчёт со сводки',
        '«Линия» откроет служебный APN и минутный замер трафика BMW.',C.cyan);
}
function lastConnectionScreen(g,m){
    const c=m.lastConnectivity||{},r=c.lastConnection||{},a=c.publicApn||{};
    const state={notRead:'Нет замера',skipped:'Пропущено',ok:'Прочитано',format:'Формат неизвестен',
        rejected:'Отказ',timeout:'Нет ответа',occupied:'Канал занят',offline:'Нет связи',noInterface:'Нет интерфейса',
        transport:'Ошибка канала',unavailable:'Нет данных',empty:'Пустой ответ'};
    const label={0:'Нет регистрации',1:'В сети',2:'Поиск',3:'Нет покрытия',4:'Роуминг',
        5:'Роуминг, ограничено',16:'Ограничено',255:'Неизвестно'};
    const match={same:'Совпадает',different:'Отличается',unknown:'Нет сравнения'};
    const ip={ipv4:'IPv4',ipv6:'IPv6',empty:'Не указан',unspecified:'Нулевой адрес'};
    const hex=x=>'0x'+x.toString(16).toUpperCase().padStart(2,'0');
    const status=r.status==null?null:hex(r.status)+' · '+(label[r.status]||'Код неизвестен');
    const radio=r.radio==='unmapped'?hex(r.technology):r.radio==='unknown'?'Неизвестно':r.radio;
    const at=r.at?new Date(r.at).toISOString().slice(11,19)+' UTC':null;
    backendPanel(g,30,747,'Последнее соединение','D035',[
        ['Ответ ATM2',r.nrc!=null?'NRC '+hex(r.nrc):state[r.state]||(r.state?'Недоступно':'Нет замера'),r.state==='ok'?C.cyan:C.warn],
        ['Регистрация ATM2',status],['Код сети',/^0+$/.test(r.network)?'Нет кода':r.network],
        ['Радиосеть',radio],['Сигнал',r.signal==null?null:r.signal+' / 5']]);
    backendPanel(g,797,773,'Адреса соединений','IP',[
        ['Последний IP · D035',ip[r.ip],C.cyan],['Публичный IP · E405',ip[a.ip]],
        ['Сравнение с E405',match[r.publicMatch]],['Сравнение с MGU',match[r.mguMatch]],['Время чтения D035',at]]);
    footer(g,m,r.state==='ok'?'Адрес мог сохраниться от предыдущего подключения':'Для нового замера нажмите «Отчёт» на сводке',
        'D035 не подтверждает доступ к BMW. «Линия» откроет PDP / APN.',C.cyan);
}
function internetScreen(g,m){
    const c=m.lastConnectivity||{},r=c.internet||{},test=r.control||{};
    const dns=(c.backendDiagnostics||{}).dns||{},families=dns.families||{};
    const states={verified:'Подтверждён',timeout:'Тайм-аут',noRoute:'Нет маршрута',noSource:'Нет адреса',
        hostUnreachable:'Узел недоступен',unsupported:'Недоступно',denied:'Нет доступа',refused:'Отказ',
        reset:'Сброс',date:'Срок сертификата',identity:'Имя не совпало',trust:'Нет доверия',
        closed:'Закрыто',tlsError:'Ошибка TLS',socketError:'Ошибка сети',cancelled:'Отменено'};
    for(const n of [4,6]){
        const key='ipv'+n,f=families[key],v=(test.families||{})[key];
        const match={same:'Совпал',different:'Отличается',unknown:'Неизвестно'};
        backendPanel(g,n===4?30:797,n===4?747:773,'Интернет MGU   /   IPv'+n,'443',[
            ['DNS Cloudflare',v?{resolved:'Есть ответ',failed:'Ошибка',empty:'Нет адресов',timeout:'Тайм-аут',unsupported:'Недоступно'}[v.lookup]:null,
                v&&v.lookup==='resolved'?C.good:C.warn],
            ['DNS www.bmw.com',f?f.successes+' из '+f.attempts.length:null,f&&f.successes?C.good:C.warn],
            ['TCP без DNS',v?v.tcp?'Есть связь':states[v.state]:null,v&&v.tcp?C.good:C.warn],
            ['TLS Cloudflare',v?v.tcp?states[v.state]:'Не установлен':null,v&&v.tls?C.good:C.warn],
            ['Совпадение IP с MGU',v?match[v.addressMatch]:null]]);
    }
    const label={tlsAndLookup:'MGU установил TLS и получил ответ DNS',tlsOnly:'TLS по IP работает. DNS не вернул адреса двух узлов',
        controlLookupOnly:'TLS и DNS Cloudflare работают. Для имени BMW нет ответа',
        tcpOnly:'Есть TCP. Проверка TLS не пройдена',noLocalPath:'MGU не нашёл маршрут или исходный адрес',
        unsupported:'Проверка TLS недоступна на MGU',inconclusive:'Нет подтверждения связи с контрольным узлом'};
    footer(g,m,label[r.verdict]||'Дважды «Отчёт» — проверка интернета MGU',
        'Тест с MGU не подтверждает доступ ATM2 к My BMW. «Линия» откроет сводку связи.',C.cyan);
}
function modemScreen(g,m){
    const d=m.lastConnectivity||{},r=(d.backendDiagnostics||{}).modem||{},config=r.configuration||{};
    const prev=r.sincePrevious||{},p=config.sourcePolicy||{},ip=config.ipPolicy||{},a=prev.bmw||{};
    const source={sim:'SIM',provisioning:'Provisioning',conflict:'Расхождение',unrecognized:'Не распознано',missing:'Нет данных'};
    const policy={ipv4only:'Только IPv4',ipv6only:'Только IPv6',ipv6preferred:'Приоритет IPv6'};
    const pair=(x,y)=>x!=null&&y!=null?x+' / '+y:null;
    const counts=x=>pair(x.net,x.net6);
    const repeat=config.repeat||{};
    backendPanel(g,30,747,'Модем и настройки','MGU',[
        ['Телефония ACM',['Неизвестно','Недоступна','Доступна','Занята','Вызов'][r.phoneState]],
        ['Источник APN в GPRS',source[p.value||p.state]],
        ['Режим IP модема',policy[ip.value]||source[ip.state]],
        ['MGU · gprs.apn',d.internet&&d.internet.mguSettings&&d.internet.mguSettings.apn==='received'?'В личном файле':'Нет данных',C.soft],
        ['Записи журнала связи',r.events&&r.events.length]]);
    const diff=x=>x&&(x.delta>0?'+':'')+x.delta;
    backendPanel(g,797,773,'Сравнение замеров','v4 / v6',[
        ['Маршруты MGU',counts(d.routes||{})],
        ['Повторное чтение',counts(repeat)],
        ['Изменение числа строк',pair(diff(prev.net),diff(prev.net6))],
        ['Смены DAS / OTA',prev.directSwitches],
        ['BMW RX / TX, байт',a.state==='difference'?pair(a.receivedBytes,a.sentBytes):null]]);
    footer(g,m,!d.at?'Нажмите «Отчёт» для сбора показаний':prev.state==='compared'?
        'Сравнение с замером от '+J.stamp(prev.from):'Для сравнения нужны два замера с доступными маршрутами',
        'Настройки MGU не подтверждают активный APN и маршруты ATM2. «Линия» откроет автоснимки.',C.cyan);
}

function necemaScreen(g,m){
    const d=m.lastConnectivity||{},b=d.backendDiagnostics||{},cert=b.certificateCheck||{};
    const values=b.necema||m.v,h=(b.provisioning||{}).necema||{};
    const flag=(key,v)=>[key,v===true?'Да':v===false?'Нет':null,v?C.good:C.warn];
    const label=v=>({unknown:'Не определён',conflict:'Расхождение'})[v]||v;
    backendPanel(g,30,747,'Сертификаты и привязки','MGU',[
        flag('Сертификаты BMW',b.necema?values.validBackendCertificatesPresent:values.backendCerts),
        flag('Привязки типа 1',b.necema?values.validType1BindingsPresent:values.type1Bindings),
        ['Регион NECEMA',label(h.hub)],['Регион корневого CA',label(h.rootRegion)],
        ['Счётчик сертификатов',cert.countRaw]]);
    const names=['Сертификаты','Привязки','Другие привязки','Онлайн-сертификаты','Онлайн-привязки'];
    const states=['Успешно','Не проверено','Ошибка формата','Нет данных','Неполные данные','Ошибка подписи','VIN не совпадает','Идёт проверка'];
    backendPanel(g,797,773,'Последняя проверка на MGU','Статус',require('./backend').checks.map((k,i)=>{
        const n=(cert.checks||{})[k];
        return [names[i],n===255?'Неизвестная ошибка':states[n],n===0?C.good:n===1||n===7?C.soft:C.warn];
    }));
    const msg={ok:'Прочитан сохранённый результат',partial:'Прочитана часть статусов',rejected:'MGU отклонил чтение',
        timeout:'MGU не ответил вовремя',format:'Неизвестный формат ответа',transport:'Ошибка связи с MGU',unavailable:'Чтение недоступно'};
    footer(g,m,d.at?(msg[cert.state]||'Нет результата')+'    ·    '+J.stamp(d.at):'Нажмите «Отчёт» для чтения статусов MGU',
        b.certificateDates&&b.certificateDates.parsed?'MGU X.509   /   По дате действуют '+b.certificateDates.inWindow+'   ·   Истекли '+b.certificateDates.expired+'   ·   Привязка к NECEMA неизвестна':
        '«Линия» откроет IP и DNS. Сроки сертификатов NECEMA не подтверждены.',C.cyan);
}

function ipScreen(g,m){
    const d=m.lastConnectivity||{},b=d.backendDiagnostics||{},ip=b.ipSummary||(!d.at&&m.v.ipSummary)||{};
    const dns=b.dns||{},families=dns.families||{};
    [4,6].forEach((n,i)=>{
        const id='ipv'+n,f=families[id],scope=ip['v'+n+'Scope']||{};
        const local=i?scope.uniqueLocal:scope.private;
        const count=ip[id];
        const attempts=f&&f.attempts||[];
        const labels={timeout:'Тайм-аут',failed:'Ошибка',format:'Формат',empty:'Нет адресов',unsupported:'Недоступно'};
        const last=attempts[attempts.length-1];
        const label=last?last.state==='resolved'?last.answers+' отв.':last.error||labels[last.state]:null;
        const result=last?label+' · '+last.elapsedMs+' мс':null;
        backendPanel(g,i?797:30,i?773:747,'IPv'+n+'    /    '+(i?'AAAA':'A'),d.at?'Отчёт':'MGU',[
            [ip.declared?'Адреса / типы MGU':'Адреса в MGU',ip.declared?count+' / '+ip.declared[id]:count,
                count===0||ip.declared&&ip.declared.mismatch?C.warn:C.white],
            [i?'ULA / link-local':'Частные / link-local',count==null?null:(local||0)+' / '+(scope.linkLocal||0)],
            [i?'IPv4-mapped / loopback':'CGNAT / loopback',count==null?null:((i?scope.mapped:scope.shared)||0)+' / '+(scope.loopback||0)],
            ['Успешные DNS-запросы',f?f.successes+' из '+attempts.length:'Без запроса',!f?C.muted:f.successes===attempts.length?C.good:C.warn],
            ['Последняя попытка',result,last&&last.state==='resolved'?C.good:C.warn]]);
    });
    footer(g,m,'Дважды «Отчёт» — TLS по IP и DNS для www.bmw.com',
        'До 10 секунд на попытку. DNS использует сеть MGU. «Линия» откроет маршруты.',C.cyan);
}
function routeScreen(g,m){
    const b=(m.lastConnectivity||{}).backendDiagnostics||{},r=b.routes||{},a=r.analysis||{},diff=r.comparison||{};
    ['net','net6'].forEach((k,i)=>{
        const v=a[k],change=diff[k],conflict=(a.conflicts||[]).includes(k);
        const delta=change?(change.delta>0?'+':'')+change.delta:null;
        const desc=change?{different:'изменены',same:'совпадают',unverified:'состав неизвестен'}[change.contents]:null;
        backendPanel(g,i?797:30,i?773:747,'Маршруты IPv'+(i?6:4),k,[
            ['Всего / распознано',v?v.total+' / '+v.recognized:null],
            ['Хосты / подсети',v?v.hosts+' / '+v.subnets:null],
            ['По умолчанию / дубли',v?v.defaults+' / '+v.duplicates:null],
            [i?'Не распознано / IPv4':'Не распознано / IPv6',v?v.unknown+' / '+v.wrongFamily:null,v&&(v.unknown||v.wrongFamily)?C.warn:C.white],
            ['К прошлому замеру',conflict?'Разные форматы':change?delta+' · '+desc:diff.state==='baseline'?'Первый замер':null,
                conflict?C.warn:C.cyan]]);
    });
    const title={compared:'Сравнение с '+(diff.previous?J.stamp(diff.previous.at):'—')+'    ·    Изменения DUMM    '+(diff.dummChanges||[]).length,
        baseline:'Первый замер маршрутов сохранён для сравнения',conflict:'Форматы расходятся. Прошлый замер сохранён.',
        incomplete:'Недостаточно данных для сравнения'};
    footer(g,m,b.timeline&&b.timeline.saveFailed?'Ошибка сохранения журнала':title[diff.state]||'Нажмите «Отчёт» для чтения маршрутов',
        'Из Provisioning MGU. Рабочие маршруты ATM2 неизвестны. «Линия» откроет журнал DAS/OTA.',C.cyan);
}
function captureScreen(g,m){
    const t=m.timeline||{},s=t.routeCaptures||{},rows=(s.records||[]).slice(-5).reverse();
    const columns=[55,337,630,848,1042,1250,1545];
    const state={pending:'Ожидание',partial:'Частично',empty:'Пусто',timeout:'Тайм-аут',superseded:'Источник сменился',
        interrupted:'Прервано',offline:'Нет связи',unavailable:'Нет данных',notReady:'Не готово',invalidExpression:'Нет метода',
        format:'Ошибка формата',limited:'Частые смены',clockChanged:'Смена времени'};
    const fmt=n=>n==null?'—':String(n);
    g.roundRect(30,80,1540,300,18,C.panel);
    ['Время MGU','Источник','IPv4 / IPv6','HTTP, с','Замер, мс','Состав маршрутов'].forEach((title,i)=>
        text(g,title,columns[i],124,columns[i+1]-columns[i]-15,26,C.cyan));
    g.fillRect(55,143,1490,2,C.line);
    rows.forEach((r,i)=>{
        const c=r.comparison,ok=r.state==='received';
        let outcome=state[r.state]||'Первый замер';
        let color=ok?C.soft:C.warn;
        if(ok&&c){
            const both=[c.net.contents,c.net6.contents];
            if(both.includes('different')){outcome='Изменился';color=C.cyan;}
            else if(both.every(x=>x==='same')){outcome='Совпадает';color=C.good;}
            else outcome='Не проверен';
        }
        const values=[J.stamp(r.at),r.fromSource?'С '+r.fromSource+' на '+r.source:r.source+' · начало',
            ok||r.state==='partial'?fmt(r.net)+' / '+fmt(r.net6):'—',fmt((r.dumm||{}).http_response_timeout),fmt(r.elapsedMs),outcome];
        if(i%2)g.fillRect(45,151+i*44,1510,43,C.stripe);
        values.forEach((v,j)=>text(g,v,columns[j],182+i*44,columns[j+1]-columns[j]-15,26,j===5?color:j===1?C.cyan:C.white));
    });
    if(!rows.length){
        text(g,'Автоснимки маршрутов DAS / OTA',55,231,1410,35,C.white);
        text(g,'Оставьте приложение открытым. Первый ответ MGU станет исходным замером.',55,290,1420,28,C.soft);
    }
    footer(g,m,t.saveFailed?'Не удалось сохранить журнал':rows.length?
        'Автоснимки при смене DAS / OTA    ·    Получено '+s.capturedSwitches+' из '+s.switches:'Ожидание источника Provisioning',
        '«Линия» откроет проверку интернета MGU. Два нажатия «Отчёт» запустят TLS и DNS.',
        t.saveFailed?C.warn:C.cyan);
}

function timelineScreen(g,m){
    const b=(m.lastConnectivity||{}).backendDiagnostics||{},t=m.timeline||b.timeline||{},h=b.http||{},u=b.updates||{};
    const rows=(t.events||[]).slice(-5).map(x=>{
        const text={initial:x.source+' · начало',state:'Источник недоступен',switch:'С '+x.fromSource+' на '+x.source,
            date:'Дата '+x.date,failure:'Сбой обновления',availability:x.startable?'Обновление доступно':'Запуск недоступен'};
        return [J.stamp(x.at)+(x.inferred?' *':''),text[x.kind],x.kind==='switch'?C.cyan:x.kind==='failure'?C.warn:C.white];
    });
    if(!rows.length)rows.push(['Нет событий',null]);
    backendPanel(g,30,747,'Журнал DAS / OTA','MGU',rows);
    const evt=h.recent&&h.recent[h.recent.length-1],observed=h.total>0;
    backendPanel(g,797,773,'Передачи и обновление услуг','Отчёт',[
        ['События DUMM',observed?h.total:h.state==='subscribed'?'Нет событий':h.state?'Недоступны':null],
        ['HTTP 2xx / 4xx / 5xx',observed?[2,4,5].map(i=>h.classes[i]).join(' / '):null],
        ['Последнее событие',evt?(evt.http?'HTTP '+evt.http:evt.result):null],
        ['Сбой на линии за 24 ч',u.lastFailure?J.stamp(u.lastFailure.at):u.observations&&u.observations.length?'Не замечен':null,C.warn],
        ['Связь с My BMW','Не подтверждена',C.soft]]);
    footer(g,m,t.saveFailed?'Ошибка сохранения журнала':'Переключений в журнале: '+(t.switches||0)+(t.lastSwitch?'    ·    Последнее '+J.stamp(t.lastSwitch.at):''),
        '* Из старого журнала. Смена источника не доказывает загрузку OTA. «Линия» откроет трафик.',C.cyan);
}

function shareQuestion(g,m){
    const t=m.transfer,r=t.report,c=r.collection,p=t.confirmation;
    const diag=r.connectivity.backendDiagnostics,dns=diag.dns||{},f=dns.families;
    const size=p.bytes?Math.ceil(p.bytes/1024)+' КБ':'';
    const title=p.error?'Не удалось собрать файл':t.personal?'Передать личный отчёт без маскировки?':p.zip?'Передать отчёт по QR?':'Передать JSON по QR?';
    const kind=t.personal?'Без маскировки':'С маскировкой';
    const caption=p.error?(p.error==='size'?'Превышен размер файла':'Ошибка подготовки отчёта'):
        (p.zip?kind+'    /    ZIP':'ZIP недоступен    /    JSON')+'    ·    '+size;
    g.roundRect(30,80,1540,193,20,C.panel);
    text(g,caption,64,126,1030,28,p.error||!p.zip?C.warn:C.cyan);
    text(g,'Доступ закрыт',1537,126,364,27,C.soft,'right');
    text(g,title,63,193,1450,51,C.white);
    const score=k=>f[k].successes+' из '+f[k].attempts.length;
    const detail=f?'DNS IPv4    '+score('ipv4')+'      /      IPv6    '+score('ipv6'):'Без проверки DNS';
    text(g,'Полных ответов    '+c.ok+' из '+c.total+'      ·      Разделов MGU    '+(r.provisioning.knownReceived||0)+' из 53      ·      '+detail,
        65,246,1465,28,C.soft);
    if(p.error){
        text(g,'«Экран»    Вернуться к сводке',65,355,1420,37,C.cyan);
        footer(g,m,'Передача не запускалась','«Линия» переключает режим маскировки. Проверьте размер и повторите передачу.',C.warn);
        return;
    }
    for(const [x,key,action,color] of [[30,'QR','Да, показать код',C.cyan],[810,'Экран','Нет, вернуться к сводке',C.soft]]){
        g.roundRect(x,291,760,91,16,C.panel);
        g.roundRect(x+17,307,154,58,12,color);
        text(g,key,x+94,346,146,30,C.base,'center');
        text(g,action,x+197,347,545,33,C.white);
    }
    if(t.personal)footer(g,m,'В файле могут быть VIN, данные SIM и адреса сервисов',
        'Ссылка по Wi-Fi на 2 минуты. Не пересылайте QR. «Линия» включит маскировку.',C.warn);
    else footer(g,m,'Личные поля скрыты. Ссылка по Wi-Fi на 10 минут',
        '«Линия» вернёт полный отчёт без маскировки. Повторный сбор не нужен.',C.cyan);
}
