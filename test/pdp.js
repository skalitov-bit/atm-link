'use strict';
const assert=require('assert');
const API=require('../apps/atm_link/pdp'),C=require('../apps/atm_link/connectivity');
const addr='192.0.2.89',ip='2001:db8::9',server='192.0.2.35';
const v={ipSummary:C.addresses([{iPAddress:ip}]),ipObservedAt:1001};
const stash={publicApn:{name:'example.apn',address:addr},configuredValues:{apn:'EXAMPLE.apn'},
    resolvers:[server],jobs:{d035:{state:'ok',at:1222,_REQUEST:'22 D0 35',_RESPONSE:'62 D0 35 01',STAT:{STAT_IP_ADRESSE_TEXT:ip}},
    e405:{at:1050,_REQUEST:'22 E4 05',_RESPONSE:'62 E4 05 41'}}};
const link={at:1300,publicApn:{state:'ok',apn:'named',ip:'ipv4',at:1050},
    lastConnection:{state:'ok',ip:'ipv6',at:1222,publicMatch:'different',mguMatch:'same'},
    internet:{resolverCounts:{state:'read',at:1300,ipv4:1,ipv6:0}},
    ipSummary:v.ipSummary,backendDiagnostics:{modem:{configuration:{}}}};
const safe=API.summarize(link,v,stash,{interfaces:689,at:1000});
const full=API.personal(safe,stash);
assert.strictEqual(safe.atm2.activeCids.items,null);
assert.strictEqual(safe.atm2.contexts.items,null);
assert.strictEqual(safe.access.at,'noKnownReader');
assert.strictEqual(safe.access.commandsSent,false);
assert.strictEqual(safe.comparison.publicVsService,'unavailable');
assert.strictEqual(safe.comparison.publicVsConfigured,'same');
assert.strictEqual(safe.comparison.readGapMs,172);
assert.strictEqual(safe.outcome,'differentAddresses');
assert.strictEqual(safe.atmInternet,'unverified');
assert.strictEqual(full.mgu.dataCommunication.values[0],ip);
assert.strictEqual(full.reads.E405.receivedAt,1050);
assert.strictEqual(full.mgu.resolvers.values[0],server);
assert.strictEqual(full.atm2.lastIp.address,ip);
assert(!JSON.stringify(safe).match(/example\.apn|192\.0|db8|responseHex/i));
link.publicApn.apn='inactive';
assert.strictEqual(API.summarize(link,v,stash).outcome,'lastWithInactivePublic');
assert.strictEqual(API.summarize(link,v,stash).comparison.publicVsConfigured,'unavailable');
link.lastConnection.ip='unspecified';
assert.strictEqual(API.summarize(link,v,stash).outcome,'noLastAddress');
link.lastConnection={state:'timeout'};
link.publicApn={state:'rejected',nrc:49};
const partial=API.summarize(link,{}, {},null,{state:'different'});
assert.strictEqual(partial.access.ril,'unverified');
assert.strictEqual(partial.reads.E405.nrc,49);
assert.strictEqual(partial.reads.D035.receivedAt,undefined);
assert.strictEqual(partial.outcome,'lastUnknown');
console.log('PDP/APN: timing, source attribution, partial reads, public/configured comparison, masking OK');
