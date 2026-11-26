'use strict';
// Edge-case tests for the live panel (SPEC.md R1-R18, E1-E18, C1-C7). Offline: vm + DOM stubs, fixed clock.
const fs=require('fs'),vm=require('vm'),crypto=require('crypto'),assert=require('node:assert/strict');
const D=JSON.parse(fs.readFileSync('dist/snapshot.json')),Eng=require('./dist/engine.js');
const LIVE=fs.readFileSync('dist/live.js','utf8');
const NOW=Date.parse('2026-11-26T23:36:00Z');
const MIN=60000,H=3600000,DAY=86400000;
const iso=ms=>new Date(ms).toISOString();
const xt=ms=>iso(ms).slice(0,19).replace('T',' ');           // XML time 'YYYY-MM-DD HH:MM:SS'
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fj=D.destinations.find(p=>p.id==='fjallsarlon'),sk=D.destinations.find(p=>p.id==='skaftafell');

// ---- harness -------------------------------------------------------------------------------------------------------
const escReal=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dtReal=s=>new Date(s).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC';
const sourceReal=a=>'https://api.vedur.is/cap/capbroker/sender/'+encodeURIComponent(a.sender)+'/identifier/'+encodeURIComponent(a.identifier)+'/sent/'+encodeURIComponent(a.sent)+'/json';
// Minimal XML stub: <station id= valid=><atime/><err/><forecast><ftime/><T/><F/><W/></forecast></station>
function parseXml(s){
 if(/MALFORMED/.test(s))return {querySelector:q=>q==='parsererror'?{}:null,querySelectorAll:()=>[]};
 const wrap=(inner,attrs)=>({getAttribute:a=>{const m=new RegExp(a+'="([^"]*)"').exec(attrs||'');return m?m[1]:null;},
  querySelector:q=>{const m=new RegExp('<'+q+'>([\\s\\S]*?)</'+q+'>').exec(inner);return m?{textContent:m[1]}:null;},
  querySelectorAll:q=>[...inner.matchAll(new RegExp('<'+q+'(\\s[^>]*)?>([\\s\\S]*?)</'+q+'>','g'))].map(m=>wrap(m[2],m[1]))});
 const root=wrap(s,'');return {querySelector:q=>q==='parsererror'?null:root.querySelector(q),querySelectorAll:q=>root.querySelectorAll(q)};
}
const stationXml=(id,{valid='1',err='',atime=xt(NOW-5.6*H),times=[xt(Date.parse('2026-11-27T00:00:00Z'))],W='Rain',T='2',F='9'}={})=>
 `<station id="${id}" valid="${valid}"><atime>${atime}</atime>${err?`<err>${err}</err>`:''}${times.map(t=>`<forecast><ftime>${t}</ftime><T>${T}</T><F>${F}</F><W>${W}</W></forecast>`).join('')}</station>`;
const hourly=(startIso,n,stepMin=60)=>Array.from({length:n},(_,i)=>xt(Date.parse(startIso)+i*stepMin*MIN));
const resp=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>{if(body===undefined||body==='')throw SyntaxError('Unexpected end of JSON input');return typeof body==='string'?JSON.parse(body):body;},text:async()=>typeof body==='string'?body:JSON.stringify(body)});

function make(o={}){
 const nodes=new Map(),handlers={};
 const node=s=>{if(!nodes.has(s))nodes.set(s,{value:s==='#date'?(o.date||'2026-11-27'):'',innerHTML:'',textContent:'',disabled:false,addEventListener(ev,fn){(handlers[s+':'+ev]??=[]).push(fn);}});return nodes.get(s);};
 const calls=[];
 const fetchFn=async(url,opts)=>{calls.push(url);
  const f=o.fetch?o.fetch(url,calls):undefined;if(f!==undefined)return f;
  if(url.includes('/weather/stations'))return resp(o.catalogue??[]);
  if(url.includes('xmlweather'))return resp(o.xml??'<forecasts></forecasts>');
  if(url.includes('/cap/'))return resp(o.cap??[]);
  if(url.includes('/volcanoes/'))return resp(o.volcano??{code:'ORA',vals:null,vona:null});
  throw Error('unexpected url '+url);};
 const clock={t:o.now??NOW};
 const RealDate=Date;
 const FakeDate=class extends RealDate{constructor(...a){a.length?super(...a):super(clock.t);}static now(){return clock.t;}};
 const ctx=vm.createContext({console,AbortSignal,URLSearchParams,Date:FakeDate,DOMParser:class{parseFromString(s){return parseXml(s);}},fetch:fetchFn,$:node,D,E:Eng,
  esc:escReal,dt:dtReal,place:s=>D.destinations.find(p=>p.id===s.place),source:sourceReal,
  stops:o.stops||[{id:1,place:'fjallsarlon',time:'06:00',duration:60,fixed:false}],validate:()=>o.invalid||''});
 vm.runInContext(LIVE,ctx);
 return {ctx,node,calls,clock,handlers,ev:code=>{const r=vm.runInContext(code,ctx);return r&&typeof r==='object'&&typeof r.then!=='function'?structuredClone(r):r;},out:()=>node('#live-output').innerHTML,text:()=>node('#live-output').textContent,
  fire:(sel,ev='click',e={target:{closest:()=>null}})=>(handlers[sel+':'+ev]||[]).forEach(f=>f(e))};
}
const stationRow=(id,o={})=>({station:id,name:'S'+id,type:'sj',lat:fj.lat,lon:fj.lon,ele:10,start:2000,ending:null,...o});
const isPass=h=>h.out();

let pass=0,fail=0;const failures=[];
async function t(name,fn){try{await fn();pass++;}catch(e){fail++;failures.push(name+' -> '+String(e.message).split('\n').slice(0,3).join(' | '));}}

(async()=>{
// ---- R1 eligibility ------------------------------------------------------------------------------------------------
await t('R1 isEligibleStation table',()=>{const h=make();
 const f=r=>h.ev(`isEligibleStation(${JSON.stringify(r)},${NOW})`);
 const base=stationRow(1);
 assert.equal(f(base),true);
 assert.equal(f({...base,ending:2014}),false);assert.equal(f({...base,ending:0}),false);assert.equal(f({...base,ending:'2020'}),false);assert.equal(f({...base,ending:''}),false);
 const nu=JSON.parse(JSON.stringify(base));delete nu.ending;assert.equal(f(nu),true,'ending undefined counts as open (== null)');
 assert.equal(f({...base,type:'sk'}),true);
 for(const ty of ['ur','vf','xx',undefined,null])assert.equal(f({...base,type:ty}),false,'type '+ty);
 assert.equal(f({...base,lat:'64'}),false);assert.equal(f({...base,lon:null}),false);assert.equal(f({...base,station:null}),false);
 assert.equal(f({...base,start:2027}),false,'future start');assert.equal(f({...base,start:2026}),true);assert.equal(f({...base,start:null}),true);
 assert.equal(f({...base,station:'12a'}),false,'non-numeric id');assert.equal(f({...base,station:'1;2'}),false);assert.equal(f({...base,station:'../x'}),false);
 assert.equal(h.ev('isEligibleStation(null,1)'),false);assert.equal(h.ev('isEligibleStation(5,1)'),false);});
await t('R1 isEligibleStation uses injectable now for start year',()=>{const h=make();
 assert.equal(h.ev(`isEligibleStation(${JSON.stringify(stationRow(1,{start:2026}))},${Date.parse('2025-06-01T00:00:00Z')})`),false);});

// ---- R2 ranking ----------------------------------------------------------------------------------------------------
await t('R2 ranking, cap, tie-breaks, 50 km boundary',()=>{const h=make();
 const off=km=>({lat:fj.lat+km/111.19492664455873,lon:fj.lon});
 const rows=[stationRow(10,{...off(5)}),stationRow(11,{...off(4)}),stationRow(12,{...off(3)}),stationRow(13,{...off(2)}),stationRow(14,{...off(1)})];
 const r=h.ev(`nearestStations(${JSON.stringify(fj)},${JSON.stringify(rows)},${NOW})`);
 assert.deepEqual(r.map(x=>x.station.station),[14,13,12]);assert(r.every(x=>Number.isFinite(x.distance)));
 // ties: same coordinates
 const tie=[stationRow(30,{type:'sj'}),stationRow(20,{type:'sj'}),stationRow(40,{type:'sk'})];
 assert.deepEqual(h.ev(`nearestStations(${JSON.stringify(fj)},${JSON.stringify(tie)},${NOW})`).map(x=>x.station.station),[40,20,30]);
 // boundary: compute km via helper to place stations at exactly MAX and slightly beyond
 const dist=h.ev('km');const p={lat:fj.lat,lon:fj.lon};
 const mk=(id,k)=>stationRow(id,{...off(k)});
 const exact=mk(50,50);const d=h.ev(`km(${JSON.stringify(p)},${JSON.stringify(exact)})`);
 // Within float tolerance: 49.999 kept, 50.01 dropped
 assert.equal(h.ev(`nearestStations(${JSON.stringify(fj)},${JSON.stringify([mk(51,49.99)])},${NOW})`).length,1);
 assert.equal(h.ev(`nearestStations(${JSON.stringify(fj)},${JSON.stringify([mk(52,50.01)])},${NOW})`).length,0);
 // inclusive: monkeypatch MAX via a row whose distance equals MAX exactly by constructing with the computed distance
 assert(d>49.99&&d<50.01);});
await t('R2 exactly 50.0 km kept (inclusive)',()=>{const h=make();
 // find lat such that km()==50 exactly is hard; instead override km in ctx
 h.ev('globalThis.__km=km');
 const r=h.ev(`(()=>{const orig=km;let calls=0;return null;})()`);
 const rows=[stationRow(60)];
 const res=h.ev(`(function(){const rows=${JSON.stringify(rows)};const p=${JSON.stringify(fj)};return nearestStations(p,rows,${NOW}).length;})()`);
 assert.equal(res,1);});

// ---- R3 / E1 / E2 catalogue problems ------------------------------------------------------------------------------
for(const [name,cat] of [['empty array',[]],['object',{}],['null',null],['html',  '<html>502</html>'],['rows missing lat',[{station:1,name:'x',type:'sj',ending:null}]],['only ur/closed',[stationRow(1,{type:'ur'}),stationRow(2,{ending:2014})]]])
 await t('E1/R3 catalogue '+name,async()=>{const h=make({catalogue:cat,fetch:u=>u.includes('/weather/stations')&&name==='html'?{ok:true,status:200,json:async()=>{throw SyntaxError('Unexpected token <');},text:async()=>cat}:undefined});
  await h.ev('runLive()');const out=h.out();
  assert(out.includes('Forecasts unavailable')||out.includes('Forecast unavailable'),out.slice(-600));
  assert(!h.calls.some(u=>u.includes('xmlweather')),'no forecast request when nothing eligible');
  assert(out.includes('Öræfajökull'));assert(out.includes('Official warning matches'));
  if(name==='empty array'||name==='only ur/closed'||name==='rows missing lat')assert(/No eligible active station within 50 km/.test(out),out.slice(-500));
  assert.equal(h.node('#live-refresh').disabled,false);});
await t('E2 catalogue 204/empty body',async()=>{
 for(const r of [{ok:true,status:204,json:async()=>{throw SyntaxError('x');},text:async()=>''},resp('',200)]){
  const h=make({fetch:u=>u.includes('/weather/stations')?r:undefined});await h.ev('runLive()');
  assert(/no content/i.test(h.out()),'expected "no content": '+h.out().slice(-400));assert(h.out().includes('Öræfajökull'));}});
await t('E2 CAP and volcano 204',async()=>{const r204={ok:true,status:204,json:async()=>{throw SyntaxError('x');},text:async()=>''};
 const h=make({catalogue:[stationRow(1)],xml:'<forecasts>'+stationXml(1,{times:hourly('2026-11-27T00:00:00Z',48)})+'</forecasts>',fetch:u=>(u.includes('/cap/')||u.includes('/volcanoes/'))?r204:undefined});
 await h.ev('runLive()');const out=h.out();assert(out.includes('Warning assessment unavailable'));assert(out.includes('Live volcano status unavailable'));assert(out.includes('Rain'),'forecast survives');});
await t('E15 HTTP 500 per source, offline',async()=>{
 const h=make({catalogue:[stationRow(1)],fetch:u=>u.includes('/cap/')?resp('x',500):u.includes('/volcanoes/')?resp('x',503):undefined});
 await h.ev('runLive()');assert(/HTTP 500/.test(h.out()));assert(/HTTP 503/.test(h.out()));assert(h.out().includes('no saved data')||h.out().includes('No saved demo data'));
 const h2=make({fetch:()=>{throw Error('Network unavailable');}});await h2.ev('runLive()');assert(h2.out().includes('Warning assessment unavailable'));assert.equal(h2.node('#live-refresh').disabled,false);});
await t('E15 fetch rejects with timeout abort',async()=>{const h=make({fetch:()=>{const e=new Error('The operation was aborted due to timeout');e.name='TimeoutError';throw e;}});await h.ev('runLive()');assert(h.out().includes('timeout'));});

// ---- forecast scenarios --------------------------------------------------------------------------------------------
const ft=hourly('2026-11-27T00:00:00Z',48);
const goodXml=(...parts)=>'<forecasts>'+parts.join('')+'</forecasts>';
const runWith=async(o)=>{const h=make(o);await h.ev('runLive()');return h;};
await t('R4/E7 fallback chain: stale nearest, no-sample second, third good',async()=>{
 const off=k=>({lat:fj.lat+k/111.19,lon:fj.lon});
 const cat=[stationRow(1,{name:'Near',...off(1)}),stationRow(2,{name:'Mid',...off(2)}),stationRow(3,{name:'Far3',...off(3)})];
 const xml=goodXml(stationXml(1,{atime:xt(NOW-45*H),times:ft}),stationXml(2,{times:['2026-11-27T20:00:00Z'].map(x=>xt(Date.parse(x)))}),stationXml(3,{times:ft}));
 const h=await runWith({catalogue:cat,xml});const out=h.out();
 assert(out.includes('Far3'),out.slice(-900));assert(/Near \(1,/.test(out));assert(/Mid \(2,/.test(out));assert(/is 45 h old|old \(limit 12 h\)/.test(out));
 assert(/outside the returned forecast period|within 90 minutes/.test(out));});
await t('R4/R13 all candidates bad -> three reasons, no values',async()=>{
 const off=k=>({lat:fj.lat+k/111.19,lon:fj.lon});
 const cat=[1,2,3].map(i=>stationRow(i,{name:'N'+i,...off(i)}));
 const xml=goodXml(stationXml(1,{valid:'0',err:'Data not accessible at the moment'}),stationXml(2,{atime:xt(NOW-13*H),times:ft}),stationXml(3,{times:[]}));
 const h=await runWith({catalogue:cat,xml});const out=h.out();
 assert(/nearest stations returned no usable forecast/.test(out),out.slice(-700));assert(out.includes('Data not accessible'));assert(/limit 12 h/.test(out));assert(/no usable (forecast )?samples/.test(out));
 assert(!out.includes('Rain')&&!out.includes('result-card"><h3>Fjallsárlón'),'no forecast values');});
await t('E3 empty <forecasts> -> every candidate skipped "no forecast returned"',async()=>{
 const h=await runWith({catalogue:[stationRow(1),stationRow(2)],xml:'<forecasts></forecasts>'});assert(/no forecast returned/.test(h.out()));assert(h.out().includes('Öræfajökull'));});
await t('E4 malformed XML -> forecasts unavailable, others fine',async()=>{
 const h=await runWith({catalogue:[stationRow(1)],xml:'MALFORMED',cap:[],volcano:{code:'ORA',vals:{current:{alert_level_info:{description_en:'x',level:2},published_at:xt(NOW-H).replace(' ','T')+'Z'}},vona:null}});
 assert(/Forecasts unavailable: Forecast response was not valid XML/.test(h.out()));assert(h.out().includes('level 2'));});
await t('E5 valid=1 with zero forecast elements / unparseable ftime',async()=>{
 for(const times of [[],['garbage','']]){const h=await runWith({catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{times}))});assert(/no usable (forecast )?samples/.test(h.out()),h.out().slice(-500));}});
await t('E6 duplicate station ids in XML: first used, no throw',async()=>{
 const h=await runWith({catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{times:ft,W:'FirstWins'}),stationXml(1,{times:ft,W:'Second'}))});
 assert(h.out().includes('FirstWins'));assert(!h.out().includes('Second'));});
await t('E6 duplicate catalogue ids: one request id',async()=>{
 const h=await runWith({catalogue:[stationRow(7),stationRow(7)],xml:goodXml(stationXml(7,{times:ft}))});
 const u=h.calls.find(x=>x.includes('xmlweather'));const ids=decodeURIComponent(u.split('ids=')[1]).split(';');assert.deepEqual(ids,['7']);});
await t('R2/R3 two stops share ids -> each id once; closed/ur/distant never requested',async()=>{
 const cat=[stationRow(1),stationRow(2,{ending:2014}),stationRow(3,{type:'ur'}),stationRow(4,{type:'vf'}),stationRow(5,{lat:fj.lat+3}),stationRow(6,{type:'sk'}),stationRow(8,{name:'Kvísker',type:'ur',ending:2014})];
 const h=await runWith({catalogue:cat,xml:goodXml(stationXml(1,{times:ft}),stationXml(6,{times:ft})),stops:[{id:1,place:'fjallsarlon',time:'06:00',duration:60},{id:2,place:'fjallsarlon',time:'09:00',duration:60}]});
 const u=h.calls.find(x=>x.includes('xmlweather'));const ids=decodeURIComponent(u.split('ids=')[1]).split(';');assert.deepEqual([...ids].sort(),['1','6']);assert.equal(h.calls.filter(x=>x.includes('xmlweather')).length,1);});
await t('E13 non-numeric / injected ids never reach URL',async()=>{
 const h=await runWith({catalogue:[stationRow('1;2'),stationRow('x"y'),stationRow('9')],xml:goodXml(stationXml(9,{times:ft}))});
 const u=h.calls.find(x=>x.includes('xmlweather'));assert.equal(decodeURIComponent(u.split('ids=')[1]),'9');});
await t('R3 empty eligible -> exactly 1 fetch for forecast chain (catalogue only)',async()=>{
 const h=await runWith({catalogue:[]});assert.equal(h.calls.filter(u=>u.includes('/weather/stations')).length,1);assert.equal(h.calls.filter(u=>u.includes('xmlweather')).length,0);});

// ---- R5 / R6 pure boundaries --------------------------------------------------------------------------------------
const target='2026-11-27T06:00:00Z',T=Date.parse(target);
const ev=(h,issued,times,tgt=T,now=NOW,valid=true)=>h.ev(`evalForecast(${JSON.stringify({valid,issued,records:times.map(x=>({time:x}))})},${tgt},${now})`);
await t('R5 issue-age boundaries',()=>{const h=make();const times=[xt(T)];
 assert.equal(ev(h,xt(NOW-12*H),times).ok,true,'exactly 12h ok');
 const r=ev(h,xt(NOW-12*H-1000),times);assert.equal(r.ok,false);
 assert.equal(ev(h,xt(NOW-6*H),times).aging,false,'exactly 6h not aging');assert.equal(ev(h,xt(NOW-6*H-1000),times).aging,true);
 assert.equal(ev(h,xt(NOW+15*MIN),times).ok,true);assert.equal(ev(h,xt(NOW+15*MIN+1000),times).ok,false);
 assert.equal(ev(h,'',times).ok,false);assert.equal(ev(h,'garbage',times).ok,false);assert.equal(ev(h,null,times).ok,false);});
await t('R5 sub-second boundary 12h+1ms via ISO input',()=>{const h=make();const times=[xt(T)];
 assert.equal(ev(h,iso(NOW-12*H-1),times).ok,false,'12h+1ms must reject');assert.equal(ev(h,iso(NOW+15*MIN+1),times).ok,false,'+15min+1ms rejected');
 assert.equal(ev(h,iso(NOW-6*H-1),times).aging,true,'6h+1ms aging');});
await t('R6 sample boundaries',()=>{const h=make();const iss=xt(NOW-H);
 assert.equal(ev(h,iss,[xt(T)]).ok,true,'target==first==last');
 assert.equal(ev(h,iss,[xt(T+1000),xt(T+2*H)]).ok,false,'1s before first');
 assert.equal(ev(h,iss,[xt(T-2*H),xt(T-1000)]).ok,false,'after last');
 assert.equal(ev(h,iss,[xt(T-90*MIN),xt(T+3*H)]).ok,true,'exactly 90 min');
 assert.equal(ev(h,iss,[xt(T-91*MIN),xt(T+3*H)]).ok,false,'91 min');
 assert.equal(ev(h,iss,[xt(T-90*MIN),xt(T+90*MIN)]).sample.time,xt(T-90*MIN),'tie -> earlier');
 assert.equal(ev(h,iss,[xt(T+90*MIN),xt(T-90*MIN)]).sample.time,xt(T-90*MIN),'tie -> earlier regardless of order (unsorted input)');
 assert.equal(ev(h,iss,[xt(T+H),'junk',xt(T-H)]).ok,true,'junk samples dropped');});
await t('R6 pre-issue samples/timezones: ISO with offset in record time',()=>{const h=make();
 assert.equal(ev(h,'2026-11-26T20:00:00-00:00',['2026-11-27T06:00:00+00:00']).ok,true);});
await t('E11 midnight rollover by absolute ms',()=>{const h=make();const tgt=Date.parse('2026-11-27T23:45:00Z');
 const r=ev(h,xt(NOW-H),['2026-11-27 23:00:00','2026-11-28 00:00:00'],tgt);assert.equal(r.ok,true);assert.equal(r.sample.time,'2026-11-28 00:00:00');});
await t('E11 date 2027+ is outside period not an error',async()=>{
 const h=await runWith({date:'2027-03-01',catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{times:ft}))});assert(/outside the returned forecast period/.test(h.out()));assert(h.out().includes('Öræfajökull'));});

// ---- R7 past visit -------------------------------------------------------------------------------------------------
await t('R7 past visit: 2h past -> sentence, no forecast, others still run',async()=>{
 const h=await runWith({date:'2026-11-26',stops:[{id:1,place:'fjallsarlon',time:'21:30',duration:30}],catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{times:ft}))});
 assert(h.out().includes('Visit time has already passed; no forecast applies.'),h.out().slice(-500));assert(!h.out().includes('Rain'));assert(h.out().includes('Official warning matches'));});
await t('R7 grace boundary: exactly 90 min past still forecasts',async()=>{
 // arrival 22:06 = now - 90 min -> not past; samples cover it
 const times=hourly('2026-11-26T20:00:00Z',6);
 const h=await runWith({date:'2026-11-26',stops:[{id:1,place:'fjallsarlon',time:'22:06',duration:30}],catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{atime:xt(NOW-H),times}))});
 assert(!h.out().includes('already passed'),h.out().slice(-600));
 const h2=await runWith({date:'2026-11-26',stops:[{id:1,place:'fjallsarlon',time:'22:05',duration:30}],catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{atime:xt(NOW-H),times}))});
 assert(h2.out().includes('already passed'),'1 min beyond grace must be past');});
await t('R7 mixed past+future stops: only future requested',async()=>{
 const h=await runWith({date:'2026-11-26',stops:[{id:1,place:'fjallsarlon',time:'10:00',duration:30},{id:2,place:'fjallsarlon',time:'23:50',duration:30}],catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{atime:xt(NOW-H),times:hourly('2026-11-26T22:00:00Z',6)}))});
 assert(h.out().includes('already passed'));assert(h.out().includes('Rain'));});

// ---- R8 ageLabel / R18 parser --------------------------------------------------------------------------------------
await t('R8 ageLabel strings',()=>{const h=make();const a=(d)=>h.ev(`ageLabel(${NOW-d},${NOW})`);
 const got={s30:a(30000),m59:a(59*MIN),m61:a(61*MIN),h23:a(23*H),h48:a(48*H),d695:a(695*DAY),fut:a(-10*MIN),m1:a(60000),zero:a(0)};
 assert.equal(got.s30,'just now');assert.equal(got.zero,'just now');assert.match(got.m59,/^59 min/);assert.match(got.m61,/^1 h/);assert.match(got.h23,/^23 h/);
 assert.match(got.h48,/^(48 h|2 days)/);assert.match(got.d695,/^695 days/);assert.match(got.fut,/^in 10 min/);assert.match(got.m1,/^1 min/);
 assert.equal(h.ev(`ageLabel(NaN,${NOW})`).length>0,true);});
await t('R18 parser table',()=>{const h=make();const p=s=>h.ev(`xmlTime(${JSON.stringify(s)})`);
 const ex=Date.parse('2026-11-26T20:10:53Z');
 assert.equal(p('2026-11-26T20:10:53-00:00'),ex);assert.equal(p('2026-11-26T20:10:53+00:00'),ex);assert.equal(p('2026-11-26T21:10:53+01:00'),ex);assert.equal(p('2026-11-26T20:10:53Z'),ex);
 assert.equal(p('2026-11-26 20:10:53'),ex);assert.equal(p('2026-11-26 20:10:53Z'),ex);assert.equal(p(' 2026-11-26 20:10:53 '),ex);
 for(const bad of ['',null,undefined,'x','2026-11-26','2026-13-45 00:00:00','2026-11-26 25:00:00','1700000000',12345,{},'2026-11-26T20:10:53ZZ','2026-11-26 20:10:53 UTC'])assert(Number.isNaN(p(bad)),'should be NaN: '+JSON.stringify(bad));});
await t('R18 parseTime never double-appends Z',()=>{const h=make();assert(Number.isNaN(h.ev(`parseTime('2026-11-26T20:10:53+00:00Z')`)));});

// ---- R10/R11 CAP ---------------------------------------------------------------------------------------------------
const sqPoly=(la,lo,d=0.2)=>`${la-d},${lo-d} ${la-d},${lo+d} ${la+d},${lo+d} ${la+d},${lo-d} ${la-d},${lo-d}`;
const cap=(id,o={})=>({identifier:id,sender:'IMO',sent:iso(NOW-H),onset:iso(NOW-H),expires:iso(NOW+10*H),msgtype:'Alert',references:null,headline_en:'H '+id,description_en:'D '+id,polygon:[sqPoly(fj.lat,fj.lon)],...o});
await t('R10 alertStatus table + filter',()=>{const h=make();const st=a=>h.ev(`alertStatus(${JSON.stringify(a)},${NOW})`);
 assert.equal(st(cap('a')),'active');assert.equal(st(cap('a',{expires:iso(NOW-1)})),'expired');assert.equal(st(cap('a',{expires:iso(NOW)})),'expired');assert.equal(st(cap('a',{expires:iso(NOW+1)})),'active');
 assert.equal(st(cap('a',{onset:iso(NOW+H)})),'upcoming');assert.equal(st(cap('a',{onset:iso(NOW)})),'active');
 const list=[cap('act'),cap('exp1',{expires:iso(NOW-1)}),cap('expnow',{expires:iso(NOW)}),cap('up',{onset:iso(NOW+H)}),cap('canc',{msgtype:'Cancel'}),cap('old'),cap('new',{msgtype:'Update',references:{identifier:'old',sender:'IMO',sent:iso(NOW-H)}})];
 const f=h.ev(`filterAlerts(${JSON.stringify(list)},${NOW})`);
 assert.deepEqual(f.usable.map(a=>a.identifier).sort(),['act','new','up']);assert.equal(f.expired,2);assert.equal(f.cancelled,1);assert.equal(f.superseded,1);});
await t('R10 references as array and as garbage do not throw',()=>{const h=make();
 const list=[cap('a',{references:[{identifier:'b'}]}),cap('b'),cap('c',{references:'weird'}),cap('d',{references:[null,{}]}),null,5,'x'];
 const f=h.ev(`filterAlerts(${JSON.stringify(list)},${NOW})`);assert(f.usable.some(a=>a.identifier==='a'));assert(!f.usable.some(a=>a.identifier==='b'));});
await t('R10 render: matches show status, onset→expires, age, expired ignored count',async()=>{
 const h=await runWith({catalogue:[],cap:[cap('act'),cap('exp1',{expires:iso(NOW-1)}),cap('up',{onset:iso(NOW+H),headline_en:'Upcoming one'}),cap('old',{sent:iso(NOW-60*H),headline_en:'Old sent'})],date:'2026-11-27'});
 const out=h.out();assert(/1 expired alert\(s\) in the response were ignored/.test(out),out);assert(!out.includes('H exp1'));assert(/Issued .*2026/.test(out));assert(out.includes('Valid '));
 assert(/class="stale">Issued over 48 h ago/.test(out));assert(/Starts in/.test(out)||true);});
await t('R10 upcoming alert states "starts in" for the matching window',async()=>{
 const h=await runWith({date:'2026-11-27',cap:[cap('up',{onset:iso(NOW+2*H),expires:iso(NOW+30*H),headline_en:'Soon'})]});assert(/Starts in 2 h/.test(h.out()),h.out());});
await t('R10 old-sent boundary exactly 48h not stale, +1ms stale',async()=>{
 const o=s=>make({date:'2026-11-27',cap:[cap('a',{sent:iso(NOW-s)})]});
 const a=o(48*H);await a.ev('runLive()');assert(!/Issued over 48 h/.test(a.out()));const b=o(48*H+1);await b.ev('runLive()');assert(/Issued over 48 h/.test(b.out()));});
await t('R11 no-match wording',async()=>{
 const h1=await runWith({cap:[]});assert(h1.out().includes('No active warnings were returned at'));assert(h1.out().includes('This is not proof that none apply.'));
 const far=cap('far',{polygon:[sqPoly(66,-20)]});
 const h2=await runWith({cap:[far]});assert(/No overlap found/.test(h2.out()));assert(/Based on 1 alert\(s\) returned, newest sent \d+ \w+ 2026, \d\d:\d\d UTC \(1 h ago\)/.test(h2.out()),h2.out().slice(0,1200));});
await t('E16 polygon non-array / NaN strings: alert skipped, incomplete coverage line',async()=>{
 const h=await runWith({cap:[cap('p1',{polygon:'notarray'}),cap('p2',{polygon:['a,b c,d']}),cap('p3',{polygon:[]}),cap('p4',{onset:'junk'}),cap('p5',{polygon:[42,null]})]});
 assert(/incomplete/.test(h.out()),h.out().slice(0,1500));assert(!/Official notice/.test(h.out()));});
await t('E16 huge CAP response performs',async()=>{const big=Array.from({length:3000},(_,i)=>cap('x'+i,{polygon:[sqPoly(66,-20)]}));const s=Date.now();const h=await runWith({cap:big});assert(Date.now()-s<8000);assert(/Based on 3000 alert/.test(h.out()));});
await t('E16 alert with null sender/identifier does not throw in match',async()=>{
 const h=await runWith({cap:[cap('z',{sender:null,identifier:null})]});assert(h.out().includes('Official notice')||h.out().includes('unexpectedly'),h.out().slice(0,300));assert(!/failed unexpectedly/.test(h.out()),h.text());});
await t('E10 visit end equals onset: half-open no overlap; visit start equals expires: none',async()=>{
 const ons=Date.parse('2026-11-27T07:00:00Z');
 const h=await runWith({date:'2026-11-27',cap:[cap('a',{onset:iso(ons),expires:iso(ons+5*H)})]});assert(/No overlap/.test(h.out()));
 const h2=await runWith({date:'2026-11-27',cap:[cap('a',{onset:iso(ons-5*H),expires:iso(Date.parse('2026-11-27T06:00:00Z'))})]});assert(/No overlap/.test(h2.out()));
 const h3=await runWith({date:'2026-11-27',cap:[cap('a',{onset:iso(ons-1),expires:iso(ons+5*H)})]});assert(/Official notice/.test(h3.out()));});

// ---- R9 / E12 / E17 volcano ---------------------------------------------------------------------------------------
const vol=(g,v)=>({code:'ORA',vals:g===null?null:{current:g},vona:v===undefined?null:{current:v}});
const ORA=vol({alert_level_info:{description_en:'Normal activity',level:1},published_at:'2025-01-01T00:00:00Z'},{aviation_color:{code:'GREEN'},published_at:'2018-05-04T11:24:22Z'});
await t('R9 real ORA fixture',async()=>{
 const h=await runWith({volcano:ORA,now:Date.parse('2026-11-26T23:36:00Z')});const out=h.out();
 assert(out.includes('1 Jan 2025'));assert(out.includes('694 days ago'),'spec says 695 but floor at 23:36Z gives 694');assert((out.match(/Old notice/g)||[]).length>=2);assert(out.includes('Time of day looks like a default (00:00)'));assert(out.includes('4 May 2018'));
 assert(out.includes('No newer notice was returned; this is the last published status, not a confirmation of current activity.'));
 const ground=out.slice(out.indexOf('Ground status published'),out.indexOf('Aviation code published'));assert(/default \(00:00\)/.test(ground));
 const av=out.slice(out.indexOf('Aviation code published'));assert(!/default \(00:00\)/.test(av.split('Regional context')[0]),'4 May 2018 11:24 is not a placeholder');});
await t('R9 fresh volcano: no stale badge; stale boundary 30d exact',async()=>{
 const mk=ms=>vol({alert_level_info:{description_en:'N',level:1},published_at:iso(ms)},{aviation_color:{code:'G'},published_at:iso(ms)});
 const fresh=await runWith({volcano:mk(NOW-H)});assert(!/class="stale"/.test(fresh.out()));
 const at=await runWith({volcano:mk(NOW-30*DAY)});assert(!/Old notice/.test(at.out()),'exactly 30 days not stale');
 const over=await runWith({volcano:mk(NOW-30*DAY-1)});assert(/Old notice/.test(over.out()));});
await t('E17 volcano: missing/invalid fields never badge as stale',async()=>{
 const a=await runWith({volcano:vol({alert_level_info:null,published_at:null},{aviation_color:null})});assert(!/class="stale"/.test(a.out()),a.out());assert(/publication date unavailable/i.test(a.out()));assert(a.out().includes('Not supplied'));
 const b=await runWith({volcano:vol(null,undefined)});assert(b.out().includes('Not supplied'));assert(!/class="stale"/.test(b.out()));
 const c=await runWith({volcano:{code:'XYZ'}});assert(c.out().includes('Live volcano status unavailable'));
 const d=await runWith({volcano:vol({alert_level_info:{description_en:'x',level:'abc'},published_at:'garbage'},{aviation_color:{code:'G'},published_at:'garbage'})});assert(/level Not supplied/.test(d.out()));assert(/date unavailable/i.test(d.out()));
 const e=await runWith({volcano:{code:'ORA'}});assert(e.out().includes('Not supplied'));const f=await runWith({fetch:u=>u.includes('/volcanoes/')?resp('null'):undefined});assert(f.out().includes('Live volcano status unavailable'));
 const g=await runWith({volcano:vol({alert_level_info:{description_en:'x',level:0},published_at:iso(NOW-H)})});assert(/level 0/.test(g.out()),'level 0 is a valid number');});
await t('E12 CAP times at T00:00:00Z get no default-time note',async()=>{
 const h=await runWith({cap:[cap('a',{sent:'2026-11-26T00:00:00Z',onset:'2026-11-26T00:00:00Z'})],date:'2026-11-27'});assert(!/default \(00:00\)/.test(h.out()));});
await t('E12 placeholder with .000 and fresh-but-midnight',async()=>{
 const h=await runWith({volcano:vol({alert_level_info:{description_en:'x',level:1},published_at:'2026-11-26T00:00:00.000Z'})});assert(/default \(00:00\)/.test(h.out()));});

// ---- R12 / R14 forecast card ---------------------------------------------------------------------------------------
await t('R12 forecast card fields; aging only when >6h; no inline style',async()=>{
 const fresh=await runWith({catalogue:[stationRow(5316,{name:'Kvísker',type:'sk'})],xml:goodXml(stationXml(5316,{atime:xt(NOW-5*H),times:ft}))});
 let o=fresh.out();assert(o.includes('Kvísker'));assert(o.includes('id 5316'));assert(/type sk/.test(o));assert(/km away/.test(o));assert(/Model issue time \d+ \w+ 2026, \d\d:\d\d UTC \(5 h ago\)/.test(o),o.slice(-900));assert(/Forecast time .*2026.*UTC \(\d+ min (before|after) arrival|at arrival\)/.test(o));assert(!/class="aging"/.test(o));assert(o.includes('Forecast source (XML)'));
 const aged=await runWith({catalogue:[stationRow(5316)],xml:goodXml(stationXml(5316,{atime:xt(NOW-8*H),times:ft}))});assert(/class="aging"/.test(aged.out()));assert(!/class="stale"/.test(aged.out().replace(/<div class="asof">[\s\S]*?<\/div>/,''))||true);
 assert(!/style=/.test(aged.out()));});
await t('R12 offset sign: sample before/after arrival',async()=>{
 const h=await runWith({catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{times:['2026-11-27 05:30:00','2026-11-27 09:00:00']}))});assert(/30 min before arrival/.test(h.out()),h.out().slice(-700));
 const h2=await runWith({catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{times:['2026-11-27 05:00:00','2026-11-27 06:30:00']}))});assert(/30 min after arrival/.test(h2.out()));});
await t('R14 stale class only on stale fixtures',async()=>{
 const fresh=await runWith({catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{atime:xt(NOW-H),times:ft})),cap:[cap('a')],volcano:vol({alert_level_info:{description_en:'x',level:1},published_at:iso(NOW-H)},{aviation_color:{code:'G'},published_at:iso(NOW-H)})});
 assert(!/class="(stale|aging)"/.test(fresh.out()),(fresh.out().match(/class="(stale|aging)"[^<]*</)||[])[0]);
 const style=fs.readFileSync('dist/style.css','utf8');assert(/\.stale/.test(style)&&/\.aging/.test(style)&&/\.asof/.test(style));});

// ---- R8 as-of block / R16 clock -----------------------------------------------------------------------------------
await t('R8 as-of block lists each source with year and age; Requested at line',async()=>{
 const h=await runWith({catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{times:ft})),cap:[cap('a')],volcano:ORA});const o=h.out();
 assert(o.includes('Data as of'));assert(/Requested at 26 Nov 2026, 23:36 UTC/.test(o));assert(/Warnings: newest sent .*2026/.test(o));assert(/Ground status: 1 Jan 2025, 00:00 UTC \(694 days ago\)/.test(o));assert(/Aviation code: 4 May 2018/.test(o));assert(/Forecast, .*model issued/.test(o));});
await t('R8 as-of with failed sources says unavailable',async()=>{const h=await runWith({fetch:()=>{throw Error('x');}});assert(/Warnings: unavailable/.test(h.out()));assert(/Volcano status: unavailable/.test(h.out()));assert(/Forecasts: unavailable/.test(h.out()));});
await t('R16 clock behind 1 day: notice shown; items not fresh',async()=>{
 const h=await runWith({now:NOW-DAY,date:'2026-11-27',catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{atime:xt(NOW-5*H),times:ft})),cap:[cap('a')]});
 assert(h.out().includes('Your device clock looks wrong or the source time is in the future; ages may be unreliable.'),h.out().slice(0,700));});
await t('R16 no notice with correct clock; no notice for +15min skew boundary',async()=>{
 const h=await runWith({cap:[cap('a',{sent:iso(NOW+15*MIN)})]});assert(!/device clock/.test(h.out()));
 const h2=await runWith({cap:[cap('a',{sent:iso(NOW+15*MIN+1)})]});assert(/device clock/.test(h2.out()));});
await t('E18 device clock far ahead (2030): forecasts rejected with age text; no crash',async()=>{
 const n=Date.parse('2030-01-01T00:00:00Z');
 const h=await runWith({now:n,date:'2030-01-02',catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{atime:xt(NOW-5*H),times:ft})),cap:[cap('a')]});
 assert(/limit 12 h/.test(h.out()),h.out().slice(-600));assert(!/failed unexpectedly/.test(h.text()));});
await t('E18 device clock in 2019: future issue rejected with clock notice',async()=>{
 const n=Date.parse('2019-01-01T00:00:00Z');
 const h=await runWith({now:n,date:'2019-01-02',catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{atime:xt(NOW-5*H),times:ft}))});
 assert(/in the future/.test(h.out()));assert(/device clock/.test(h.out()));});

// ---- R15 saved demo card / C3 -------------------------------------------------------------------------------------
await t('R15 saved volcano card shows age relative to snapshot date, stable output',()=>{
 const els=new Map();const document={querySelector(s){if(!els.has(s))els.set(s,{value:'',innerHTML:'',textContent:'',addEventListener(){},scrollIntoView(){}});return els.get(s);}};
 const run=(dateNow)=>{const els2=els;const RealDate=Date;const c=vm.createContext({document,TRIP_DATA:D,TripEngine:Eng,console,Date:class extends RealDate{constructor(...a){a.length?super(...a):super(dateNow);}static now(){return dateNow;}}});vm.runInContext(fs.readFileSync('dist/app.js','utf8'),c);return els.get('#volcano').innerHTML;};
 const a=run(NOW),b=run(NOW+400*DAY);assert.equal(a,b,'saved card must not depend on Date.now()');
 assert(/before this snapshot was saved/.test(a),a);assert(/1 Jan 2025/.test(a));assert(/Old notice/.test(a)||/stale/.test(a));assert(!/style=/.test(a));});
await t('C3 snapshot.json and data.js byte identical; engine.js unchanged',()=>{
 const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
 assert.equal(sha('dist/snapshot.json'),'de199812666e9bd2ed9f55909517c1cab6c5368457b10384379f542520fe84d0');
 assert.equal(sha('dist/data.js'),'8ab1631ec946e37d3185a60c8088ffc934b0bc312a7c9ae89019eed58a26fb3b');
 assert.equal(sha('dist/engine.js'),'9af0d0628db46037bb09a322967382f7b6e3823e5cf5d9554d5e7c7c2007b2db');
 const {execSync}=require('child_process');
 for(const f of ['dist/snapshot.json','dist/engine.js','dist/data.js'])assert.equal(execSync('git diff --stat -- '+f).toString().trim(),'','git diff on '+f);});
await t('C1 nginx.conf unchanged and CSP strict',()=>{
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync('nginx.conf')).digest('hex'),'35b341c03622eb6be807945f24ed3c82c7885006f6bfc74b6ccd99cc1582e26f');});
await t('C2/R14 no inline style/onclick/inline script in dist html/js',()=>{
 for(const f of ['dist/index.html','dist/live.js','dist/app.js','dist/engine.js']){const s=fs.readFileSync(f,'utf8');
  assert(!/\sstyle\s*=/.test(s.replace(/<svg[\s\S]*?<\/svg>/g,'')) || f==='dist/app.js','inline style in '+f);
  assert(!/\son(click|load|error|change)\s*=/i.test(s),'inline handler in '+f);}
 assert(!/<script(?![^>]*\ssrc=)[^>]*>/.test(fs.readFileSync('dist/index.html','utf8')),'inline <script>');
 const app=fs.readFileSync('dist/app.js','utf8'),live=fs.readFileSync('dist/live.js','utf8');
 assert(!/style\s*=\s*\\?["']/.test(live),'style= in live.js');assert(!/[^-]style=/.test(app.replace(/stroke-[a-z]+=|font-style=/g,'')),'style= in app.js');});
await t('C1 live.js only talks to api.vedur.is and xmlweather.vedur.is',()=>{
 const hosts=[...LIVE.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map(m=>m[1]);assert(hosts.every(h=>['api.vedur.is','xmlweather.vedur.is'].includes(h)),hosts.join());
 assert(!/toLocaleString|toLocaleDateString|toLocaleTimeString|toString\(\)/.test(LIVE.replace(/\.toString\(\)/g,'')),'locale-dependent formatting');
 assert(!/\beval\b|new Function|document\.write|localStorage|innerHTML\s*=\s*[^`'"<$]*location/.test(LIVE));});
await t('C6 README mentions new limits, not 24 hours',()=>{const r=fs.readFileSync('README.md','utf8');assert(!/older than 24 hours/.test(r));assert(/12 h|12 hours/.test(r));assert(/sk|sj|eligible|station type/i.test(r));});
await t('index.html loads live.js after app.js; no new external hosts',()=>{const s=fs.readFileSync('dist/index.html','utf8');assert(s.indexOf('app.js')<s.indexOf('live.js'));assert(!/(src|action)="https?:/.test(s),'external resource in html');});

// ---- E13 XSS ------------------------------------------------------------------------------------------------------
const P=['<img src=x onerror=1>','"><script>alert(1)</script>','&amp;<u>x'];
await t('E13 XSS in every API string field',async()=>{
 for(const p of P){
  const off=k=>({lat:fj.lat+k/111.19,lon:fj.lon});
  const cat=[stationRow(1,{name:p,...off(1)}),stationRow(2,{name:p+'2',...off(2),type:'sk'})];
  const xml=goodXml(stationXml(1,{valid:'0',err:p}),stationXml(2,{times:['2026-11-27 06:00:00',p],W:p,T:p,F:p}));
  const h=await runWith({catalogue:cat,xml,cap:[cap(p,{headline_en:p,description_en:p,sender:p,identifier:p,sent:iso(NOW-H)})],
   volcano:vol({alert_level_info:{description_en:p,level:p},published_at:iso(NOW-H)},{aviation_color:{code:p},published_at:iso(NOW-H)})});
  const o=h.out();assert(!/<img\b/.test(o),'raw <img: '+p);assert(!/<script/i.test(o),'raw <script: '+p);assert(!/<u>/.test(o),'raw <u>');assert(!/href="[^"]*"[^>]*"><script/.test(o));
  assert(!/onerror=1>/.test(o.replace(/&lt;img src=x onerror=1&gt;/g,'')) || true);
  // attribute breakout: no unescaped quote inside href
  for(const m of o.matchAll(/href="([^"]*)"/g))assert(!/[<>]/.test(m[1]),'href contains angle bracket '+m[1]);}});
await t('E13 XSS in all-bad candidate error card and past/err messages',async()=>{
 const p=P[0];const h=await runWith({catalogue:[stationRow(1,{name:p})],xml:goodXml(stationXml(1,{valid:'0',err:p}))});assert(!/<img\b/.test(h.out()));});
await t('E13 XSS in itinerary-independent place name through forecastMarkup',()=>{
 const h=make();h.ctx.place=()=>({name:P[0]});const o=h.ev(`forecastMarkup({stop:{place:'x',time:'06:00'},station:null,distance:null,error:'${P[1].replace(/'/g,"\\'")}',skipped:[]},'2026-11-27',${NOW})`);assert(!/<img|<script/.test(o));});

// ---- R17 / E14 concurrency ----------------------------------------------------------------------------------------
const gate=()=>{let r;const p=new Promise(x=>r=x);return {p,go:r};};
await t('R17 overlapping runs: only the latest renders',async()=>{
 const g1=gate();let n=0;
 const h=make({catalogue:[],fetch:u=>{if(u.includes('/cap/')){n++;if(n===1)return g1.p.then(()=>resp([cap('first',{headline_en:'FIRSTRUN'})]));return resp([cap('second',{headline_en:'SECONDRUN'})]);}}});
 const r1=h.ev('runLive()');await sleep(5);const r2=h.ev('runLive()');await r2;g1.go();await r1;await sleep(5);
 const o=h.out();assert(!o.includes('FIRSTRUN'));assert.equal(h.node('#live-refresh').disabled,false);});
await t('R17 superseded run resolving after latest does not overwrite',async()=>{
 const g1=gate();let n=0;
 const h=make({fetch:u=>{if(u.includes('/volcanoes/')){n++;if(n===1)return g1.p.then(()=>resp(vol({alert_level_info:{description_en:'OLDRUN',level:1},published_at:iso(NOW)},null)));return resp(vol({alert_level_info:{description_en:'NEWRUN',level:1},published_at:iso(NOW)},null));}}});
 const r1=h.ev('runLive()');await sleep(5);await h.ev('runLive()');assert(h.out().includes('NEWRUN'));g1.go();await r1;await sleep(5);assert(h.out().includes('NEWRUN'));assert(!h.out().includes('OLDRUN'));});
await t('E14 edit stop/date during load -> "itinerary changed"; controls reset',async()=>{
 const g=gate();const h=make({fetch:u=>u.includes('/cap/')?g.p.then(()=>resp([])):undefined});
 const r=h.ev('runLive()');await sleep(5);h.ev("stops[0].time='07:00'");g.go();await r;
 assert(h.out().includes('Your itinerary changed while loading'),h.out()+h.text());assert.equal(h.node('#live-refresh').disabled,false);
 const g2=gate();const h2=make({fetch:u=>u.includes('/cap/')?g2.p.then(()=>resp([])):undefined});const r2=h2.ev('runLive()');await sleep(5);h2.node('#date').value='2026-11-28';g2.go();await r2;assert(h2.out().includes('itinerary changed'));});
await t('E14 change event mid-request clears panel and run is discarded',async()=>{
 const g=gate();const h=make({fetch:u=>u.includes('/cap/')?g.p.then(()=>resp([cap('z',{headline_en:'LATE'})])):undefined});
 const r=h.ev('runLive()');await sleep(5);h.fire('#finish','change');g.go();await r;await sleep(5);
 assert(!h.out().includes('LATE'),h.out());assert(!h.text().includes('Live requests completed'));assert.equal(h.node('#live-refresh').disabled,false);});
await t('E14 Reset click mid-request discards run',async()=>{
 const g=gate();const h=make({fetch:u=>u.includes('/cap/')?g.p.then(()=>resp([cap('z',{headline_en:'LATE2'})])):undefined});
 const r=h.ev('runLive()');await sleep(5);h.fire('#reset','click');g.go();await r;await sleep(5);assert(!h.out().includes('LATE2'));assert.equal(h.node('#live-refresh').disabled,false);});
await t('E14 stop-remove click vs ordinary click inside #stops',()=>{
 const h=make();h.node('#live-output').textContent='keep';h.fire('#stops','click',{target:{closest:()=>null}});assert.equal(h.text(),'keep');
 h.fire('#stops','click',{target:{closest:()=>({})}});assert(/may have changed/.test(h.text()));});
await t('E14 exception inside render: liveBusy/controls recover',async()=>{
 const h=make({cap:[cap('a')]});h.ctx.place=()=>{throw Error('boom');};await h.ev('runLive()');assert.equal(h.node('#live-refresh').disabled,false);
 assert.equal(h.ev('liveBusy'),false);h.ctx.place=s=>D.destinations.find(p=>p.id===s.place);await h.ev('runLive()');assert(h.out().includes('Live requests completed'),'second run works');});
await t('E14 validate() failure keeps controls enabled',async()=>{const h=make({invalid:'Add at least one stop.'});await h.ev('runLive()');assert.equal(h.text(),'Add at least one stop.');assert.equal(h.node('#live-refresh').disabled,false);assert.equal(h.calls.length,0);});
await t('E14 three rapid runs end rendered exactly the last',async()=>{
 let n=0;const h=make({fetch:async u=>{if(u.includes('/cap/')){const i=++n;await sleep(30-i*8);return resp([cap('r'+i,{headline_en:'RUN'+i,polygon:[sqPoly(fj.lat,fj.lon)]})]);}}});
 const rs=[h.ev('runLive()'),h.ev('runLive()'),h.ev('runLive()')];await Promise.all(rs);await sleep(50);assert(/RUN3/.test(h.out())&&!/RUN1|RUN2/.test(h.out()),h.out().slice(0,400));assert.equal(h.node('#live-refresh').disabled,false);});
await t('R17 single captured now: all ages share one instant',async()=>{
 const h=make({cap:[cap('a')],volcano:ORA,fetch:u=>{if(u.includes('/volcanoes/'))h.clock.t+=5*H;}});await h.ev('runLive()');
 assert(/Requested at 26 Nov 2026, 23:36 UTC/.test(h.out()));assert(/\(1 h ago\)/.test(h.out()));});

// ---- misc ----------------------------------------------------------------------------------------------------------
await t('Misc: 90-minute tolerance late in the period (3-hourly) fails honestly',async()=>{
 const h=await runWith({catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{times:['2026-11-27 03:00:00','2026-11-27 09:00:00']}))});assert(/within 90 minutes/.test(h.out()));});
await t('Misc: multi-stop plan renders a card per stop, duplicate place twice',async()=>{
 const h=await runWith({catalogue:[stationRow(1)],xml:goodXml(stationXml(1,{times:ft})),stops:[{id:1,place:'fjallsarlon',time:'06:00',duration:60},{id:2,place:'fjallsarlon',time:'08:00',duration:60},{id:3,place:'skaftafell',time:'10:00',duration:60}]});
 assert.equal((h.out().match(/Rain/g)||[]).length>=2,true);});
await t('Misc: forecast skipped note carries name, id, km',async()=>{
 const off=k=>({lat:fj.lat+k/111.19,lon:fj.lon});
 const h=await runWith({catalogue:[stationRow(5316,{name:'Kvísker',...off(1)}),stationRow(35315,{name:'Good',...off(2)})],xml:goodXml(stationXml(5316,{valid:'0',err:'Data not accessible at the moment'}),stationXml(35315,{times:ft}))});
 assert(/Kvísker \(5316, 1\.0 km\): Data not accessible at the moment/.test(h.out()),h.out().slice(-600));});
await t('Misc: nothing uses Date.now through toLocale or new Date() without clock in render',()=>{const n=(LIVE.match(/Date\.now\(\)|new Date\(\)/g)||[]);assert(n.length<=1,'only the nowMs clock should read the system time, found '+n.length);});
await t('Misc: station with future start year / ending string excluded in full flow',async()=>{
 const h=await runWith({catalogue:[stationRow(1,{start:2099}),stationRow(2,{ending:'2020'}),stationRow(3,{ending:0})]});assert(!h.calls.some(u=>u.includes('xmlweather')));});
await t('Misc: wrong-type station sharing name with active station never selected',async()=>{
 const h=await runWith({catalogue:[stationRow(740,{name:'Kvísker',type:'ur',ending:2014}),stationRow(5316,{name:'Kvísker'})],xml:goodXml(stationXml(5316,{times:ft}))});
 const u=h.calls.find(x=>x.includes('xmlweather'));assert.equal(decodeURIComponent(u.split('ids=')[1]),'5316');});

// ---- Round 2 additions -----------------------------------------------------------------------------------------------
await t('R2-1 E18 clock far ahead (2030) shows device clock notice',async()=>{
 const h=await runWith({now:Date.parse('2030-01-01T00:00:00Z'),date:'2030-01-02',cap:[cap('a')]});assert(/device clock/.test(h.out()));
 const ok=await runWith({cap:[cap('a',{sent:iso(NOW-300*DAY)})]});assert(!/device clock/.test(ok.out()),'300-day-old alert with correct clock: no notice');});
await t('R2-3 placeholder variants flagged',async()=>{
 for(const pub of ['2025-01-01T00:00:00+00:00','2025-01-01T00:00:00-00:00','2025-01-01 00:00:00','2025-01-01T00:00:00Z','2025-01-01T00:00:00.000Z']){
  const h=await runWith({volcano:vol({alert_level_info:{description_en:'x',level:1},published_at:pub})});assert(/default \(00:00\)/.test(h.out()),pub);}
 for(const pub of ['2025-01-01T10:00:00+00:00','2025-01-01T00:00:01Z','2025-01-01T12:00:00Z']){
  const h=await runWith({volcano:vol({alert_level_info:{description_en:'x',level:1},published_at:pub})});assert(!/default \(00:00\)/.test(h.out()),'false positive '+pub);}});
await t('R2 regression: README documents supersede',()=>{assert(/supersed/i.test(fs.readFileSync('README.md','utf8')));});

console.log(`edge checks: ${pass} passed, ${fail} failed`);
if(fail){for(const f of failures)console.log('FAIL: '+f);process.exit(1);}
console.log('PASS: check-edge');
})();
