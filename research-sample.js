import {seriesSample} from './research-series.js?v=1';
import {seriesStats,purpose} from './research-window.js?v=1';
import {Chess} from './vendor/chess.js';
import {ratingBand,mix,userList,sources,pickGames,eligible,parseGame,gameKey} from './research-core.js?v=14';

export function newStudy(options){
  return {id:crypto.randomUUID(),started:Date.now(),options,checked:[],requests:0,archives:0,lists:[],
    queue:mix(options.names),pool:[],sources:sources(),pending:[],work:null,player:null};
}
// Only the new selection is filtered. Existing pending/work can be resumed.
async function claim(run,candidates,patchFor,save,history){
  if(history)return history.claim(run,candidates,patchFor);
  Object.assign(run,patchFor(candidates));await save();
}
export async function sample(run,games,request,save,history=null){
  const excluded=history?await history.seen():new Set();
  if(run.options.days&&!run.frozen)return seriesSample(run,request,save,history,excluded);
  if(run.options.single)return singleSample(run,request,save,history,excluded);
  const o=run.options,counts=Object.create(null),seen=excluded,manual=o.names.length>0;
  for(const g of games){
    seen.add(g.id);
    for(const p of g.players)counts[p.name]=(counts[p.name]||0)+1;
  }
  const remaining=o.perBand?bandCounts(o,games):null;
  const unused=u=>!run.checked.includes(u)&&(counts[u]||0)<o.cap;
  while(!run.pending.length){
    if(!run.player){
      run.queue=run.queue.filter(unused);
      run.pool=run.pool.filter(unused);
      if(!run.queue.length&&!run.pool.length){
        if(manual)throw Error('Архивы указанных игроков исчерпаны. Можно скачать готовую часть.');
        if(!run.sources.length)run.sources=sources();
        const path=run.sources[0],list=userList(await request(path,'Ищу игроков · '+path.split('/')[1]));
        run.sources.shift();run.lists.push(path);
        run.pool=mix(list.filter(unused)).slice(0,30);
        await save();
        continue;
      }
      const name=run.queue.length&&(!run.pool.length||Math.random()<.8)?run.queue.shift():run.pool.shift();
      run.player={name,months:null};
    }
    const p=run.player,path='player/'+p.name+'/games/';
    if(!p.months){
      const data=await request(path+'archives','Проверяю архивы · '+p.name);
      p.months=mix((data.archives||[]).map(s=>s.match(/\/(\d{4}\/\d{2})$/)?.[1]).filter(Boolean).sort().slice(-3));
      run.checked.push(p.name);
    }
    if(!p.months.length||!unusedCap(p.name)){run.player=null;await save();continue;}
    const month=p.months[0];
    const data=await request(path+month,'Ищу партии · '+p.name+' · '+month);
    const rows=data.games||[];
    run.archives++;
    p.months.shift();
    if(!manual){
      const close=[],exact=[];
      for(const g of rows){
        if(!g.rated||g.rules!=='chess')continue;
        for(const u of [g.white,g.black]){
          if(!u||u.rating<o.lo||u.rating>o.hi||remaining&&!remaining.get(ratingBand(u.rating)[0]))continue;
          const name=u.username?.toLowerCase();
          if(name&&/^[a-z0-9_-]{2,50}$/.test(name)&&unused(name))
            (eligible(g,o)?exact:close).push(name);
        }
      }
      run.queue=[...new Set([...mix(exact),...run.queue,...mix(close)])].slice(0,80);
    }
    const candidates=pickGames(rows,o,seen,counts,o.count-games.length,remaining);
    await claim(run,candidates,pending=>({pending,
      player:!p.months.length||(!manual&&!pending.length&&run.queue.length)?null:p}),save,history);
    // A concurrent sampler may have claimed one of the selected games.
    // Restore the corresponding band vacancy if we could not reserve it.
    const accepted=new Set(run.pending.map(g=>g.id));
    for(const g of candidates)if(!accepted.has(g.id)){
      seen.add(g.id);
      if(remaining){
        const band=ratingBand(g.players[0].rating)[0];
        remaining.set(band,remaining.get(band)+1);
      }
    }
  }
  function unusedCap(name){return (counts[name]||0)<o.cap;}
}

// Monthly archives are read newest first. Greedy selection maximizes
// the number of games respecting a fixed elapsed-time gap.
export function spaced(rows,o,target,picked=[],excluded=new Set()){
  const out=picked.filter(g=>!excluded.has(g.id)),ids=new Set([...excluded,...out.map(g=>g.id)]);
  for(const g of [...rows].sort((a,b)=>b.end_time-a.end_time)){
    if(out.length>=o.count)break;
    if(out.length&&out.at(-1).date-g.end_time*1000<o.hours*3600000)continue;
    if(!eligible(g,{...o,target})||ids.has(gameKey(g)))continue;
    let parsed;
    try{parsed=parseGame(g);}catch{continue;}
    if(parsed){out.push(parsed);ids.add(parsed.id);}
  }
  return out;
}

async function singleSample(run,request,save,history,excluded){
  const o=run.options,manual=!!o.names.length;
  if(run.target&&!run.pending.length)throw Error('Доступные партии игрока закончились.');
  if(run.player?.picked)run.player.picked=run.player.picked.filter(g=>!excluded.has(g.id));
  while(!run.pending.length){
    if(!run.player){
      if(!run.queue.length&&!run.pool.length){
        if(manual)throw Error('Не нашлось подходящих партий у указанных игроков.');
        if(!run.sources.length)run.sources=sources();
        const path=run.sources[0],list=userList(await request(path,'Ищу случайного игрока'));
        run.sources.shift();run.lists.push(path);
        run.pool=mix(list.filter(n=>!run.checked.includes(n))).slice(0,30);
        await save();continue;
      }
      const name=run.queue.shift()||run.pool.shift();
      if(run.checked.includes(name))continue;
      run.player={name,months:null,picked:[],read:0};
    }
    const p=run.player,path='player/'+p.name+'/games/';
    if(!p.months){
      const data=await request(path+'archives','Проверяю игрока · '+p.name);
      p.months=(data.archives||[]).map(s=>s.match(/\/(\d{4}\/\d{2})$/)?.[1]).filter(Boolean).sort().reverse();
      run.checked.push(p.name);
    }
    if(p.months.length){
      const month=p.months[0];
      const {games=[]}=await request(path+month,p.name+' · '+month+' · отобрано '+p.picked.length);
      p.months.shift();run.archives++;p.read++;
      p.picked=spaced(games,o,p.name,p.picked,excluded);
      if(!manual&&!p.picked.length){
        const nearby=games.filter(g=>g.time_class===o.mode&&g.rated&&g.rules==='chess')
          .flatMap(g=>[g.white,g.black]).filter(u=>u?.rating>=o.lo&&u.rating<=o.hi);
        run.queue=mix([...new Set([...run.queue,...userList({players:nearby})])].filter(n=>!run.checked.includes(n))).slice(0,60);
      }
    }
    if(p.picked.length===o.count||!p.months.length||(!manual&&p.read>=3&&p.picked.length<Math.min(2,o.count))){
      if(p.picked.length&&(manual||p.picked.length>=Math.min(2,o.count))){
        await claim(run,p.picked,accepted=>accepted.length&&(manual||accepted.length>=Math.min(2,o.count))
          ?{target:p.name,pending:accepted,available:accepted.length,player:null}
          :{pending:[],player:null},save,history);
        if(!run.pending.length)for(const g of p.picked)excluded.add(g.id);
        continue;
      }
      run.player=null;
    }
    await save();
  }
}

// Collection runs contain only replayable games. A frozen analysis gets
// a separate checkpoint and must never fall back to random sampling.
export async function collect(run,request,save,check,history=null){
  while(run.collection.length<(run.available??run.options.count)){
    check();
    if(!run.pending.length)await sample(run,run.collection,request,save,history);
    check();
    run.collection.push(...run.pending.splice(0));
    await save();
  }
}
export function fromCollection(run,depth){
  if(!run.collection?.length)throw Error('Нет партий для анализа.');
  const options={...run.options,smart:false,deep:null,threshold:null,...depth,count:run.collection.length};
  return {...newStudy(options),target:run.target,sourceId:run.id,frozen:true,
    pending:run.collection.slice(),archives:run.archives,lists:run.lists,checked:run.checked,requests:run.requests};
}
export function exportCollection(run){
  return {schema:'last-plan.collection.v1',parameters:run.options,sample:{target:run.target||null,purpose:purpose(run.target),series:seriesStats(run.collection,run.target)},
    createdAt:run.started,games:run.collection};
}
export function importCollection(data){
  const fail=()=>{throw Error('Проверь формат выборки, состав партий и ходы.');};
  if(!/^last-plan\.(collection\.v1|research\.v(?:[2-9]|1[01]))$/.test(data?.schema)||
     !Array.isArray(data.games)||!data.games.length||data.games.length>500)fail();
  const {lo,hi,mode,clock='',single,hours=0,label}=data.parameters||{};
  const target=data.sample?.target||null;
  if(!Number.isInteger(lo)||!Number.isInteger(hi)||lo>hi||!['rapid','blitz','bullet'].includes(mode)||
    typeof clock!=='string'||typeof single!=='boolean'||single!==!!target||!Number.isFinite(hours))fail();
  const ids=new Set();
  const collection=data.games.map(g=>{
    if(typeof g.id!=='string'||!g.id||ids.has(g.id)||!Number.isFinite(g.date)||g.mode!==mode||
       !/^\d+(\+\d+)?$/.test(String(g.clock))||clock&&String(g.clock).replace(/\+0$/,'')!==clock||
       !Array.isArray(g.players)||g.players.length!==2||!Array.isArray(g.moves)||g.moves.length<2||g.moves.length>2000||
       !['1-0','0-1','1/2-1/2'].includes(g.resultRaw))fail();
    ids.add(g.id);
    const players=g.players.map(({name,rating,result})=>{
      if(typeof name!=='string'||!/^[-a-z0-9_]{2,50}$/i.test(name)||!Number.isFinite(rating)||
        ((!target||name===target)&&(rating<lo||rating>hi)))fail();
      return {name,rating,result:typeof result==='string'?result:undefined};
    });
    if(players[0].name===players[1].name||target&&!players.some(p=>p.name===target))fail();
    const board=new Chess(),san=g.moves.map(u=>{
      if(typeof u!=='string'||!/^([a-h][1-8]){2}[qrbn]?$/.test(u))fail();
      const m=board.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
      if(m.lan!==u)fail();
      return m.san;
    });
    return {id:g.id,url:String(g.url||''),date:g.date,players,mode,clock:g.clock,
      resultRaw:g.resultRaw,termination:String(g.termination||''),moves:g.moves,san};
  });
  const options={lo,hi,mode,clock,single,hours,label:String(label||mode).slice(0,120),names:[],count:collection.length};
  if(target&&data.parameters.days&&Number.isInteger(data.parameters.days)&&Number.isInteger(data.parameters.maxHours)){
    const {days,maxHours,anchor}=data.parameters;
    Object.assign(options,{days,maxHours,each:collection.length,anchor});
  }
  return {...newStudy(options),target,collection,imported:true};
}

export function bandCounts(o,games){
  const remaining=new Map();
  for(let lo=o.lo;lo<=o.hi;lo+=100)remaining.set(lo,o.perBand);
  for(const g of games){
    const lo=ratingBand(g.players[0].rating)[0];
    if(!remaining.get(lo)||ratingBand(g.players[1].rating)[0]!==lo)throw Error('Нарушен состав рейтинговой группы.');
    remaining.set(lo,remaining.get(lo)-1);
  }
  return remaining;
}
export function splitBands(run){
  const {perBand,...options}=run.options;
  const rows=[];
  for(const [lo,left] of bandCounts(run.options,run.collection)){
    if(left===perBand)continue;
    const hi=lo+99,count=perBand-left;
    const label=lo+'–'+hi+' · '+options.clockLabel;
    rows.push({id:run.id,started:run.started,fileName:'rating-'+lo+'-'+hi+'.json',
      options:{...options,lo,hi,label,count},archives:run.archives,lists:run.lists,checked:run.checked,requests:run.requests,
      collection:run.collection.filter(g=>ratingBand(g.players[0].rating)[0]===lo)});
  }
  return rows;
}
