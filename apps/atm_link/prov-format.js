'use strict';
// Normal diagnostics use filtered data. A local export can also request the validated tree.
const mask='[redacted]';
const nameRE=/^[A-Za-z_][A-Za-z0-9_.:-]{0,79}$/;
const sensitive=/password|passwd|passphrase|pwd|secret|credential|login|user(name)?|token|key|cert|signature|digest|vin$|imsi|iccid|msisdn|imei|euicc|^eid$|uuid|identifier|subscriber|phone|destination|centrenum|dial|address|url|uri$|host|endpoint|cookie|bearer|auth|pin$|^pin|^puk|^pass$|^psk$|^ki$|^id$|^passcode$|accesscode|pincode|unlockcode|^otp$|mail|payload|latitude|longitude|location|seed|salt|private|^pw$|ssid|^apn$|^ip(v[46])?$/i;
const enumRE=/^(?:true|false|on|off|enabled?|disabled?|allow(ed)?|denied|yes|no|active|inactive|auto|manual|normal|test|production|unknown|none|default|roaming|gsm|umts|wcdma|lte|nr|2g|3g|4g|5g|ipv4|ipv6|ipv4v6|tcp|udp|http|https|mqtt|das|ota|wifi|sim|home|local|global|always|never)$/i;
function invalid(){throw Error('format');}
function decode(s){
    if(/&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});)/.test(s))invalid();
    return s.replace(/&([^;]+);/g,(_,n)=>{
        if(n[0]!=='#')return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[n];
        const c=n[1]==='x'?parseInt(n.slice(2),16):Number(n.slice(1));
        if(c>0x10ffff||c<32||c>=0xd800&&c<=0xdfff)invalid();
        return String.fromCodePoint(c);
    });
}
function put(o,k,v){
    if(!Object.prototype.hasOwnProperty.call(o,k))o[k]=v;
    else if(Array.isArray(o[k]))o[k].push(v);
    else o[k]=[o[k],v];
}
// Restricted, bounded XML input. No DTD, external entities or processing instructions.
function parseXML(s){
    s=s.trim().replace(/^<\?xml\s+[^<>]*\?>/,'');
    const stack=[],root=Object.create(null);
    const token=/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[^<>]+>|[^<]+/gy;
    const attr=/\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
    let pos=0,nodes=0;
    while(pos<s.length){
        const m=token.exec(s);
        if(!m||++nodes>6000)invalid();
        pos=token.lastIndex;
        const t=m[0],top=stack[stack.length-1];
        if(t.indexOf('<!--')===0)continue;
        if(t[0]!=='<'||t.indexOf('<![CDATA[')===0){
            if(top)top.text+=t[0]==='<'?t.slice(9,-3):decode(t);
            else if(t.trim())invalid();
            continue;
        }
        let item;
        if(t[1]==='/'){
            if(!top||t.slice(2,-1).trim()!==top.name)invalid();
            item=stack.pop();
        }else{
            const start=/^<([A-Za-z_][\w.:-]*)/.exec(t);
            if(!start||!nameRE.test(start[1])||stack.length>=16)invalid();
            item={name:start[1],data:Object.create(null),text:''};
            let i=start[0].length;
            while(i<t.length-1){
                attr.lastIndex=i;
                const a=attr.exec(t);
                if(!a)break;
                if(!nameRE.test(a[1])||('@'+a[1]) in item.data)invalid();
                item.data['@'+a[1]]=decode(a[2]===undefined?a[3]:a[2]);i=attr.lastIndex;
            }
            const tail=t.slice(i).trim();
            if(tail==='>'){stack.push(item);continue;}
            if(tail!=='/>')invalid();
        }
        const text=item.text.trim(),value=item.data;
        if(text&&Object.keys(value).length)value['#text']=text;
        const parent=stack[stack.length-1];
        put(parent?parent.data:root,item.name,Object.keys(value).length?value:text);
    }
    if(stack.length||!Object.keys(root).length)invalid();
    return root;
}
function sanitize(format,raw,section,routeKey,includeTree){
    if(raw===null||raw===undefined||raw==='')return {state:'empty'};
    if(typeof raw==='string'&&(raw.length>65536||Buffer.byteLength(raw)>65536))return {state:'limit'};
    let count=0,hidden=0,kept=0;
    function hide(){hidden++;return mask;}
    function clean(x,k,depth){
        if(++count>4096||depth>20)invalid();
        if(x===null||x==='')return x;
        if(Array.isArray(x))return x.map(y=>clean(y,k,depth+1));
        if(typeof x==='object'){
            const out=Object.create(null);
            // Handle key/value records and XML attributes such as name="password".
            const privateRecord=['@name','name','@key','key','@id','id'].some(label=>
                typeof x[label]==='string'&&sensitive.test(x[label].replace(/[^a-z0-9]/gi,'')));
            for(const key of Object.keys(x)){
                const id=key.replace(/^@/,'');
                if(key!=='#text'&&(!nameRE.test(id)||/\d{8}|[a-f0-9]{16}/i.test(id)||/^(?:constructor|__proto__|prototype)$/i.test(id))){
                    hidden++;continue;
                }
                const normalized=id.replace(/[^a-z0-9]/gi,'').toLowerCase();
                if(section==='trigger_service'&&normalized==='userloginrequired'&&
                   /^(?:true|false|0|1)$/i.test(String(x[key]))&&['boolean','string','number'].includes(typeof x[key])){
                    kept++;out[key]=x[key];continue;
                }
                out[key]=(sensitive.test(normalized)||privateRecord&&/^(?:text|value|data|content|val)$/i.test(normalized))?hide():clean(x[key],key==='#text'?k:normalized,depth+1);
            }
            return out;
        }
        if(!['number','string','boolean'].includes(typeof x))invalid();
        const s=String(x).trim();
        if((section==='trigger_service'&&k==='appstarttype'&&/^(autostart|manual|foreground|background)$/i.test(s))||
           (section==='prov'&&k==='otareceptionmode'&&/^(joynr|pinguin)$/i.test(s))||enumRE.test(s)||/^-?\d{1,6}(?:\.\d{1,4})?$/.test(s)||
           (/mcc/i.test(k)&&/^\d{3}(?:,\d{3}){1,255}$/.test(s))){
            kept++;return typeof x==='string'?s:x;
        }
        return hide();
    }
    let tree;
    if(format==='xml'){
        if(typeof raw!=='string')invalid();
        tree=parseXML(raw);
    }else if(format==='map'&&raw instanceof Map){
        tree=Object.create(null);
        raw.forEach((v,k)=>{if(typeof k!=='string')invalid();tree[k]=v;});
    }else tree=typeof raw==='string'?JSON.parse(raw):raw;
    if(tree&&typeof tree==='object'&&Object.keys(tree).length===1&&Object.prototype.hasOwnProperty.call(tree,section))
        tree=tree[section];
    const value=clean(tree,section,0);
    if(!kept&&!hidden&&(value==null||value===''||typeof value==='object'&&!Object.keys(value).length))return {state:'empty'};
    const result={state:'received',value,hidden,kept};
    if(includeTree)result.tree=tree;
    const hints=require('./backend').hints(section,tree);
    if(hints)result.hints=hints;
    if(section==='routing_table')result.metrics=require('./ip-tools').analyze(tree,routeKey);
    return result;
}
function esc(s){
    return String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'\ufffd').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
// Uniform field nodes also allow attribute keys, namespaces and repeated values.
function xml(v){
    if(v===null)return '<null/>';
    if(Array.isArray(v))return '<list>'+v.map(x=>'<item>'+xml(x)+'</item>').join('')+'</list>';
    if(typeof v==='object')return '<object>'+Object.keys(v).map(k=>'<field name="'+esc(k)+'">'+xml(v[k])+'</field>').join('')+'</object>';
    return '<value type="'+typeof v+'">'+esc(v)+'</value>';
}
module.exports={sanitize,xml};
