'use strict';
// Separate live assessment: never replaces the reproducible demo with a partial response.
// Prototype heuristics, not official accuracy limits. All ages come from one injectable clock.
const MAX_KM=50,CANDIDATES=3;
const ELIGIBLE_TYPES=['sk','sj'];            // measured: only these types return valid forecasts ('ur' 0/38, 'vf' none active)
const HOUR=3600000,DAY=24*HOUR;
const FORECAST_MAX_AGE_MS=12*HOUR,FORECAST_AGING_MS=6*HOUR,FUTURE_SKEW_MS=15*60000;
const SAMPLE_TOL_MS=90*60000,PAST_GRACE_MS=90*60000;
const VOLCANO_STALE_MS=30*DAY,VONA_STALE_MS=30*DAY,CAP_OLD_SENT_MS=48*HOUR;
const PLACEHOLDER_RULE=/[T ]00:00:00(\.0+)?(Z|[+-]00:00)?$/;  // date-only or default stamp
const nowMs=()=>Date.now();
let liveBusy=false,runId=0;
const liveFetch=async(url,kind='json')=>{
 const response=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('Source returned HTTP '+response.status);
 if(response.status===204)throw Error('Source returned no content');
 if(kind==='text')return response.text();
 try{return await response.json();}catch(e){throw Error('Source returned no content or unreadable JSON');}
};
const km=(a,b)=>{const r=Math.PI/180,dlat=(b.lat-a.lat)*r,dlon=(b.lon-a.lon)*r;return 6371*2*Math.asin(Math.sqrt(Math.sin(dlat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dlon/2)**2));};
// Accepts 'YYYY-MM-DD HH:MM:SS' (UTC), ISO with Z, ISO with +-hh:mm. Anything else is NaN.
const parseTime=s=>{
 if(typeof s!=='string')return NaN;
 const m=/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}:\d{2})?$/.exec(s.trim());
 return m?Date.parse(m[1]+'T'+m[2]+(m[3]||'Z')):NaN;
};
const xmlTime=parseTime;
const textOf=(el,name)=>el.querySelector(name)?.textContent?.trim()||'';
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const p2=n=>String(n).padStart(2,'0');
const fmtUtc=ms=>{if(!Number.isFinite(ms))return 'unavailable';const d=new Date(ms);return d.getUTCDate()+' '+MONTHS[d.getUTCMonth()]+' '+d.getUTCFullYear()+', '+p2(d.getUTCHours())+':'+p2(d.getUTCMinutes())+' UTC';};
const spanLabel=d=>d<60000?'just now':d<HOUR?Math.floor(d/60000)+' min':d<2*DAY?Math.floor(d/HOUR)+' h':Math.floor(d/DAY)+' days';
// "N min" / "N h" / "N days" ago; future times "in N min". Floors. Under 1 minute: "just now".
function ageLabel(ms,now){
 if(!Number.isFinite(ms))return 'age unavailable';
 const d=now-ms,l=spanLabel(Math.abs(d));
 return l==='just now'?l:d<0?'in '+l:l+' ago';
}
const offsetLabel=ms=>{const m=Math.round(Math.abs(ms)/60000);return m===0?'at arrival':m+' min '+(ms<0?'before':'after')+' arrival';};

function isEligibleStation(row,now=nowMs()){
 if(!row||typeof row!=='object')return false;
 if(!Number.isFinite(row.lat)||!Number.isFinite(row.lon))return false;
 if(row.station==null||!/^\d+$/.test(String(row.station)))return false;
 if(row.ending!=null)return false;                       // any value, even 0 or '', means closed
 if(!ELIGIBLE_TYPES.includes(row.type))return false;
 if(row.start!=null&&!(typeof row.start==='number'&&row.start<=new Date(now).getUTCFullYear()))return false;
 return true;
}
// Eligible stations within MAX_KM, nearest first (ties: sk before sj, then lower id), at most CANDIDATES.
function nearestStations(p,stations,now=nowMs()){
 const rank=t=>ELIGIBLE_TYPES.indexOf(t);
 return stations.filter(s=>isEligibleStation(s,now)).map(s=>({station:s,distance:km(p,s)})).filter(x=>x.distance<=MAX_KM)
  .sort((a,b)=>a.distance-b.distance||rank(a.station.type)-rank(b.station.type)||a.station.station-b.station.station).slice(0,CANDIDATES);
}
// entry: {valid,err,issued,records:[{time,temp,wind,weather}]}. Returns {ok:true,...} or {ok:false,reason,future?}.
function evalForecast(entry,target,now){
 if(!entry)return {ok:false,reason:'no forecast returned'};
 if(!entry.valid)return {ok:false,reason:entry.err||'forecast marked not valid'};
 const issuedMs=parseTime(entry.issued);
 if(!Number.isFinite(issuedMs))return {ok:false,reason:'Forecast issue time is missing or unreadable; not used.'};
 if(issuedMs>now+FUTURE_SKEW_MS)return {ok:false,future:true,reason:'Forecast issue time '+fmtUtc(issuedMs)+' is in the future (device clock or source error); not used.'};
 if(now-issuedMs>FORECAST_MAX_AGE_MS)return {ok:false,reason:'Forecast issued '+fmtUtc(issuedMs)+' is '+spanLabel(now-issuedMs)+' old (limit 12 h); not used.'};
 const records=(entry.records||[]).map(r=>({...r,ms:parseTime(r.time)})).filter(r=>Number.isFinite(r.ms)).sort((a,b)=>a.ms-b.ms);
 if(!records.length)return {ok:false,reason:'no usable forecast samples'};
 const first=records[0].ms,last=records.at(-1).ms;
 if(!(target>=first&&target<=last))return {ok:false,reason:'Visit is outside the returned forecast period ('+fmtUtc(first)+' to '+fmtUtc(last)+').'};
 let sample=records[0];for(const r of records)if(Math.abs(r.ms-target)<Math.abs(sample.ms-target))sample=r;
 if(Math.abs(sample.ms-target)>SAMPLE_TOL_MS)return {ok:false,reason:'No forecast sample within 90 minutes of arrival.'};
 return {ok:true,issuedMs,aging:now-issuedMs>FORECAST_AGING_MS,records,sample,offsetMs:sample.ms-target};
}
const lookup=(m,id)=>m&&typeof m.get==='function'?m.get(String(id)):m?.[String(id)];
// Tries candidates nearest first; the first that passes every check wins, others are listed in skipped.
function pickForecast(candidates,returnedById,target,now){
 const skipped=[];let chosen=null,futureSeen=false;
 for(const c of candidates){
  const entry=lookup(returnedById,c.station.station),ev=evalForecast(entry,target,now);
  if(ev.future)futureSeen=true;
  if(!ev.ok){skipped.push(c.station.name+' ('+c.station.station+', '+c.distance.toFixed(1)+' km): '+ev.reason);continue;}
  chosen={station:c.station,distance:c.distance,issued:entry.issued,issuedMs:ev.issuedMs,records:entry.records,sample:ev.sample,offsetMs:ev.offsetMs,aging:ev.aging};break;
 }
 return {chosen,skipped,futureSeen};
}
async function loadForecasts(plan,date,now=nowMs()){
 const targets=plan.map(stop=>{const target=Date.parse(date+'T'+stop.time+':00Z');return {stop,target,past:target<now-PAST_GRACE_MS};});
 const blank=(t,extra)=>({stop:t.stop,station:null,distance:null,url:'',issued:'',issuedMs:NaN,records:[],skipped:[],past:false,error:null,futureClock:false,...extra});
 if(targets.every(t=>t.past))return targets.map(t=>blank(t,{past:true}));
 const catalogue=await liveFetch('https://api.vedur.is/weather/stations');
 if(!Array.isArray(catalogue))throw Error('Unrecognised station catalogue');
 const options=targets.map(t=>({...t,candidates:t.past?[]:nearestStations(D.destinations.find(p=>p.id===t.stop.place),catalogue,now)}));
 const ids=[...new Set(options.flatMap(x=>x.candidates.map(c=>String(c.station.station))))];
 if(!ids.length)throw Error('No eligible active station within '+MAX_KM+' km');
 const url='https://xmlweather.vedur.is/?op_w=xml&type=forec&lang=en&view=xml&ids='+encodeURIComponent(ids.join(';'));
 const raw=await liveFetch(url,'text'),xml=new DOMParser().parseFromString(raw,'application/xml');
 if(xml.querySelector('parsererror'))throw Error('Forecast response was not valid XML');
 const returned=new Map();
 for(const el of xml.querySelectorAll('station')){
  const id=String(el.getAttribute('id'));if(returned.has(id))continue;  // duplicate ids: first element wins
  returned.set(id,{valid:el.getAttribute('valid')==='1',err:textOf(el,'err'),issued:textOf(el,'atime'),
   records:[...el.querySelectorAll('forecast')].map(f=>({time:textOf(f,'ftime'),temp:textOf(f,'T'),wind:textOf(f,'F'),weather:textOf(f,'W')}))});
 }
 return options.map(o=>{
  if(o.past)return blank(o,{past:true});
  if(!o.candidates.length)return blank(o,{error:'no eligible active station within '+MAX_KM+' km.'});
  const {chosen,skipped,futureSeen}=pickForecast(o.candidates,returned,o.target,now);
  if(!chosen)return blank(o,{url,skipped,futureClock:futureSeen,error:'nearest stations returned no usable forecast ('+skipped.join('; ')+').'});
  return blank(o,{url,station:chosen.station,distance:chosen.distance,issued:chosen.issued,issuedMs:chosen.issuedMs,records:chosen.records,skipped,futureClock:futureSeen});
 });
}
function forecastMarkup(x,date,now=nowMs()){
 const name=place(x.stop).name,fail=t=>`<p><b>${esc(name)}</b>: ${esc(t)}</p>`;
 if(x.past)return fail('Visit time has already passed; no forecast applies.');
 if(x.error)return fail('Forecast unavailable: '+x.error);
 if(!x.station||x.distance>MAX_KM)return fail('Forecast unavailable: no eligible active station within '+MAX_KM+' km.');
 const target=Date.parse(date+'T'+x.stop.time+':00Z'),ev=evalForecast({valid:true,issued:x.issued,records:x.records},target,now);
 if(!ev.ok)return fail(ev.reason);
 const s=ev.sample;
 return `<article class="result-card"><h3>${esc(name)}</h3><p>${esc(s.weather||'Weather description unavailable')} · ${esc(s.temp||'—')} °C · wind ${esc(s.wind||'—')} m/s</p><p>Station used: ${esc(x.station.name)} (id ${esc(x.station.station)}, type ${esc(x.station.type||'unknown')}, ${x.distance.toFixed(1)} km away)<br>Model issue time ${esc(fmtUtc(ev.issuedMs))} (${esc(ageLabel(ev.issuedMs,now))})${ev.aging?' <span class="aging">Aging: issued over 6 h ago</span>':''}<br>Forecast time ${esc(fmtUtc(s.ms))} (${esc(offsetLabel(ev.offsetMs))})${x.skipped?.length?'<br>Closer station(s) skipped: '+esc(x.skipped.join('; ')):''}</p><p class="hint">A nearby-station sample around arrival, not a forecast for the entire visit or route. Terrain can make local conditions different. Nearest station availability is not guaranteed.</p><a href="${esc(x.url)}" target="_blank" rel="noopener">Forecast source (XML) ↗</a></article>`;
}
// CAP helpers.
function alertStatus(a,now){
 const expires=parseTime(a?.expires),onset=parseTime(a?.onset);
 if(Number.isFinite(expires)&&expires<=now)return 'expired';
 if(Number.isFinite(onset)&&onset>now)return 'upcoming';
 return 'active';
}
function filterAlerts(alerts,now){
 const refs=new Set();
 for(const a of alerts){const r=a?.references;for(const x of Array.isArray(r)?r:[r])if(x&&x.identifier!=null)refs.add(String(x.identifier));}
 const out={usable:[],expired:0,cancelled:0,superseded:0};
 for(const a of alerts){
  if(!a||typeof a!=='object')continue;
  if(a.msgtype==='Cancel')out.cancelled++;
  else if(alertStatus(a,now)==='expired')out.expired++;
  else if(a.identifier!=null&&refs.has(String(a.identifier)))out.superseded++;
  else out.usable.push(a);
 }
 return out;
}
const stamp=(ms,now)=>`${fmtUtc(ms)} (${ageLabel(ms,now)})`;
function volcanoMarkup(v,now){
 const g=v.vals?.current,a=v.vona?.current;
 const notice=(label,rec,limit)=>{
  const raw=rec?.published_at,ms=parseTime(raw);
  if(!rec)return '';
  if(!Number.isFinite(ms))return `<br>${label} publication date unavailable.`;
  let t=`<br>${label} published ${esc(stamp(ms,now))}`;
  if(now-ms>limit)t+=' <span class="stale">Old notice: may not reflect today</span> No newer notice was returned; this is the last published status, not a confirmation of current activity.';
  if(ms>now+FUTURE_SKEW_MS)t+=' <span class="stale">Time unverified</span>';
  if(PLACEHOLDER_RULE.test(String(raw).trim()))t+=' Time of day looks like a default (00:00); treat the date as approximate.';
  return t;
 };
 const lvl=g?.alert_level_info?.level,lvlOk=lvl!=null&&lvl!==''&&Number.isFinite(Number(lvl));
 const ground=g?esc(g.alert_level_info?.description_en||'Not supplied')+' · level '+(lvlOk?esc(lvl):'Not supplied'):'Not supplied';
 return `<p>Ground: ${ground}${notice('Ground status',g,VOLCANO_STALE_MS)}<br>Aviation: ${esc(a?.aviation_color?.code||'Not supplied')}${notice('Aviation code',a,VONA_STALE_MS)}</p><p class="hint">Regional context only; no volcanic hazard-area matching.</p>`;
}
function renderLive(results,plan,date,now){
 const [alerts,volcano,forecasts]=results;
 const capOk=alerts.status==='fulfilled'&&Array.isArray(alerts.value);
 const sents=capOk?alerts.value.map(a=>parseTime(a?.sent)).filter(Number.isFinite):[];
 const newestSent=sents.length?Math.max(...sents):NaN;
 const fcOk=forecasts.status==='fulfilled'&&Array.isArray(forecasts.value);
 const clockBad=sents.some(t=>t>now+FUTURE_SKEW_MS)||(Number.isFinite(newestSent)&&now-newestSent>365*DAY)||(fcOk&&forecasts.value.some(x=>x.futureClock));
 let html=`<p><b>Live requests completed.</b> Requested at ${esc(fmtUtc(now))}. These findings apply to the itinerary above on ${esc(date)}. No saved demo data is substituted for a failed source.</p>`;
 if(clockBad)html+='<p class="stale">Your device clock looks wrong or the source time is in the future; ages may be unreliable.</p>';
 // Data-as-of block.
 const rows=[];
 rows.push('<li>Warnings: '+(!capOk?'unavailable':Number.isFinite(newestSent)?'newest sent '+esc(stamp(newestSent,now)):'none returned')+'</li>');
 if(volcano.status==='fulfilled'&&volcano.value?.code==='ORA'){
  for(const [l,r] of [['Ground status',volcano.value.vals?.current],['Aviation code',volcano.value.vona?.current]]){const ms=parseTime(r?.published_at);rows.push('<li>'+l+': '+(Number.isFinite(ms)?esc(stamp(ms,now)):'date unavailable')+'</li>');}
 }else rows.push('<li>Volcano status: unavailable</li>');
 if(fcOk)for(const x of forecasts.value)rows.push('<li>Forecast, '+esc(place(x.stop).name)+': '+(x.station?'model issued '+esc(stamp(x.issuedMs,now)):'no usable forecast')+'</li>');
 else rows.push('<li>Forecasts: unavailable</li>');
 html+=`<div class="asof"><b>Data as of</b><ul>${rows.join('')}</ul></div>`;
 html+='<h3>Official warning matches</h3>';
 if(!capOk)html+='<p>Warning assessment unavailable: '+esc(alerts.reason?.message||'Unexpected response format')+'</p>';
 else{
  const f=filterAlerts(alerts.value,now),total=alerts.value.length;
  const malformed=f.usable.some(a=>!Array.isArray(a.polygon)||!a.polygon.length||!Number.isFinite(parseTime(a.onset))||!Number.isFinite(parseTime(a.expires)));
  if(f.expired)html+=`<p class="hint">${f.expired} expired alert(s) in the response were ignored.</p>`;
  if(f.cancelled+f.superseded)html+=`<p class="hint">${f.cancelled+f.superseded} cancelled or superseded alert(s) in the response were ignored.</p>`;
  for(const s of plan){
   const p=place(s),start=Date.parse(date+'T'+s.time+':00Z'),end=start+s.duration*60000;
   const matching=f.usable.filter(a=>Array.isArray(a.polygon)&&a.polygon.some(raw=>typeof raw==='string'&&E.inside(p.lon,p.lat,E.polygon(raw)))&&start<parseTime(a.expires)&&end>parseTime(a.onset));
   const none=total===0?`No active warnings were returned at ${esc(fmtUtc(now))}. This is not proof that none apply.`:`No overlap found in currently active warnings. This does not establish warning coverage for your future visit or provide historical warning coverage. Based on ${total} alert(s) returned${Number.isFinite(newestSent)?', newest sent '+esc(stamp(newestSent,now)):''}.`;
   html+=`<article class="result-card ${matching.length?'warning':'none'}"><h3>${esc(p.name)} · ${esc(s.time)}</h3>${matching.map(a=>{
    const sent=parseTime(a.sent),st=alertStatus(a,now),onset=parseTime(a.onset);
    return `<p><b>${esc(a.headline_en)}</b> ${st==='upcoming'?'Starts in '+esc(spanLabel(onset-now)):'Active'}${now-sent>CAP_OLD_SENT_MS?' <span class="stale">Issued over 48 h ago</span>':''}${sent>now+FUTURE_SKEW_MS?' <span class="stale">Time unverified</span>':''}</p><blockquote>${esc(a.description_en)}</blockquote><p>Valid ${esc(fmtUtc(onset))} → ${esc(fmtUtc(parseTime(a.expires)))}<br>Issued ${esc(stamp(sent,now))}</p><a target="_blank" rel="noopener" href="${source(a)}">Official notice ↗</a>`;}).join('')||'<p>'+none+'</p>'}${malformed?'<p>Some returned alerts lack usable area or time fields, so coverage is incomplete.</p>':''}<p class="hint">Forecasts are separate. Route and access restrictions remain unchecked.</p></article>`;
  }
 }
 html+='<h3>Öræfajökull · latest returned status</h3>';
 if(volcano.status==='fulfilled'&&volcano.value?.code==='ORA')html+=volcanoMarkup(volcano.value,now);
 else html+='<p>Live volcano status unavailable. '+esc(volcano.reason?.message||'Unexpected response')+'</p>';
 html+='<h3>Forecasts near your stops</h3>';
 html+=fcOk?forecasts.value.map(x=>forecastMarkup(x,date,now)).join(''):'<p>Forecasts unavailable: '+esc(forecasts.reason?.message)+'. No observations are substituted for forecasts.</p>';
 html+='<p class="hint">Live findings do not change the saved-demo schedule suggestions below. Forecasts are context, not a safety decision. Refresh manually; no background polling.</p>';
 return html;
}
async function runLive(){
 const problem=validate();if(problem){$('#live-output').textContent=problem;return;}
 // A new run supersedes any run still in flight; superseded results are discarded.
 const myId=++runId;liveBusy=true;$('#live-refresh').disabled=true;
 try{
  const plan=stops.map(s=>({...s})),date=$('#date').value,key=JSON.stringify({plan,date}),now=nowMs();
  $('#live-output').innerHTML='<p>Requesting official warnings, volcano status and nearby-station forecasts…</p>';
  const results=await Promise.allSettled([liveFetch('https://api.vedur.is/cap/capbroker/active/detailed/all'),liveFetch('https://api.vedur.is/volcanoes/volcanoes/ORA'),loadForecasts(plan,date,now)]);
  if(myId!==runId)return;
  if(key!==JSON.stringify({plan:stops,date:$('#date').value})){$('#live-output').innerHTML='<p>Your itinerary changed while loading. Check again for the edited plan.</p>';return;}
  $('#live-output').innerHTML=renderLive(results,plan,date,now);
 }catch(e){if(myId===runId)$('#live-output').textContent='Live check failed unexpectedly: '+(e?.message||e);}
 finally{if(myId===runId){liveBusy=false;$('#live-refresh').disabled=false;}}
}
// Editing the plan or resetting discards any in-flight run and clears the panel.
function invalidateLive(text){runId++;liveBusy=false;$('#live-refresh').disabled=false;$('#live-output').textContent=text;}
$('#live-refresh').addEventListener('click',runLive);
for(const selector of ['#stops','#date','#finish','#delay','#buffer'])$(selector).addEventListener('change',()=>invalidateLive('Itinerary edited. Fetch live data again to check this plan.'));
for(const selector of ['#reset','#add','#stops','#refinement'])$(selector).addEventListener('click',e=>{if(selector!=='#stops'||e.target.closest('[data-remove]'))invalidateLive('Plan may have changed. Fetch live data again for the current itinerary.');});
