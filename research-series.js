import {eligible,parseGame,gameKey,mix,sources,userList} from './research-core.js?v=14';
const hour=3600000,day=24*hour;
export function validateWindow(o){
  if(!(Number.isInteger(o.days)&&o.days>=1&&o.days<=365&&Number.isInteger(o.maxHours)&&o.maxHours>0&&o.maxHours>=o.hours))
    throw Error('Максимальный интервал должен быть не меньше минимального. Выбери период от 1 до 365 дней.');
  const min=(o.each-1)*o.hours;
  if(min>24*o.days)throw Error('Для такого числа партий нужен период минимум '+Math.ceil(min/24)+' дн.');
}
export function archiveMonths(end,days){
  const months=[],d=new Date(end);
  d.setUTCDate(1);d.setUTCHours(0,0,0,0);
  do{
    months.push(d.toISOString().slice(0,7).replace('-','/'));
    if(+d<=end-days*day)break;
    d.setUTCMonth(d.getUTCMonth()-1);
  }while(true);
  return months;
}
// Dynamic programming with a sliding maximum. A greedy nearest neighbour
// can lose the only legal bridge across a gap.
export function chain(rows,o){
  const sorted=[...rows].sort((a,b)=>a.end_time-b.end_time);
  const lengths=[],prev=[],q=[];
  let head=0,left=0,last=-1;
  for(let i=0;i<sorted.length;i++){
    const t=sorted[i].end_time;
    while(left<i&&sorted[left].end_time<=t-o.hours*3600){
      while(q.length>head&&lengths[q.at(-1)]<=lengths[left])q.pop();
      q.push(left++);
    }
    while(head<q.length&&sorted[q[head]].end_time<t-o.maxHours*3600)head++;
    const j=head<q.length?q[head]:-1;
    prev.push(j);lengths.push(j<0?1:lengths[j]+1);
    if(lengths[i]>=o.each)last=i;
  }
  const out=[];
  while(last>=0&&out.length<o.each){out.push(sorted[last]);last=prev[last];}
  return out;
}
export function openBands(run){
  const o=run.options,need=new Map();
  if(!o.cohort)return new Map([[o.lo,1]]);
  for(let lo=o.lo;lo<=o.hi;lo+=100)need.set(lo,o.people);
  for(const s of run.series||[])need.set(s.lo,need.get(s.lo)-1);
  return need;
}
function findSeries(rows,name,o,need,excluded){
  const bands=new Map(),seen=new Set();
  for(const g of rows){
    if(!eligible(g,{...o,target:name}))continue;
    const id=gameKey(g);
    if(seen.has(id)||excluded.has(id))continue;
    seen.add(id);
    const rating=[g.white,g.black].find(p=>p.username.toLowerCase()===name).rating;
    const lo=o.cohort?Math.floor(rating/100)*100:o.lo;
    if(!need.get(lo))continue;
    if(!bands.has(lo))bands.set(lo,[]);
    bands.get(lo).push(g);
  }
  for(const [lo,list] of bands){
    while(list.length>=o.each){
      const picks=chain(list,o);
      if(!picks.length)break;
      const games=[];
      for(const row of picks){
        let g;
        try{g=parseGame(row);}catch{}
        if(!g){list.splice(list.indexOf(row),1);break;}
        games.push(g);
      }
      if(games.length===o.each)return {lo,name,games};
    }
  }
}
async function inspect(run,name,request,need,excluded){
  const o=run.options,end=run.started,months=archiveMonths(end,o.days),rows=[],near=new Map();
  let read=0;
  let available=months;
  // Skip inactive accounts via the small index before fetching large archives.
  if(!o.names.length&&months.length>=3){
    const index=await request('player/'+name+'/games/archives','Проверяю активность · '+name);
    const entries=new Set((index.archives||[]).map(u=>u.match(/\/(\d{4}\/\d{2})$/)?.[1]));
    available=months.filter(m=>entries.has(m));
  }
  for(const month of available){
    const data=await request('player/'+name+'/games/'+month,'Проверяю '+name+' · '+month);
    read++;
    for(const g of data.games||[]){
      if(g.end_time*1000>end||g.end_time*1000<end-o.days*day||g.time_class!==o.mode||
         !g.rated||g.rules!=='chess'||o.clock&&String(g.time_control).replace(/\+0$/,'')!==o.clock)continue;
      rows.push(g);
      for(const p of [g.white,g.black]){
        const u=p?.username?.toLowerCase();
        if(u&&u!==name&&/^[-a-z0-9_]{2,50}$/.test(u)&&p.rating>=o.lo&&p.rating<=o.hi&&
          (!o.cohort||need.get(Math.floor(p.rating/100)*100)))near.set(u,(near.get(u)||0)+1);
      }
    }
    const match=findSeries(rows,name,o,need,excluded);
    if(match)return {match,near,read};
    const remainingHours=(Date.parse(month.replace('/','-')+'-01T00:00:00Z')-(end-o.days*day))/hour;
    if(o.hours&&rows.length+Math.ceil(Math.max(0,remainingHours)/o.hours)<o.each)break;
  }
  return {near,read};
}
export async function seriesSample(run,request,save,history,excluded){
  const o=run.options,manual=o.names.length>0;
  validateWindow(o);
  run.series??=[];
  const need=openBands(run),seen=new Set([...run.checked,...run.series.map(s=>s.name)]);
  if(![...need.values()].some(n=>n>0)||run.target)throw Error('Все серии собраны.');
  while(!run.pending.length){
    run.queue=[...new Set(run.queue.filter(n=>!seen.has(n)))];
    if(!run.queue.length){
      if(manual)throw Error('У указанных игроков нет больше полных серий за выбранный период.');
      if(!run.sources.length)run.sources=sources();
      const path=run.sources[0],list=userList(await request(path,'Ищу активных игроков'));
      run.sources.shift();run.lists.push(path);
      run.queue=mix(list.filter(n=>!seen.has(n))).slice(0,40);
      if(!run.queue.length){await save();continue;}
    }
    const batch=run.queue.slice(0,3);
    const results=await Promise.allSettled(batch.map(n=>inspect(run,n,request,need,excluded)));
    const failure=results.find(r=>r.status==='rejected');
    if(failure)throw failure.reason;
    const nearby=new Map();
    for(const [i,res] of results.entries()){
      const {match,near,read}=res.value,name=batch[i];
      run.archives+=read;
      for(const [u,n] of near)nearby.set(u,(nearby.get(u)||0)+n);
      if(match){
        const {lo,games}=match;
        const patch=accepted=>{
          if(accepted.length!==o.each)return {pending:[]};
          return {pending:accepted,series:[...run.series,{lo,name,ids:accepted.map(g=>g.id)}],
            ...(!o.cohort?{target:name,available:o.each}:{})};
        };
        if(history)await history.claim(run,games,patch);
        else Object.assign(run,patch(games));
      }
      seen.add(name);run.checked.push(name);run.queue.shift();
      if(run.pending.length)break;
    }
    if(!manual){
      const names=mix([...nearby.keys()]).filter(u=>!seen.has(u)).sort((a,b)=>nearby.get(b)-nearby.get(a));
      run.queue=[...new Set([...run.queue.slice(0,2),...names,...run.queue])].slice(0,120);
    }
    await save();
  }
}
export function splitSeries(run,list=run.collection){
  const byId=new Map(list.map(g=>[g.id,g]));
  return (run.series||[]).flatMap(({lo,name,ids})=>{
    const collection=ids.map(id=>byId.get(id)).filter(Boolean);
    if(collection.length!==ids.length)return [];
    const {cohort,people,...base}=run.options;
    return [{...run,options:{...base,names:[],single:true,lo,hi:lo+99,count:ids.length,
      label:lo+'–'+(lo+99)+' · '+name+' · '+base.clockLabel},target:name,collection,
      fileName:lo+'-'+name+'.json',series:undefined}];
  });
}
