(function(root){
'use strict';
function polygon(raw){return raw.trim().split(/\s+/).map(p=>{const [lat,lon]=p.split(',').map(Number);return [lon,lat];});}
function inside(x,y,ring){let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){
 const [a,b]=ring[i],[c,d]=ring[j];const cross=(x-a)*(d-b)-(y-b)*(c-a);
 if(Math.abs(cross)<1e-9&&x>=Math.min(a,c)&&x<=Math.max(a,c)&&y>=Math.min(b,d)&&y<=Math.max(b,d))return true;
 if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)hit=!hit;
}return hit;}
const minutes=t=>{const [h,m]=t.split(':').map(Number);return h*60+m;};
const clock=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
function assess(stop,date,data){
 const place=data.destinations.find(p=>p.id===stop.place);
 if(!place)return {status:'unknown',matches:[],reason:'Destination unavailable'};
 if(!['2026-11-13','2026-11-14'].includes(date))return {status:'unknown',matches:[],reason:'Outside this demonstration’s 13–14 November 2026 window.'};
 const start=Date.parse(date+'T'+stop.time+':00Z'),end=start+stop.duration*60000;
 if(!Number.isFinite(start)||!Number.isFinite(end)||stop.duration<=0)return {status:'unknown',matches:[],reason:'Invalid visit interval'};
 const matches=data.alerts.filter(a=>a.polygon?.some(p=>inside(place.lon,place.lat,polygon(p)))&&start<Date.parse(a.expires)&&end>Date.parse(a.onset));
 return {status:matches.length?'warning':'none',matches,reason:matches.length?'Location and visit time overlap a saved warning.':'No matching warning in this saved snapshot. Other checks remain unavailable.'};
}
function refine(stops,date,data,options){
 const revised=[],changes=[];let previousEnd=-Infinity;
 for(const stop of stops){
  const original=minutes(stop.time),initial=assess(stop,date,data);let chosen=null;
  for(let t=original;t<=Math.min(original+options.maxDelay,options.finish-stop.duration);t+=15){
   if(stop.fixed&&t!==original)break;
   if(t<previousEnd+options.buffer)continue;
   const candidate={...stop,time:clock(t)};
   if(assess(candidate,date,data).status==='none'){chosen=candidate;break;}
  }
  if(!chosen){chosen={...stop};changes.push({id:stop.id,kind:'unresolved',reason:stop.fixed?'Fixed booking: no change proposed. Review matching warnings and timing conflicts.':'No assessed later slot fits the delay, buffer and finish constraints.'});}
  else if(chosen.time!==stop.time){changes.push({id:stop.id,kind:'shift',before:stop.time,after:chosen.time,reason:initial.status==='warning'?'Moved beyond the matching recorded warning interval. This does not establish improved weather.':'Shifted to preserve the selected scheduling buffer after the preceding stop.'});}
  previousEnd=Math.max(previousEnd,minutes(chosen.time)+chosen.duration);revised.push(chosen);
 }
 return {stops:revised,changes};
}
root.TripEngine={polygon,inside,minutes,clock,assess,refine};
if(typeof module!=='undefined')module.exports=root.TripEngine;
})(globalThis);
