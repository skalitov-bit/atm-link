'use strict';
const fs=require('fs');
const C=require('./kit/runtime/canvas').Canvas;
const g=new C(140,140);
g.clear([0,0,0,0]).card(3,3,134,134,27,[[0,'#1c405d'],[1,'#0b172b']]);
g.strokeRoundRect(4,4,132,132,26,2,'#326180');
for(let i=0;i<4;i++){
    const h=14+i*12;
    g.roundRect(28+i*22,78-h,15,h,4,i===3?'#5ee4bf':'#56d6ff');
}
g.text('ATM',70,115,31,'#eefaff',{font:'bold',align:'center',literal:true});
fs.writeFileSync('apps/atm_link/icon.png',g.png());
