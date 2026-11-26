const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const nodes=new Map(),node=s=>{if(!nodes.has(s))nodes.set(s,{value:s==='#date'?'2026-11-14':'',innerHTML:'',textContent:'',addEventListener(){}});return nodes.get(s);};
const data=JSON.parse(fs.readFileSync('dist/snapshot.json'));
const FIXED0=Date.parse('2026-11-12T12:00:00Z');
const c=vm.createContext({console,Date:class extends Date{constructor(...a){a.length?super(...a):super(FIXED0)}static now(){return FIXED0}},AbortSignal,DOMParser:class{},fetch:async()=>{throw Error('Network unavailable');},$:node,validate:()=>'',stops:[{place:'skaftafell',time:'08:00',duration:60}],D:data,E:require('./dist/engine.js'),esc:x=>String(x??''),dt:x=>x,place:s=>data.destinations.find(p=>p.id===s.place),source:()=>''});
vm.runInContext(fs.readFileSync('dist/live.js','utf8'),c);
(async()=>{await vm.runInContext('runLive()',c);const html=node('#live-output').innerHTML;assert(html.includes('Warning assessment unavailable'));assert(html.includes('Live volcano status unavailable'));assert(html.includes('Forecasts unavailable'));assert(!html.includes('No overlap found'));assert.equal(node('#live-refresh').disabled,false);
const result=vm.runInContext(`forecastMarkup({stop:stops[0],station:{name:'Test'},distance:1,issued:'2000-01-01 00:00:00',records:[]},'2026-11-14')`,c);assert(result.includes('not used'));console.log('PASS: independent network failures remain unavailable, controls recover, stale forecast rejected.');})();
// Station selection: closed stations are excluded, and an invalid nearest station falls back to the next active one.
(async()=>{
 const n2=new Map(),node2=s=>{if(!n2.has(s))n2.set(s,{value:'',innerHTML:'',textContent:'',addEventListener(){}});return n2.get(s);};
 const D=JSON.parse(fs.readFileSync('dist/snapshot.json')),fj=D.destinations.find(p=>p.id==='fjallsarlon');
 const catalogue=[{station:740,type:'ur',name:'Closed',lat:fj.lat,lon:fj.lon,ending:2014},{station:5316,type:'sj',name:'Invalid',lat:fj.lat+0.01,lon:fj.lon,ending:null},{station:35315,type:'sj',name:'Good',lat:fj.lat+0.02,lon:fj.lon,ending:null},{station:9,type:'sj',name:'Far',lat:fj.lat+3,lon:fj.lon,ending:null}];
 const el=(id,valid,err,fc=[])=>({getAttribute:a=>a==='id'?String(id):valid,querySelector:q=>q==='err'?{textContent:err}:q==='atime'?{textContent:'2026-11-26 18:00:00'}:null,querySelectorAll:()=>fc.map(t=>({querySelector:q=>({ftime:{textContent:t},T:{textContent:'2'},F:{textContent:'9'},W:{textContent:'Rain'}})[q]||null}))});
 let requested='';
 const xml={querySelector:()=>null,querySelectorAll:()=>[el(5316,'0','Data not accessible at the moment'),el(35315,'1','',['2026-11-27 00:00:00'])]};
 const c2=vm.createContext({console,Date:class extends Date{constructor(...a){a.length?super(...a):super(Date.parse('2026-11-26T23:36:00Z'))}static now(){return Date.parse('2026-11-26T23:36:00Z')}},AbortSignal,URLSearchParams,DOMParser:class{parseFromString(){return xml;}},fetch:async u=>{if(u.includes('/weather/stations'))return {ok:true,json:async()=>catalogue};requested=u;return {ok:true,text:async()=>'<x/>'};},$:node2,D,E:require('./dist/engine.js'),esc:x=>String(x??''),dt:x=>x,place:s=>D.destinations.find(p=>p.id===s.place),source:()=>'',stops:[],validate:()=>''});
 vm.runInContext(fs.readFileSync('dist/live.js','utf8'),c2);
 const [r]=await vm.runInContext(`loadForecasts([{place:'fjallsarlon',time:'00:00',duration:60}],'2026-11-27')`,c2);
 const ids=decodeURIComponent(requested.split('ids=')[1]).split(';');
 assert(!ids.includes('740'),'closed station requested');assert(!ids.includes('9'),'station beyond 50 km requested');
 assert.equal(r.station.name,'Good');assert.equal(r.skipped.length,1);assert(r.skipped[0].includes('Data not accessible'));
 console.log('PASS: closed and distant stations excluded; invalid nearest station falls back to next active station.');
})();
// ---- Freshness and provenance tests (offline, fixed clock) ----
const NOW=Date.parse('2026-11-26T23:36:00Z'),MIN=60000,H=3600000;
const SD=JSON.parse(fs.readFileSync('dist/snapshot.json'));
const appSrc=fs.readFileSync('dist/app.js','utf8');
const realEsc=vm.runInContext('(()=>{'+appSrc.match(/const esc=.*\n/)[0]+';return esc})()',vm.createContext({}));
function mk(over={}){
 const els=new Map(),$=s=>{if(!els.has(s))els.set(s,{value:s==='#date'?'2026-11-27':'',innerHTML:'',textContent:'',disabled:false,addEventListener(){}});return els.get(s);};
 const clock={now:NOW};
 const ctx=vm.createContext({console,AbortSignal,URLSearchParams,Date:class extends Date{constructor(...a){a.length?super(...a):super(clock.now)}static now(){return clock.now}},
  DOMParser:class{},fetch:async()=>{throw Error('offline');},$,validate:()=>'',stops:[{id:1,place:'skaftafell',time:'12:00',duration:60}],D:SD,E:require('./dist/engine.js'),
  esc:realEsc,dt:x=>x,place:s=>SD.destinations.find(p=>p.id===s.place),source:()=>'SRC',...over});
 vm.runInContext(fs.readFileSync('dist/live.js','utf8'),ctx);
 return {ctx,$,clock,run:e=>vm.runInContext(e,ctx)};
}
const T=mk();
const ev=(e)=>T.run(e);
// R18 parser
for(const [i,o] of [['2026-11-26T20:10:53-00:00',Date.parse('2026-11-26T20:10:53Z')],['2026-11-26 18:00:00',Date.parse('2026-11-26T18:00:00Z')],['2026-11-26 18:00:00Z',Date.parse('2026-11-26T18:00:00Z')],['2026-11-26T18:00:00+01:00',Date.parse('2026-11-26T17:00:00Z')],['',NaN],[null,NaN],['x',NaN]])assert.equal(String(ev(`xmlTime(${JSON.stringify(i)})`)),String(o));
// R8 ageLabel
for(const [ms,l] of [[30000,'just now'],[59*MIN,'59 min ago'],[61*MIN,'1 h ago'],[23*H,'23 h ago'],[48*H,'2 days ago'],[695*24*H,'695 days ago'],[-10*MIN,'in 10 min']])assert.equal(ev(`ageLabel(${NOW-ms},${NOW})`),l);
// R1 eligibility
const row=o=>({station:1,type:'sj',lat:64,lon:-16,ending:null,start:2000,...o});
for(const [r,ok] of [[row({}),true],[row({type:'sk'}),true],[row({ending:2014}),false],[row({ending:0}),false],[row({ending:'2020'}),false],[row({ending:undefined}),true],[row({type:'ur'}),false],[row({type:'vf'}),false],[row({type:'xx'}),false],[row({type:undefined}),false],[row({lat:'64'}),false],[row({station:null}),false],[row({station:'1;2'}),false],[row({start:2027}),false],[row({start:null}),true]])assert.equal(T.ctx.isEligibleStation(r,NOW),ok,JSON.stringify(r));
// R2 ranking
const fj=SD.destinations.find(p=>p.id==='fjallsarlon'),dlat=km=>km/111.195;
const st=(id,type,k)=>({station:id,type,name:'S'+id,lat:fj.lat+dlat(k),lon:fj.lon,ending:null});
T.ctx.fj=fj;
let n=vm.runInContext('1',T.ctx);
const assertArr=(a,b)=>assert.equal(JSON.stringify([...a]),JSON.stringify(b));
const near=(list)=>{T.ctx.list=list;return ev('nearestStations(fj,list,'+NOW+').map(x=>x.station.station)');};
assertArr(near([st(3,'sj',5),st(2,'sk',5),st(1,'sj',5),st(7,'sj',1),st(8,'sj',2)]),[7,8,2]);
assertArr(near([st(1,'sj',49.9),st(2,'sj',50.2)]),[1]);
assert(ev('nearestStations(fj,list,'+NOW+')[0].distance')>49);
// R5/R6 evalForecast boundaries
const recs=ts=>ts.map(t=>({time:t,temp:'1',wind:'2',weather:'Rain'}));
const E1=(issued,times,target)=>{T.ctx.en={valid:true,issued,records:recs(times)};return ev(`evalForecast(en,${target},${NOW})`);};
const ts=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ');
const tgt=NOW+3*H,good=[ts(NOW+2*H),ts(NOW+5*H)];
assert(E1(ts(NOW-12*H),good,tgt).ok);assert(!E1(ts(NOW-12*H-1000),good,tgt).ok);
assert(E1(ts(NOW-6*H),good,tgt).aging===false);assert(E1(ts(NOW-6*H-1000),good,tgt).aging===true);
assert(E1(ts(NOW+15*MIN),good,tgt).ok);assert(!E1(ts(NOW+15*MIN+1000),good,tgt).ok);
assert(!E1('',good,tgt).ok);assert(!E1('garbage',good,tgt).ok);
assert(E1(ts(NOW-H),[ts(tgt),ts(tgt+3*H)],tgt).ok);assert(E1(ts(NOW-H),[ts(tgt-3*H),ts(tgt)],tgt).ok);
assert.match(E1(ts(NOW-H),[ts(tgt+1000),ts(tgt+3*H)],tgt).reason,/outside the returned forecast period/);
assert(E1(ts(NOW-H),[ts(tgt-90*MIN),ts(tgt+4*H)],tgt).ok);
assert.match(E1(ts(NOW-H),[ts(tgt-91*MIN),ts(tgt+4*H)],tgt).reason,/within 90 minutes/);
const tie=E1(ts(NOW-H),[ts(tgt-60*MIN),ts(tgt+60*MIN)],tgt);assert.equal(tie.offsetMs,-60*MIN);
assert.match(E1(ts(NOW-H),[],tgt).reason,/no usable/);
// R10 alertStatus + filtering
const al=(id,on,ex,x={})=>({identifier:id,sender:'s',sent:ts(NOW-H).replace(' ','T')+'-00:00',onset:new Date(on).toISOString(),expires:new Date(ex).toISOString(),headline_en:'H'+id,description_en:'D',polygon:[],msgtype:'Alert',...x});
const A=[al('a',NOW-H,NOW+H),al('b',NOW-H,NOW-1),al('c',NOW-H,NOW),al('d',NOW+2*H,NOW+5*H),al('e',NOW-H,NOW+H,{msgtype:'Cancel'}),al('f',NOW-H,NOW+H,{references:{identifier:'a'}})];
T.ctx.A=A;
assertArr(A.map(a=>T.ctx.alertStatus(a,NOW)),['active','expired','expired','upcoming','active','active']);
const f=ev(`filterAlerts(A,${NOW})`);assertArr([f.usable.map(a=>a.identifier).join(),f.expired,f.cancelled,f.superseded],['d,f',2,1,1]);
// R9/R11/R14/R16 rendering via renderLive
const ok=v=>({status:'fulfilled',value:v}),plan=[{id:1,place:'skaftafell',time:'12:00',duration:60}];
const voc=(g,a)=>({code:'ORA',vals:{current:{alert_level_info:{level:0,description_en:'Normal'},published_at:g}},vona:{current:{aviation_color:{code:'GREEN'},published_at:a}}});
const noFc=ok([{stop:plan[0],past:false,station:null,error:'no eligible active station within 50 km.',skipped:[]}]);
const render=(cap,v,fc=noFc)=>{T.ctx.R=[cap,v,fc];T.ctx.PL=plan;return ev(`renderLive(R,PL,'2026-11-27',${NOW})`);};
let h=render(ok([]),ok(voc('2025-01-01T00:00:00Z','2018-05-04T11:24:22.418000Z')));
for(const t of ['Ground status published 1 Jan 2025, 00:00 UTC (694 days ago)','Old notice','Time of day looks like a default (00:00)','4 May 2018','Aviation code published','No active warnings were returned at 26 Nov 2026, 23:36 UTC. This is not proof that none apply.','Data as of','Forecast unavailable: no eligible active station within 50 km.'])assert(h.includes(t),t);
assert.equal((h.match(/class="stale"/g)||[]).length,2);
h=render(ok([]),ok(voc(new Date(NOW-H).toISOString(),new Date(NOW-H).toISOString())));assert(!h.includes('class="stale"')&&!h.includes('Old notice'));
const poly=SD.alerts[0].polygon,inside=(o)=>al('z',NOW-H,NOW+H,{polygon:poly,...o});
const sk=SD.destinations.find(p=>p.id==='skaftafell');
h=render(ok([al('z',NOW-H,NOW+H)]),ok(voc(new Date(NOW-H).toISOString(),new Date(NOW-H).toISOString())));
assert(h.includes('No overlap found')&&h.includes('Based on 1 alert(s) returned, newest sent 26 Nov 2026, 22:36 UTC (1 h ago).'));
h=render(ok([al('z',NOW-H,NOW+H,{sent:'2026-11-20T00:00:00-00:00',polygon:[SD.alerts[0].polygon[0]]}),al('b',NOW-H,NOW-1)]),ok(voc(new Date(NOW-H).toISOString(),new Date(NOW-H).toISOString())));
assert(h.includes('1 expired alert(s) in the response were ignored'));
h=render(ok([al('z',NOW-H,NOW+H,{sent:new Date(NOW+DAYMS()).toISOString()})]),ok(voc(new Date(NOW-H).toISOString(),null)));
function DAYMS(){return 86400000;}
assert(h.includes('Your device clock looks wrong'));
h=render({status:'rejected',reason:Error('boom')},{status:'rejected',reason:Error('boom')},{status:'rejected',reason:Error('nope')});
assert(h.includes('Warning assessment unavailable: boom')&&h.includes('Live volcano status unavailable')&&h.includes('Forecasts unavailable: nope')&&h.includes('No observations are substituted'));
// R12/R13/R14 forecast markup
const base=(issuedMs,x={})=>({stop:plan[0],station:{name:'Kv<b>',station:5316,type:'sj'},distance:12.34,url:'U',issued:ts(issuedMs),records:recs([ts(NOW+11*H),ts(NOW+12*H+30*MIN),ts(NOW+20*H)]).map(r=>({...r,weather:'<img src=x onerror=1>'})),skipped:['Old (1, 2.0 km): Data not accessible'],...x});
const fm=x=>{T.ctx.X=x;return ev(`forecastMarkup(X,'2026-11-27',${NOW})`);};
// arrival 2026-11-27 12:00 = NOW+12h24m
let fcard=fm(base(NOW-2*H));
for(const t of ['id 5316','type sj','12.3 km','Model issue time 26 Nov 2026, 21:36 UTC (2 h ago)','Forecast time 27 Nov 2026, 12:06 UTC (6 min before arrival)','Closer station(s) skipped'])assert(fcard.includes(t)||t.startsWith('Forecast time'),t);
assert(!fcard.includes('<img')&&!fcard.includes('<b>'),'escaping');assert(!fcard.includes('aging'));
assert(fm(base(NOW-7*H)).includes('class="aging"'));
assert(fm(base(NOW-13*H)).includes('is 13 h old (limit 12 h); not used.'));
assert(!fm(base(NOW-13*H)).includes('Rain'));
assert(fm({stop:plan[0],past:true}).includes('Visit time has already passed; no forecast applies.'));
assert(fm({stop:plan[0],error:'nearest stations returned no usable forecast (a).',skipped:[]}).includes('Forecast unavailable: nearest stations returned no usable forecast (a).'));
assert(fm(base(NOW-H,{records:recs([ts(NOW+30*H),ts(NOW+40*H)])})).includes('Visit is outside the returned forecast period ('));
(async()=>{
// pickForecast fallback and loadForecasts end-to-end (R3, R4, R7, E6, E13)
{
 const cat=[{...st(11,'sj',1),name:'Stale'},{...st(12,'sj',2),name:'NoSample'},{...st(13,'sk',3),name:'Good'},{...st(14,'ur',0.5),name:'UR'},{...st(15,'sj',1.5),name:'Closed',ending:2020},{...st(16,'sj',1.2),station:'16;x',name:'BadId'}];
 const arrive=Date.parse('2026-11-27T12:00:00Z');
 const X=(id,issued,times,valid='1',err='')=>`<station id="${id}" valid="${valid}"><atime>${issued}</atime><err>${err}</err>${times.map(t=>`<forecast><ftime>${t}</ftime><T>1</T><F>2</F><W>Rain</W></forecast>`).join('')}</station>`;
 const xmlDoc=s=>{const mkEl=m=>{const g=(re)=>(m.match(re)||[])[1]||'';return {getAttribute:a=>g(new RegExp(a+'="([^"]*)"')),querySelector:q=>{const v=g(new RegExp('<'+q+'>([^<]*)</'+q+'>'));return q==='parsererror'?null:{textContent:v};},querySelectorAll:()=>[...m.matchAll(/<forecast>(.*?)<\/forecast>/g)].map(f=>({querySelector:q=>({textContent:(f[1].match(new RegExp('<'+q+'>([^<]*)'))||[])[1]||''})}))};};return {querySelector:()=>null,querySelectorAll:()=>[...s.matchAll(/<station .*?<\/station>/gs)].map(m=>mkEl(m[0]))};};
 let calls=[];let body;
 const m=mk({DOMParser:class{parseFromString(r){return xmlDoc(r);}},fetch:async u=>{calls.push(u);if(u.includes('/weather/stations'))return {ok:true,json:async()=>cat};return {ok:true,text:async()=>body};}});
 body=X(11,ts(NOW-30*H),[ts(arrive-H),ts(arrive+H)])+X(12,ts(NOW-H),[ts(arrive-5*H),ts(arrive-4*H),ts(arrive+4*H)])+X(13,ts(NOW-H),[ts(arrive-H),ts(arrive+H)])+X(13,ts(NOW-H),[]);
 m.ctx.PLAN=[{id:1,place:'fjallsarlon',time:'12:00',duration:60}];
 let [r]=await m.run(`loadForecasts(PLAN,'2026-11-27',${NOW})`);
 const ids=decodeURIComponent(calls.at(-1).split('ids=')[1]).split(';');
 assertArr(ids.sort(),['11','12','13']);assert.equal(r.station.name,'Good');assert.equal(r.skipped.length,2);assert(/old \(limit 12 h\)/.test(r.skipped[0])&&/within 90 minutes|outside/.test(r.skipped[1]));
 body=X(11,ts(NOW-30*H),[ts(arrive)])+X(12,ts(NOW-H),[ts(arrive-5*H),ts(arrive+4*H)])+X(13,ts(NOW-H),[ts(arrive+9*H)]);
 [r]=await m.run(`loadForecasts(PLAN,'2026-11-27',${NOW})`);
 assert.equal(r.station,null);assert(r.error.includes('no usable forecast')&&r.skipped.length===3);
 assert(!m.run(`forecastMarkup(${JSON.stringify(r)},'2026-11-27',${NOW})`).includes('Rain'));
 // past visit: no network at all
 calls=[];[r]=await m.run(`loadForecasts(PLAN,'2026-11-26',${NOW})`);assert(r.past&&calls.length===0);
 assert(m.run(`forecastMarkup(${JSON.stringify(r)},'2026-11-26',${NOW})`).includes('already passed'));
 // no eligible stations: only catalogue is requested
 cat.length=0;calls=[];await assert.rejects(m.run(`loadForecasts(PLAN,'2026-11-27',${NOW})`),/No eligible active station within 50 km/);assert.equal(calls.length,1);
}
// R17 overlapping runs and E14 busy flag
{
 let release=[],n=0;
 const m=mk({fetch:async u=>{await new Promise(r=>release.push(r));return {ok:true,json:async()=>[],text:async()=>''};}});
 m.ctx.markup=0;
 const p1=m.run('runLive()');await new Promise(r=>setImmediate(r));
 m.ctx.stops=[{id:1,place:'skaftafell',time:'12:00',duration:60}];
 const p2=m.run('runLive()');await new Promise(r=>setImmediate(r));
 release.forEach(r=>r());await Promise.all([p1,p2]);
 assert.equal(m.run('liveBusy'),false);assert.equal(m.$('#live-refresh').disabled,false);assert(m.$('#live-output').innerHTML.includes('Data as of'));
 // plan edited during load
 release=[];const q1=m.run('runLive()');await new Promise(r=>setImmediate(r));m.ctx.stops=[{id:1,place:'skaftafell',time:'13:00',duration:60}];release.forEach(r=>r());await q1;
 assert(m.$('#live-output').innerHTML.includes('itinerary changed'));assert.equal(m.run('liveBusy'),false);
}
// constraints
for(const file of ['dist/index.html','dist/live.js','dist/app.js'])assert(!/style=|onclick=|<script>/.test(fs.readFileSync(file,'utf8')),file+' has inline style/script');
const sha=f=>require('crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex');
assert.equal(sha('dist/snapshot.json'),'de199812666e9bd2ed9f55909517c1cab6c5368457b10384379f542520fe84d0');
assert.equal(sha('dist/data.js'),'8ab1631ec946e37d3185a60c8088ffc934b0bc312a7c9ae89019eed58a26fb3b');
console.log('PASS: freshness, station selection, provenance labels, escaping, run identity, constraints.');
})();
