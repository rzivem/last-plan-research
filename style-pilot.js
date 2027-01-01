import {pawn810} from './style-risk810.js?v=8.10';
import {Chess} from './vendor/chess.js';
import {exchangeAfter,VAL} from './style-v6.js?v=8.4';
export const pilotId='last-plan.style.sample6.v1';
export const limits={d:16,t:2000,audit:true};
const sq=q=>'abcdefgh'[q&7]+(8-(q>>4));
const uci=m=>sq(m.from)+sq(m.to)+(m.promotion||'');
const user=p=>p?.name?.trim().toLowerCase();
const topics=['risk','material','exchange'];
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
// Fixed pseudo-random ranks use source IDs, not the played move or result.
function rank(s){
  let x=2166136261;
  for(const c of 'style6-v1/'+s)x=Math.imul(x^c.charCodeAt(0),16777619);
  x^=x>>>16;x=Math.imul(x,0x7feb352d);x^=x>>>15;x=Math.imul(x,0x846ca68b);
  return (x^(x>>>16))>>>0;
}
function ordered(list,key){
  return list.map(x=>[rank(key(x)),x]).sort((a,b)=>a[0]-b[0]).map(t=>t[1]);
}
export function collectSources(sources){
  const ids=new Map(),players=new Map(),opponents=new Set();let duplicates=0;
  for(const [source,rows] of sources.entries()){
    if(!Array.isArray(rows)||!rows.length)throw Error('Нужны полные JSON с партиями.');
    for(const g of rows){
      const id=g?.lichess?.id,j=g?.targets?.[0],p=g?.players?.[j],name=user(p),op=user(g?.players?.[1-j]);
      if(!/^[a-zA-Z0-9]{8}$/.test(id||'')||g.clock!=='600+0'||!Array.isArray(g.moves)||!g.moves.length||
        g.moves.length>2000||g.targets?.length!==1||![0,1].includes(j)||!name||!op||name===op||
        !Number.isFinite(g.date)||!Number.isInteger(p.rating)||!Array.isArray(g.lichess.evaluations))
        throw Error('Для №6 выбери полные JSON Lichess 10+0 с оценками и одной целевой стороной.');
      const band=Math.floor(p.rating/100)*100;
      if(band<1100||band>2100||Math.floor(g.players[1-j].rating/100)*100!==band)
        throw Error('Для №6 нужны игроки одной сотни в диапазоне 1100–2199.');
      if(ids.has(id)){
        const old=ids.get(id);
        if(old.name!==name||old.op!==op||old.j!==j||old.g.date!==g.date||
          old.g.moves.join(' ')!==g.moves.join(' '))throw Error('Конфликт данных партии '+id);
        duplicates++;continue;
      }
      if(opponents.has(name)||opponents.has(op)||players.has(op))
        throw Error('Пересечение участников в партии '+id+'. Проверь состав исходных выборок.');
      const row={g,id,j,source,name,op,band};
      if(!players.has(name))players.set(name,[]);
      players.get(name).push(row);ids.set(id,row);opponents.add(op);
    }
  }
  if(!players.size)throw Error('Пустая выборка.');
  for(const [name,list] of players){
    if(list.length!==40||list.some(t=>t.band!==list[0].band)||new Set(list.map(t=>t.g.date)).size!==40)
      throw Error(name+' · для №6 нужны 40 партий одной сотни с разным временем, найдено '+list.length+'.');
    list.sort((a,b)=>a.g.date-b.g.date);
    list.forEach((v,i)=>{v.half=+(i>=20);v.cell=2*v.half+v.j;});
  }
  return {players,duplicates,count:ids.size};
}
// Only board state, legal alternatives and the evaluation BEFORE the move.
// No actual continuation is passed to the theme classifier.
export function classifyOptions(c,legal){
  const found={};
  for(const m of legal){
    if(m.piece==='k'||m.promotion)continue;
    const capture=!!m.captured,equal=capture&&m.captured!=='p'&&m.piece!=='p'&&VAL[m.captured]===VAL[m.piece];
    c._makeMove(m);
    try{
      const attacked=c.isAttacked(sq(m.to),c.turn());
      if(!attacked&&!capture)continue;
      const net=attacked||(m.flags&4)?exchangeAfter(c,m):VAL[m.captured];
      if(net==null)continue;
      if(!found.exchange&&equal&&net===0)found.exchange=uci(m);
      if(!found.material&&capture&&net>=1)found.material=uci(m);
      if(!found.risk&&m.piece!=='p'&&attacked&&net<0&&
        (c.inCheck()||capture||Math.abs((m.to&7)-(c._kings[c.turn()]&7))<=1&&
        Math.abs((m.to>>4)-(c._kings[c.turn()]>>4))<=2))found.risk=uci(m);
    }finally{c._undoMove();}
    if(found.risk&&found.material&&found.exchange)break;
  }
  return found;
}
// The new selector receives no actual move or engine result.
export function classify810(c,legal,previousCapture=null){
  const pool=legal.filter(m=>sq(m.to)!==previousCapture);
  const {exchange,material}=classifyOptions(c,pool);
  const tags={};
  if(exchange)tags.exchange=exchange;
  if(material)tags.material=material;
  for(const m of pool){
    if(m.piece!=='p'||m.captured||m.promotion)continue;
    c._makeMove(m);
    try{
      if(pawn810(c,m,exchangeAfter(c,m))){tags.pawn=uci(m);break;}
    }finally{c._undoMove();}
  }
  return tags;
}
function candidates(row){
  const {g,j,id}=row,c=new Chess(),list=[];
  let previousCapture=null;
  for(const [i,u] of g.moves.entries()){
    const moves=c._moves();
    if(i>=20&&i%2===j&&moves.length>=2&&!c.inCheck()&&!c.isInsufficientMaterial()&&!c.isDrawByFiftyMoves()){
      const before=g.lichess.evaluations[i-1]?.eval;
      if(Number.isFinite(before)&&Math.abs(before)<=500)list.push({i,fen:c.fen(),previousCapture,before});
    }
    const m=moves.find(x=>uci(x)===u);
    if(!m)throw Error('Нелегальный ход '+id+' · '+(i+1));
    previousCapture=m.captured?sq(m.to):null;
    c._makeMove(m);
  }
  return ordered(list,p=>id+'/'+p.i);
}
export function selectPlayer(rows,extended=false,offset=null){
  const themes=extended?['pawn','material','exchange']:topics;
  const used=new Set(),positions=new Set(),slots=[],counts=[0,0,0,0];
  const games=ordered(rows,r=>r.id).map(r=>({...r,choices:candidates(r)}));
  const order=ordered([0,1,2,3],x=>rows[0].id+'/'+x);
  function take(cell,theme,strict=true){
    const pool=games.filter(t=>!used.has(t.id)&&(!strict||t.cell===cell))
      .sort((a,b)=>counts[a.cell]-counts[b.cell]);
    for(const row of pool)for(const p of row.choices){
      const key=p.fen.split(' ').slice(0,4).join(' ');
      if(positions.has(key))continue;
      if(theme){
        if(!p.tags){const c=new Chess(p.fen);p.tags=extended?classify810(c,c._moves(),p.previousCapture):classifyOptions(c,c._moves());}
        if(theme==='any'?!Object.keys(p.tags).length:!p.tags[theme])continue;
      }
      used.add(row.id);positions.add(key);counts[row.cell]++;
      const g=row.g;
      slots.push({source:row.source,game:row.id,player:g.players[row.j].name,rating:g.players[row.j].rating,
        j:row.j,half:row.half,i:p.i,fen:p.fen,beforeWhiteCp:p.before,played:g.moves[p.i],
        sample:theme?'targeted':'random',theme:theme==='any'?Object.keys(p.tags)[0]:theme,tags:theme?p.tags:undefined});
      return true;
    }
    return false;
  }
  // Fill random controls before calculating any thematic tags.
  for(let n=0;n<2;n++)for(const cell of order)take(cell,null);
  while(slots.length<8&&take(null,null,false)){}
  if(extended){
    // Repeat a theme with the same colour in the other chronological half.
    const start=offset??rank(rows[0].id)%3;
    const flip=rank(rows[0].id+'/colour')%2;
    for(const cell of order){
      const theme=themes[(start+((cell%2)^flip))%3];
      take(cell,theme)||take(cell,theme,false)||take(cell,'any')||take(cell,'any',false);
    }
    return slots;
  }
  const wish=ordered(themes,x=>rows[0].id+x);
  wish.push(themes[rank(rows[0].id)%3]);
  for(const [k,cell] of order.entries())
    take(cell,wish[k])||take(cell,'any')||take(cell,wish[k],false)||take(cell,'any',false);
  return slots;
}
export async function pilotPlan(sources,progress=()=>{},active=()=>true,extended=false){
  const {players,count,duplicates}=collectSources(sources),batches=[];
  const cohorts=extended?ordered([...players.values()],list=>list[0].id):[...players.values()];
  const offsets=new Map(cohorts.map((list,i)=>[list,i%3]));
  for(const list of players.values()){
    if(!active())return null;
    batches.push(selectPlayer(list,extended,offsets.get(list)));
    progress(batches.length,players.size);
    await pause();
  }
  if(!active())return null;
  const tasks=[];
  for(let round=0;round<12;round++)for(const list of batches)if(list[round])tasks.push(list[round]);
  if(!tasks.length)throw Error('Нет подходящих позиций после дебюта.');
  return {schema:pilotId,...(extended?{selector:"8.10"}:{}),players:players.size,count,duplicates,tasks,limits:{...limits},pov:'side-to-move',plyBase:0};
}

const win=cp=>100/(1+Math.exp(-.00368208*cp));
export function resultFor(task,r){
  const legal=new Set(new Chess(task.fen)._moves().map(uci));
  if(!legal.has(task.played)||!Number.isInteger(r?.depth)||r.depth<1||
    r.mpv?.length!==Math.min(5,legal.size)||r.mpvDepths?.length!==r.mpv.length||
    new Set(r.mpv.map(x=>x[0])).size!==r.mpv.length||
    !r.mpv.every(([u,cp],k)=>legal.has(u)&&Number.isFinite(cp)&&Math.abs(cp)<=100000&&
      r.mpvDepths[k]===r.depth&&(!k||cp<=r.mpv[k-1][1])))throw Error('Неполный MultiPV · '+task.game+' · '+(task.i+1));
  const top=win(r.mpv[0][1]),played=r.mpv.find(([u])=>u===task.played);
  const close=r.mpv.filter(([,cp])=>top-win(cp)<=5).length;
  const status=top<=10||top>=90?'decided':!played?'outside':top-win(played[1])>5?'loss':close<2?'single':'choice';
  return {mpv:r.mpv,depth:r.depth,depths:r.mpvDepths,ms:r.ms,close,status,
    lines:r.lines?.map(line=>line.slice(0,8)),lossPP:played?top-win(played[1]):null};
}
export function progress6(job){
  const groups={...(job.selector==="8.10"?{pawn:0}:{}),random:0,targeted:0,risk:0,material:0,exchange:0};
  let done=0,choice=0,low=0;
  for(const t of job.tasks){
    groups[t.sample]++;
    if(t.theme)groups[t.theme]++;
    if(!t.result||t.result.pending)continue;
    done++;if(t.result.status==='choice')choice++;if(t.result.depth<12)low++;
  }
  return {...groups,total:job.tasks.length,done,choice,low};
}
export async function executePilot(job,pool,active,persist){
  const indices=[],fens=[];
  job.tasks.forEach((t,i)=>{if(!t.result||t.result.pending){indices.push(i);fens[i]=t.fen;}});
  async function pass(list,config){
    await pool.pass(fens,list,config,async(i,r)=>{
      if(!active())return;
      const t=job.tasks[i];
      let result=resultFor(t,r);
      if(result.depth<12&&config.t===limits.t)result.pending=true;
      else if(t.result?.pending){
        const first=t.result;
        if(first.depth>result.depth)result={...first,pending:false};
        result.initialDepth=first.depth;result.retryDepth=r.depth;
      }
      // Do not advance in-memory progress if the storage transaction fails.
      await persist(i,result);
      t.result=result;
    });
  }
  await pass(indices.filter(i=>!job.tasks[i].result),limits);
  if(active()){
    const retry=indices.filter(i=>job.tasks[i].result?.pending);
    if(retry.length)await pass(retry,{...limits,t:4000});
  }
}
export function exportPilot(job){
  return {...job,engine:'Stockfish 19 lite',summary:progress6(job),
    protocol:{random:8,targeted:4,minPly:20,maxAbsBeforeCp:500,mpv:5,retryBelowDepth:12,retryMs:4000,
      status:'choice: played within 5 pp with another comparable move; outside: played absent from MultiPV',
      independentSamples:false,groupByPlayer:true,doNotPool:['random','targeted']}};
}

// A portable plan contains only selected positions. Validate its FEN, legal
// move and side again before any UCI command. Never trust uploaded limits.
export async function readPilot(data,progress=()=>{},active=()=>true){
  if(data.schema!==pilotId||!Array.isArray(data.tasks)||!data.tasks.length||data.tasks.length>24000)
    throw Error('Неверный формат плана №6.');
  const games=new Set(),people=new Map(),tasks=[];
  for(const [i,t] of data.tasks.entries()){
    if(!active())return null;
    const fail=()=>{throw Error('Неверная позиция №6 · '+(i+1));};
    if(typeof t.fen!=='string'||t.fen.length>120||!/^[-a-zA-Z0-9/ ]+$/.test(t.fen)||
      !/^[a-zA-Z0-9]{8}$/.test(t.game)||games.has(t.game)||typeof t.player!=='string'||!t.player.trim()||
      !Number.isInteger(t.i)||t.i<20||t.i>1999||t.i%2!==t.j||![0,1].includes(t.half)||
      !Number.isInteger(t.rating)||t.rating<1100||t.rating>=2200||!Number.isFinite(t.beforeWhiteCp)||
      Math.abs(t.beforeWhiteCp)>500||!['random','targeted'].includes(t.sample))fail();
    const c=new Chess(t.fen),legal=c._moves();
    if(c.fen()!==t.fen||c.turn()!==(t.j?'b':'w')||c.inCheck()||c.isDraw()||legal.length<2||
       !legal.some(m=>uci(m)===t.played)||+t.fen.split(' ')[5]!==Math.floor(t.i/2)+1)fail();
    if(t.sample==='targeted'&&(!(data.selector==='8.10'?['pawn','material','exchange']:topics).includes(t.theme)||!legal.some(m=>uci(m)===t.tags?.[t.theme])))fail();
    if(t.sample==='random'&&t.theme!=null)fail();
    games.add(t.game);
    const name=t.player.trim().toLowerCase();
    if(!people.has(name))people.set(name,{random:0,targeted:0,seen:new Set()});
    const p=people.get(name),key=t.fen.split(' ').slice(0,4).join(' ');
    if(p.seen.has(key)||++p[t.sample]>(t.sample==='random'?8:4))fail();
    p.seen.add(key);
    const task={...t};
    if(t.result){
      const r=resultFor(task,{...t.result,mpvDepths:t.result.depths});
      task.result={...t.result,...r};
    }
    tasks.push(task);
    if(i%50===0){progress(i+1,data.tasks.length);await pause();}
  }
  if(people.size!==data.players||!Number.isInteger(data.count)||data.count!==people.size*40)throw Error('Проверь размер плана №6.');
  return {schema:pilotId,...(data.selector==="8.10"?{selector:"8.10"}:{}),players:people.size,count:data.count,duplicates:data.duplicates||0,
    tasks,limits:{...limits},pov:'side-to-move',plyBase:0};
}

export function coverage810(tasks){
  const groups={};
  for(const t of tasks){
    const key=t.theme||'random',people=groups[key]??=new Map();
    const name=t.player.trim().toLowerCase();
    people.set(name,(people.get(name)||0)|(1<<t.half));
  }
  return Object.fromEntries(Object.entries(groups).map(([k,people])=>[k,{
    players:people.size,both:[...people.values()].filter(x=>x===3).length
  }]));
}
