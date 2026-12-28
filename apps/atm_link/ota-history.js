'use strict';
// Bounded to this process. Never associate a selective DUMM event by timestamp,
// foreground service name, transfer size, IP, route or device byte counters.
const limit=24;
function catalogInfo(c){
    const n=c&&c.review&&c.review.interfaces;
    if([591,689,728].includes(n))return {state:'reviewed',interfaces:n,
        otaOutputCount:0,otaReturnsTransferId:false,dummReportsInterface:false};
    return {state:c&&['checking','unavailable','different','timeout'].includes(c.state)?c.state:'unknown'};
}
function evidence(receipt,catalog){
    const empty={name:null,confirmed:false};
    if(catalog.state==='reviewed'){
        const mismatch=receipt&&(receipt.shape==='directEgress'||receipt.shape==='unverified'||
            Number.isInteger(receipt.outputCount)&&receipt.outputCount!==0);
        return Object.assign(empty,{reason:mismatch?'contractMismatch':'noInterfaceOutput'});
    }
    if(receipt&&receipt.shape==='directEgress'&&receipt.outputCount===1&&typeof receipt.name==='string'&&
        /^(?:wlan|vlan|eth|rmnet_data|ncm)[0-9]{1,3}(?:\.[0-9]{1,4})?$/.test(receipt.name))
        return {confirmed:true,name:receipt.name,source:'updateProvisioning.reply'};
    return Object.assign(empty,{reason:receipt&&receipt.shape==='empty'?'emptyReply':'noVerifiedOutput'});
}
class History{
    constructor(catalog){
        this.catalog=catalog;this.sequence=0;this.rows=[];this.omitted=0;
    }
    begin(r){
        const row={number:++this.sequence,target:r.target,serviceId:r.serviceId,at:r.sentAt,
            rpc:'calling',interface:{confirmed:false,name:null,reason:'pending'}};
        if(this.rows.length===limit){this.rows.shift();this.omitted++;}
        this.rows.push(row);
        r.number=row.number;
        return row;
    }
    update(row,r,receipt){
        if(!row)return;
        if(row.rpc!==r.rpc){
            row.rpc=r.rpc;
            row.interface=r.rpc==='returned'?evidence(receipt,catalogInfo(this.catalog)):
                {name:null,confirmed:false,reason:'noReply'};
        }
        if(r.finishedAt){
            row.finishedAt=r.finishedAt;
            row.atmChange=r.atmChange||'unknown';row.mguChange=r.mguChange||'unknown';
        }
    }
    clear(){this.rows=[];this.omitted=0;}
    report(){
        const catalog=catalogInfo(this.catalog);
        return {scope:'localUpdateProvisioningInvocations',policy:'directOnly',catalog,
            maxRecords:limit,omitted:this.omitted,requests:this.rows.map(row=>{
                // Catalog verification can complete after the call returns.
                let net=row.interface;
                if(row.rpc==='returned'&&catalog.state==='reviewed'){
                    if(net.confirmed)net={name:null,confirmed:false,reason:'contractMismatch'};
                    else if(net.reason!=='contractMismatch')net=evidence(null,catalog);
                }
                return Object.assign({},row,{interface:Object.assign({},net)});
            })};
    }
}
module.exports={History,catalogInfo};
