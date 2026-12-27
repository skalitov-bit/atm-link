'use strict';
// A single foreground collection. Never attach these objects to the model, journal or logs.
const {documents}=require('./provisioning');
const {prepare}=require('./share');
const status=require('./status-lesen');
function snapshot(value){
    const text=JSON.stringify(value);
    if(!text||Buffer.byteLength(text)>131072)throw Error('size');
    const data=JSON.parse(text);
    let count=0;
    function check(v,depth){
        if(depth>20||++count>4096)throw Error('size');
        if(v&&typeof v==='object')for(const k of Object.keys(v))check(v[k],depth+1);
    }
    check(data,0);
    return {data,size:Buffer.byteLength(text)};
}
class Personal{
    constructor(){
        this.formats=Object.create(null);
        this.xmlText=Object.create(null);
        this.metadata=Object.create(null);
        this.jobs=Object.create(null);
        this.used=0;
    }
    section(name,fmt,tree,raw){
        if(this.error)return;
        try{
            const copy=snapshot(tree);
            this.used+=copy.size+(fmt==='xml'?Buffer.byteLength(raw):0);
            if(this.used>1048576)throw Error('size');
            if(!this.formats[name])this.formats[name]=Object.create(null);
            this.formats[name][fmt]=copy.data;
            if(fmt==='xml')this.xmlText[name]=raw;
        }catch(e){this.error='size';}
    }
    meta(k,x){
        if(x==null)return;
        try{this.metadata[k]=snapshot(x).data;}catch(e){this.error='size';}
    }
    build(report){
        if(this.error)return {error:this.error};
        const p=report.provisioning;
        const sections=Object.create(null);
        let usable=0;
        for(const name of Object.keys(p.sections||{})){
            const row=sections[name]=Object.assign({},p.sections[name]);
            if(row.state!=='received')continue;
            if(!this.formats[name])return {error:'format'};
            row.kept+=row.redacted;row.redacted=0;
            if(row.kept)usable++;
        }
        const provisioning=Object.assign({},p,{filtered:false,redacted:0,usable,sections,
            providerMetadata:this.metadata});
        const docs=documents(provisioning,this.formats,this);
        const statusLesen=status.summary(Object.assign({d26e:report.d26e},report.atmProvisioning),report.simEvidence,this.jobs);
        const connectivity=Object.assign({},report.connectivity);
        if(connectivity.pdp)connectivity.pdp=require('./pdp').personal(connectivity.pdp,this);
        if(this.configuredValues)connectivity.internet=Object.assign({},connectivity.internet,{configuredValues:this.configuredValues});
        const last=this.jobs.d035;
        if(last&&last.state==='ok'&&connectivity.lastConnection)
            connectivity.lastConnection=Object.assign({},connectivity.lastConnection,{address:last.STAT.STAT_IP_ADRESSE_TEXT});
        if(this.publicApn)connectivity.publicApn=Object.assign({},connectivity.publicApn,this.publicApn);
        return prepare(Object.assign({},report,{privateData:true,provisioning,statusLesen,connectivity,
            mguProvisioning:JSON.parse(docs.details)}),docs);
    }
}
module.exports={Personal};
