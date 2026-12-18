'use strict';
// Four constant filenames. ZIP32, UTF-8, no temporary files or dependencies.
const crcTable=Array.from({length:256},(_,i)=>{
    for(let b=0;b<8;b++)i=(i>>>1)^((i&1)?0xedb88320:0);
    return i>>>0;
});
function zip(files){
    const records=[],dir=[];
    let offset=0;
    for(const name of Object.keys(files)){
        const plain=Buffer.from(files[name],'utf8'),key=Buffer.from(name);
        const data=require('zlib').deflateRawSync(plain,{level:1});
        let crc=0xffffffff;
        for(const x of plain)crc=crcTable[(crc^x)&255]^(crc>>>8);
        const local=Buffer.alloc(30),central=Buffer.alloc(46);
        local.writeUInt32LE(0x04034b50,0);
        local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);
        local.writeUInt16LE(8,8);local.writeUInt16LE(33,12);
        local.writeUInt32LE((~crc)>>>0,14);
        local.writeUInt32LE(data.length,18);local.writeUInt32LE(plain.length,22);
        local.writeUInt16LE(key.length,26);
        central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);
        local.copy(central,6,4);central.writeUInt32LE(offset,42);
        dir.push(central,key);records.push(local,key,data);
        offset+=local.length+key.length+data.length;
    }
    const index=Buffer.concat(dir),end=Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50,0);
    end.writeUInt16LE(dir.length/2,8);end.writeUInt16LE(dir.length/2,10);
    end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16);
    return Buffer.concat(records.concat([index,end]));
}
module.exports={zip};
