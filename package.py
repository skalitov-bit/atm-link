"""Package the compiled ID7 OAP app as an offline MGU Store source."""
import hashlib, io, json, os, re, shutil, tarfile, zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from verify_tool import verify_tool
root=Path(__file__).resolve().parent
app=root/'apps/atm_link'
spec=json.loads((app/'app.json').read_text('utf8'))
schema=json.loads((app/'schema.js').read_text('utf8').split('module.exports = ',1)[1].strip().rstrip(';'))
ver=spec['version']
ident=spec['id']
folder=root/'release'
folder.mkdir(exist_ok=True)
asset=root/'dist'/(ident+'@'+ver+'.tgz')
icon=(app/'icon.png').read_bytes()
sha=lambda data:hashlib.sha256(data).hexdigest()
catalog_path=os.getenv('MGU_SOMEIP_CATALOG')
if catalog_path:
    db=json.loads(Path(catalog_path).read_text('utf-8-sig'))
    for name,s in schema['services'].items():
        iface=s['iface']
        assert set(s['instances']) <= db['instanceIDs'][iface].keys()
        for f in s['fields']:
            item=db['interfaces'][iface]['fields'][f]
            assert 'getter' in item and 'notifier' in item
            if f=='profiles':
                assert item['dimension']==1 and item['arrayMaxLength']==255
                fields={x['name']:x['dataRef'].split('.')[-1] for x in db['datatypes'][item['dataRef']]['members']}
                assert fields['profileStatus']=='CSimProfileStatus' and fields['lockStatus']=='CSimProfileLockStatus'
            assert item['dataRef'].split('.')[-1]==schema['types'][name+'.'+f]
    for enum,values in schema['enums'].items():
        assert any(z.get('name')==enum.removeprefix('ACM') and z.get('items')==values for z in db['datatypes'].values()),enum
    cm='de.bmw.infotainment.telematic.certificatemanager.CertificateManager'
    attr=db['interfaces'][cm]['fields']['allCertificates']
    assert '1' in db['instanceIDs'][cm] and 'getter' in attr and attr['arrayMaxLength']==255
    assert [r['name'] for r in db['datatypes'][attr['dataRef']]['members']]==['certName','validTo','cert']
    acm=db['interfaces'][schema['services']['ACM']['iface']]['methods']['getTransferCount']
    assert not acm['inputs'] and acm['outputs'][0]['name']=='transferCounts'
    assert [x['name'] for x in db['datatypes'][acm['outputs'][0]['dataRef']]['members']]==['appName','deviceType','downloadedBytes','uploadedBytes']
    cert='de.bmw.infotainment.systemfunctions.diagnostics.job.Security.DiagcertificateManagement'
    assert 'Inst1' in db['instanceIDs'][cert]
    method=db['interfaces'][cert]['methods']['StatusCertificateManagementReadoutStatus']
    assert [v['name'] for v in method['inputs']]==['handleIn']
    assert [v['name'] for v in method['outputs']][:8]==['AppErrorType','handleOut','STAT_CERTIFICATES','STAT_BINDINGS','STAT_OTHER_BINDINGS','STAT_ONLINE_CERTIFICATES','STAT_ONLINE_BINDINGS','STAT_CERTIFICATE_COUNT_WERT']
    for v in method['outputs'][2:7]:
        assert set(db['datatypes'][v['dataRef']]['items'].values())=={0,1,2,3,4,5,6,7,255}
    dumm=db['interfaces']['de.bmw.infotainment.telematic.dumm.DUMM']['events']['transferFinished']
    assert dumm['selective'] and dumm['outputs'][2]['name']=='responseParameter'
    assert {'errorCode','httpResponseCode','downloadedBytes','uploadedBytes'} <= {p['name'] for p in db['datatypes'][dumm['outputs'][2]['dataRef']]['members']}
    trace='de.bmw.infotainment.systemfunctions.diagnostics.job.SysInfra.DiagSysInfraLogTrace'
    assert 'Inst1' in db['instanceIDs'][trace]
    method=db['interfaces'][trace]['methods']['StatusInternalTrace']
    assert [x['name'] for x in method['inputs']]==['handleIn']
    assert [x['name'] for x in method['outputs']][:3]==['AppErrorType','handleOut','STAT_INTERNAL_TRACE']
    assert db['datatypes'][method['outputs'][0]['dataRef']]['items']['DF_OK']==256
    assert set(db['datatypes'][method['outputs'][2]['dataRef']]['items'].values())=={0,1,2,3,4,255}
    tasu='com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu'
    assert 'SystemFunctionsInternalTasuInst1' in db['instanceIDs'][tasu]
    assert 'sendTasuRequest' in db['interfaces'][tasu]['methods']
    assert 'sendTasuResponse' in db['interfaces'][tasu]['events']
    ecu='de.bmw.infotainment.telematic.ecall.ProvisioningTelematicECU'
    if ecu in db['interfaces']:
        assert db['interfaces'][ecu]['serviceId']==45212 and '1' in db['instanceIDs'][ecu]
    prov=db['interfaces'][schema['services']['Provisioning']['iface']]['methods']
    iface=db['interfaces'][schema['services']['Provisioning']['iface']]
    for service,mid in ((ecu,1),(schema['services']['Provisioning']['iface'],11)):
        if service not in db['interfaces']:continue
        method=db['interfaces'][service]['methods']['updateProvisioning']
        assert method['methodId']==mid and method['outputs']==[] and method['reliable']
        assert [x['name'] for x in method['inputs']]==['cause']
        cause=db['datatypes'][method['inputs'][0]['dataRef']]
        assert cause['enumWidth']==1 and cause['items']['USER_UPDATE']==0
    assert iface['serviceId']==45152 and all('getter' in iface['fields'][k] for k in ('updateStartable','isTestOTA','provisioningUpdateState'))
    assert {'getter','notifier'} <= iface['fields']['provisioningDataState'].keys()
    assert prov['getValueJSON']['inputs'][0].get('arrayMaxLength',2)>=2
    assert all('getter' in iface['fields'][f] for f in ['otaID','provisioningAttributes'])
    assert prov['setFilterForProvisioningData']['inputs'][0]['arrayMaxLength']>=40
    for fmt in ['XML','JSON','Map']:
        assert [x['name'] for x in iface['events']['provisioningData'+fmt]['outputs']]==['section','data']
    for method in ('getValueJSON','getValue'):
        specMethod=prov[method]
        assert [x['name'] for x in specMethod['inputs']]==['expression']
        assert [x['name'] for x in specMethod['outputs']]==['value','errorInfo']
        assert specMethod['inputs'][0].get('dimension',0)==int(method=='getValueJSON')
        assert db['datatypes'][specMethod['outputs'][1]['dataRef']]['items']==dict(NO_ERROR=0,INVALID_EXPRESSION=1,NOT_YET_AVAILABLE=2)
    nad=db['interfaces'][schema['services']['Telephone']['iface']]['fields']['nadInfo']['dataRef']
    nad=next(x['dataRef'] for x in db['datatypes'][nad]['members'] if x['name']=='nadInfoStructure')
    assert {'imsi','imei','smcc','smnc'} <= {x['name'] for x in db['datatypes'][nad]['members']}
    print('Local ID7 catalog matched all requested fields, instances and enums')
payload=asset.read_bytes()
with tarfile.open(fileobj=io.BytesIO(payload),mode='r:gz') as t:
    assert all(x.name.startswith('package/') or x.name=='package' for x in t)
    assert all((x.isdir() or x.isfile()) and '..' not in x.name.split('/') for x in t)
    assert not any('/node_modules/' in x.name or '/test/' in x.name or 'someip-interfaces.json' in x.name for x in t)
    def member(n):return t.extractfile('package/'+n).read()
    def data(n):return json.loads(member(n))
    for f in t:
        if f.name.endswith('.json'):json.loads(t.extractfile(f).read())
        if f.name.endswith('.xml'):ET.fromstring(t.extractfile(f).read())
    meta=data('package.json')
    assert (meta['name'],meta['version'],meta['mguHmi'])==(ident,ver,['ID7'])
    assert 'mguAppStartType' not in meta and meta['oapAppSettings']['visibility']=='FOREGROUND'
    assert data('config/base.json')['rhmiLoadingEnabled']
    assert member(meta['main'])==(app/'main.js').read_bytes()
    for f in app.glob('*.js'):
        if f.name!='main.js':assert member('javascript/'+f.name)==f.read_bytes()
    assert data('rhmiData/application.json')['application']['name']==ident
    assert member('rhmiData/variantGroups/Common/images/'+ident+'_icon.png')==icon
    m=data('manifest.json')['proxies']
    assert m['de.bmw.infotainment.telematic.ecall.ProvisioningTelematicECU']=={'instances':'1','methods':['updateProvisioning']}
    for group in schema['services'].values():
        p=m[group['iface']]
        expected={f:'rs' for f in group['fields']}
        if group==schema['services']['Provisioning']:
            expected.update(otaID='r',provisioningAttributes='r')
            assert set(p['broadcasts'])=={'provisioningDataJSON','provisioningDataXML','provisioningDataMap'}
        assert p['attributes']==expected
        assert p['instances']==(group['instances'] if len(group['instances'])>1 else group['instances'][0])
    assert m['de.bmw.infotainment.systemfunctions.diagnostics.job.Security.DiagcertificateManagement']==dict(instances='Inst1',methods=['StatusCertificateManagementReadoutStatus'])
    assert m['de.bmw.infotainment.telematic.certificatemanager.CertificateManager']==dict(instances='1',attributes={'allCertificates':'r'})
    assert m['de.bmw.infotainment.telematic.dumm.DUMM']==dict(instances='1',broadcasts=['transferFinished'])
    assert m[schema['services']['ACM']['iface']]['methods']==['getTransferCount']
    assert set(m[schema['services']['Provisioning']['iface']]['methods'])=={'getValue','getValueJSON','setFilterForProvisioningData','updateProvisioning'}
    assert m['com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu']==dict(
        instances='SystemFunctionsInternalTasuInst1',methods=['sendTasuRequest'],broadcasts=['sendTasuResponse'])
    assert m['de.bmw.infotainment.systemfunctions.diagnostics.job.SysInfra.DiagSysInfraLogTrace']==dict(instances='Inst1',methods=['StatusInternalTrace'])
    ui=member('rhmiData/uiDescriptions/ID7/uiDescription.json')
    for key in ['VIEW','MAIN','PAGE','REPORT','LINE','SAVE','REMOVE','QR']:assert b'"'+key.encode()+b'"' in ui
    assert 'Снимок' in data('rhmiData/variantGroups/Common/texts/ru_RU.json').values()
    for f in t:
        if f.name.endswith('.js'):
            b=t.extractfile(f).read()
            assert not re.search(rb'(?i)C:\\Users\\|WB[A-Z0-9]{15}\b|-----BEGIN PRIVATE KEY',b)
            for mod in re.findall(rb"""require\(['"](\./[^'"]+)['"]\)""",b):
                dep=f.name.rsplit('/',1)[0]+'/'+mod.decode()[2:]
                if dep.endswith('/kit/mgu') and '/kit/kit/' in dep:continue
                if dep.endswith('.json'):assert dep in t.getnames(),dep
                else: assert dep+'.js' in t.getnames(),dep
desc={'id':ident,'kind':'app','title':spec['title'],'version':ver,
      'description':spec['description'],'mguHmi':['ID7'],'uninstallable':True,
      'icon':'atm_link.png','iconSha256':sha(icon),
      'artifact':{'name':asset.name,'url':asset.name,'size':len(payload),'sha256':sha(payload)}}
native=root/'native'/'atm-link-report'
component=json.loads((native/'component.json').read_text('utf8'))
assert component['id']=='atm-link-report' and component['kind']=='tool'
# As in hu artifact, the deployment manifest describes the packed bytes.
manifest={k:component[k] for k in ('id','kind','version','title','description')}
manifest['files']=[]
manifest['units']=[]
content={'component.json':None}
for entry in component['files']:
    data=(native/entry['from']).read_bytes()
    content['files/'+entry['path']]=data
    manifest['files'].append(dict(path=entry['path'],mode=entry['mode'],sha256=sha(data)))
for unit in component['units']:
    content['units/'+unit['name']]=(native/unit['from']).read_bytes()
    manifest['units'].append(dict(name=unit['name']))
manifest.update(enable=component['enable'],recmgr=component.get('recmgr',[]),
                restart=component['restart'],mguHmi=component['mguHmi'])
content['component.json']=(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n').encode()
assert set(content)=={p.relative_to(native).as_posix() for p in native.rglob('*') if p.is_file()}
toolName=component['id']+'@'+component['version']+'.tgz'
import gzip
buf=io.BytesIO()
with gzip.GzipFile(fileobj=buf,mode='wb',mtime=0) as gz,tarfile.open(fileobj=gz,mode='w',format=tarfile.USTAR_FORMAT) as t:
    for name,b in content.items():
        assert b'\r' not in b
        info=tarfile.TarInfo(name)
        info.size=len(b)
        info.mode=0o644
        t.addfile(info,io.BytesIO(b))
toolData=buf.getvalue()
(root/'dist'/toolName).write_bytes(toolData)
verify_tool(root/'dist'/toolName)
desc.update(author='skalitov-bit',highest=ver,texts={'ru':{'title':'ATM Link','description':spec['description']}},
    requires={component['id']:component['version']})
desc['description']='Request a Provisioning update for ATM2 or MGU, compare ATM2 IDs and export the OTA history via QR. Network interfaces require direct confirmation.'
tool={k:component[k] for k in ('id','title','kind','description','version','mguHmi','uninstallable','requires')}
tool.update(author='skalitov-bit',highest=tool['version'],
    texts={'ru':{'title':tool['title'],'description':'Передача полного отчёта ATM Link по QR через точку доступа автомобиля.'}},
    artifact={'name':toolName,'url':toolName,'size':len(toolData),'sha256':sha(toolData)})
catalog={'schema':2,'components':[desc,tool]}
def encode():return (json.dumps(catalog,ensure_ascii=False,indent=2)+'\n').encode()
for dataBlob in [toolData,payload]:
    with tarfile.open(fileobj=io.BytesIO(dataBlob)) as archive:
        for f in archive:
            if f.isfile():
                raw=archive.extractfile(f).read().lower()
                assert all(x not in raw for x in [b'logger-share',b'logger log transfer',b'8768/control',b'j.compact(']),f.name
zipname=folder/('ATM-Link-'+ver+'-USB.zip')
pre='mgu-repo/atm-link/'
with zipfile.ZipFile(zipname,'w',zipfile.ZIP_DEFLATED) as z:
    z.write(root/'offline/ATM-Link-DLT.html','ATM-Link-DLT.html')
    z.writestr(pre+'catalog.json',encode())
    z.writestr(pre+asset.name,payload)
    z.writestr(pre+toolName,toolData)
    z.writestr(pre+desc['icon'],icon)
with zipfile.ZipFile(zipname) as z:
    assert z.testzip() is None
    local=json.loads(z.read(pre+'catalog.json'))
    assert local==catalog
    for d in local['components']:
        a=d['artifact'];b=z.read(pre+a['url'])
        assert len(b)==a['size'] and sha(b)==a['sha256']
    assert sha(z.read(pre+desc['icon']))==desc['iconSha256']
for item in catalog['components']:
    a=item['artifact']
    a['url']='https://github.com/skalitov-bit/atm-link/releases/download/v'+ver+'/'+a['name'].replace('@','%40')
(root/'catalog.json').write_bytes(encode())
(root/'atm_link.png').write_bytes(icon)
srcname=folder/('ATM-Link-'+ver+'-src.zip')
with zipfile.ZipFile(srcname,'w',zipfile.ZIP_DEFLATED) as z:
    paths=[root/s for s in ('BUILD.md','README.md','OTA.md','OTA-Transport.md','DUMM-contracts.json','ota-requests.png','test/ota-history.js','audit_dumm.py','test/ota.js','ota.png','icon.js','package.py','verify_tool.py','test/check.js','test/connectivity.js','test/backend.js','test/ip-diagnostics.js','test/modem.js','test/route-capture.js','RouteCapture.md','route-capture.png','Modem.md','modem.png','Network.md','confirm-share.png','routes.png','timeline.png','Backend.md','necema.png','ip-dns.png','Connectivity.md','connectivity.png','traffic.png','test/provisioning.js','test/personal.js','test/internet.js','Internet.md','internet.png','test/status-lesen.js','status-lesen.png','test/last-connection.js','test/pdp.js','test/service-channel.js','Service-APN.md','service-channel.png','PDP-APN.md','pdp-apn.png','D035.md','d035.png','test/prov-diagnostics.js','mgu-sections.png','test/atm-provisioning.js','test/tasu.js','test/sim-evidence.js','SIM.md','sim-check.png','TASU.md','prg-review.json','ATM-Provisioning.md','test/signals.js','test/render.js','test/diagnostics.js','test/transfer.js','test/esim.js','test/d26e.js','test/localization.js','test/subscription.js','test/registration.js','test/dlt.js','test/inbox.js','test/networks.js','test/b7f314.js','B7F314.md','test/ntrm.js','NTRM.md','offline/ATM-Link-DLT.html','preview.png','report.png','diagnostics.png','catalog.json','atm_link.png')]
    for top in [root/'kit',root/'apps',root/'native']:
        paths += [p for p in top.rglob('*') if p.is_file() and '__pycache__' not in p.parts]
    for p in sorted(paths):z.write(p,p.relative_to(root).as_posix())
with zipfile.ZipFile(srcname) as z:assert z.testzip() is None
print('USB catalog and TGZ verified:',asset.name,len(payload),sha(payload))
