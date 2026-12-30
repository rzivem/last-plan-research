import {Chess} from './vendor/chess.js';

const band=r=>Math.floor(r/100)*100;
const user=s=>typeof s==='string'&&/^[a-z0-9_-]{2,30}$/i.test(s);
const valid=id=>typeof id==='string'&&/^[a-z0-9]{8}$/i.test(id);
function shuffle(a){
  for(let i=a.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}
export function draft(first,last,people,count,until=Date.now()){
  if(![first,last,people,count].every(Number.isInteger)||first%100||last%100||
    first<400||last>2400||last<first||people<1||people>100||count<1||count>60)
    throw Error('Проверь сотни и размер выборки.');
  if(((last-first)/100+1)*people*count>2000)throw Error('До 2000 партий за раз. Раздели сбор по сотням.');
  const groups={};
  for(let i=first;i<=last;i+=100)groups[i]=0;
  return {groups,people,count,until,since:until-180*86400000,queue:[],checked:[],arenas:[],games:[]};
}
export const complete=d=>Object.values(d.groups).every(n=>n===d.people);
function players(g){
  return [g.players?.white,g.players?.black];
}
function human(p){
  return user(p?.user?.name)&&!p.user.title&&!p.provisional&&Number.isInteger(p.rating);
}
export function convert(g,d,name){
  const pair=players(g),j=pair.findIndex(p=>p?.user?.name?.toLowerCase()===name);
  if(j<0||!valid(g.id)||g.rated!==true||g.variant!=='standard'||g.speed!=='rapid'||
    g.clock?.initial!==600||g.clock.increment!==0||g.initialFen||
    !Number.isFinite(g.createdAt)||g.createdAt<d.since||g.createdAt>d.until||
    !['normal','mate','resign','stalemate','timeout','draw','outoftime'].includes(g.status)||
    !pair.every(human)||!Array.isArray(g.analysis)||typeof g.moves!=='string')return;
  const group=band(pair[j].rating);
  if(!(d.groups[group]<d.people)||band(pair[1-j].rating)!==group)return;
  const san=g.moves.trim().split(/\s+/);
  if(san.length<2||san.length>2000||!g.analysis.length||g.analysis.length>san.length)return;
  // Lichess may omit the terminal checkmate. Keep that missing evaluation explicit.
  const evaluations=Array.from(g.analysis,a=>Number.isInteger(a?.eval)?{eval:a.eval}:
    Number.isInteger(a?.mate)?{mate:a.mate}:null);
  if(evaluations.includes(null)||evaluations.length<san.length-1)return;
  const c=new Chess();
  let moves;
  try{moves=san.map(s=>c.move(s,{strict:true}).lan);}catch{return;}
  if(evaluations.length<san.length){
    if(!c.isCheckmate())return;
    evaluations.push(null);
  }
  return {players:pair.map(p=>({name:p.user.name,rating:p.rating})),moves,targets:[j],roots:[],
    date:g.createdAt,clock:'600+0',termination:g.status,url:'https://lichess.org/'+g.id,
    resultRaw:g.winner==='white'?'1-0':g.winner==='black'?'0-1':'1/2-1/2',
    lichess:{id:g.id,group,evaluations,source:g.studySource||'user'}};
}
export function enqueue(d,entries){
  const seen=new Set([...d.checked,...d.queue.map(x=>x.name)]);
  for(const [s,rating] of shuffle(entries)){
    if(!user(s)||seen.has(s.toLowerCase())||d.queue.length>=5000)continue;
    const name=s.toLowerCase();
    seen.add(name);d.queue.push({name,rating});
  }
}
export function take(d,name,rows,excluded){
  const seen=new Set(),bins=new Map(),peers=[];
  for(const g of rows){
    if(!g||g.variant!=='standard'||g.speed!=='rapid'||g.rated!==true)continue;
    for(const p of players(g))if(human(p)&&d.groups[band(p.rating)]<d.people)
      peers.push([p.user.name,p.rating]);
    if(seen.has(g.id)||excluded.has(g.id))continue;
    const game=convert(g,d,name);
    if(!game)continue;
    seen.add(g.id);
    const k=game.lichess.group;
    if(!bins.has(k))bins.set(k,[]);
    bins.get(k).push(game);
  }
  d.checked.push(name);
  enqueue(d,peers);
  for(const [k,list] of bins){
    if(list.length<d.count)continue;
    const selected=list.slice(0,d.count).reverse();
    d.groups[k]++;
    for(const g of selected){excluded.add(g.lichess.id);d.games.push(g);}
    break;
  }
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let next=0;
async function api(path,signal,json=false){
  while(Date.now()<next){signal.throwIfAborted();await wait(Math.min(250,next-Date.now()));}
  const response=await fetch('https://lichess.org/api/'+path,{signal,
    headers:{Accept:json?'application/json':'application/x-ndjson'}});
  next=Date.now()+1000;
  if(response.status===429){
    next=Date.now()+Math.max(60,Number(response.headers.get('Retry-After'))||0)*1000;
    throw Error('Лимит Lichess. Подожди минимум минуту и продолжи сбор.');
  }
  if(response.status===404||response.status===410)return null;
  if(!response.ok)throw Error('Lichess · HTTP '+response.status);
  if(json)return response.json();
  return (await response.text()).split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s));
}
export async function collect(d,excluded,signal,save,progress){
  for(const g of d.games)excluded.add(g.lichess.id);
  let arenas,missing=0;
  for(let n=0;n<300&&!complete(d);n++){
    signal.throwIfAborted();
    const priority=p=>p.rating==null?-2:d.groups[band(p.rating)]<d.people?d.groups[band(p.rating)]:Infinity;
    d.queue.sort((a,b)=>priority(a)-priority(b));
    if(!d.queue.length||!Number.isFinite(priority(d.queue[0]))){
      progress('Ищу игроков в открытых аренах…');
      if(!arenas){
        const data=await api('tournament',signal,true);
        arenas=[...data?.finished||[],...data?.started||[]].filter(a=>valid(a.id)&&a.rated&&
          a.variant?.key==='standard'&&!d.arenas.includes(a.id)&&a.nbPlayers>0)
          .sort((a,b)=>Number(b.perf?.key==='rapid')-Number(a.perf?.key==='rapid')||b.nbPlayers-a.nbPlayers);
      }
      const arena=arenas.shift();
      if(!arena)break;
      const rows=await api('tournament/'+arena.id+'/results?nb=3000',signal);
      d.arenas.push(arena.id);
      enqueue(d,(rows||[]).filter(x=>!x.title&&d.groups[band(x.rating)]<d.people).map(x=>[x.username,x.rating]));
    }else{
      const {name}=d.queue[0];
      progress('Проверяю архив '+name);
      const query=new URLSearchParams({analysed:true,evals:true,rated:true,perfType:'rapid',
        finished:true,ongoing:false,moves:true,sort:'dateDesc',since:d.since,until:d.until,max:Math.min(400,Math.max(30,d.count*6))});
      const rows=await api('games/user/'+name+'?'+query,signal);
      if(!rows&&++missing>=3)throw Error('Lichess не отдаёт архивы (404). Повтори позже или выбери PGN.');
      if(rows)missing=0;
      d.queue.shift();
      take(d,name,rows||[],excluded);
    }
    await save();
  }
}

// Database PGNs contain one main line. Reject variations instead of attributing
// their evaluations to moves from the played game.
export function archiveRow(text){
  if(!text.includes('[%eval ')||!text.includes('[TimeControl "600+0"]'))return;
  const h=Object.fromEntries([...text.matchAll(/^\[(\w+) "([^"\r\n]*)"\]\s*$/gm)].map(m=>[m[1],m[2]]));
  const id=h.Site?.match(/^https:\/\/lichess\.org\/([\w]{8})(?:\/(?:white|black))?$/)?.[1];
  if(!id||!/^Rated Rapid (game|tournament)/i.test(h.Event)||h.FEN||h.SetUp==='1'||
    (h.Variant&&h.Variant!=='Standard')||!['1-0','0-1','1/2-1/2'].includes(h.Result)||
    !['Normal','Time forfeit'].includes(h.Termination))return;
  const player=k=>({user:{name:h[k],title:h[k+'Title']},rating:Number(h[k+'Elo'])});
  const body=text.replace(/^\[.*\]$/gm,'').trim();
  const moves=[],analysis=[];
  for(const [token] of body.matchAll(/\{[^}]*\}|[^\s{}]+/g)){
    if(token.startsWith('{')){
      const value=token.match(/\[%eval\s+(#?-?\d+(?:\.\d+)?)(?:,\d+)?\]/)?.[1];
      if(value){
        if(!moves.length||analysis[moves.length-1])return;
        analysis[moves.length-1]=value.startsWith('#')?{mate:Number(value.slice(1))}:{eval:Math.round(100*Number(value))};
      }
    }else{
      const move=token.replace(/^\d+\.+/,'').replace(/[?!]+$/,'');
      if(move&&move!==h.Result&&!/^\$\d+$/.test(move))moves.push(move);
    }
  }
  return {id,speed:'rapid',rated:true,variant:'standard',clock:{initial:600,increment:0},
    createdAt:Date.parse((h.UTCDate||h.Date||'').replaceAll('.','-')+'T'+(h.UTCTime||'00:00:00')+'Z'),
    players:{white:player('White'),black:player('Black')},status:h.Termination==='Normal'?'normal':'outoftime',
    winner:h.Result==='1-0'?'white':h.Result==='0-1'?'black':undefined,moves:moves.join(' '),analysis};
}
async function* records(file,signal){
  let stream=file.stream();
  if(/\.gz$/i.test(file.name))stream=stream.pipeThrough(new DecompressionStream('gzip'));
  if(/\.zst$/i.test(file.name)){
    try{stream=stream.pipeThrough(new DecompressionStream('zstd'));}
    catch{throw Error('Этот браузер не читает zstd. Распакуй архив до .pgn.');}
  }
  const reader=stream.pipeThrough(new TextDecoderStream()).getReader();
  let tail='';
  try{
    for(;;){
      signal.throwIfAborted();
      const {value,done}=await reader.read();
      if(done)break;
      const parts=(tail+value).split(/\n(?=\[Event ")/);
      tail=parts.pop();
      if(tail.length>2000000)throw Error('Не найден заголовок партии Lichess.');
      for(const row of parts)yield row;
    }
    if(tail)yield tail;
  }finally{await reader.cancel();}
}
async function* fileRows(files,signal,progress){
  let n=0;
  for(const file of files)for await(const text of records(file,signal)){
    if(++n%1000===0){
      progress('Проверено записей PGN · '+n);
      await wait(0);
    }
    const row=archiveRow(text);
    if(row)yield {...row,studySource:'pgn'};
  }
}
async function* arenaRows(ids,signal,progress){
  for(const id of new Set(ids)){
    if(!valid(id))throw Error('Нужен ID арены из 8 символов.');
    progress('Загружаю арену '+id);
    const rows=await api('tournament/'+id+'/games?evals=true&moves=true&clocks=false',signal);
    if(!rows)throw Error('Арена '+id+' не найдена.');
    for(const row of rows)if(row?.analysis?.length)yield {...row,studySource:'arena/'+id};
  }
}
export async function collectFiles(d,files,excluded,signal,save,progress,ids=[]){
  for(const g of d.games)excluded.add(g.lichess.id);
  const picked=new Set(d.games.map(g=>g.players[g.targets[0]].name.toLowerCase()));
  const bins=new Map();
  let held=0;
  const source=ids.length?arenaRows(ids,signal,progress):fileRows(files,signal,progress);
  for await(const row of source){
    signal.throwIfAborted();
    if(excluded.has(row.id))continue;
    const pair=players(row);
    if(!pair.every(human))continue;
    const names=pair.map(p=>p.user.name.toLowerCase());
    const game=convert(row,d,names[0]);
    if(!game)continue;
    const first=row.id.charCodeAt(0)%2;
    for(const j of [first,1-first]){
      const name=names[j],k=game.lichess.group,key=k+'/'+name;
      if(picked.has(name))continue;
      if(!bins.has(key)){
        if(bins.size>=50000)throw Error('Слишком много неполных серий. Уменьши число партий на игрока.');
        bins.set(key,new Map());
      }
      const bin=bins.get(key);
      if(!bin.has(row.id)&&++held>80000)throw Error('Слишком много неполных серий. Уменьши число партий на игрока.');
      bin.set(row.id,game);
      if(bin.size<d.count)continue;
      for(const id of bin.keys())if(excluded.has(id)){bin.delete(id);held--;}
      if(bin.size<d.count)continue;
      for(const g of bin.values()){
        const side=g.players.findIndex(p=>p.name.toLowerCase()===name);
        d.games.push({...g,targets:[side]});excluded.add(g.lichess.id);
      }
      held-=bin.size;bins.delete(key);picked.add(name);d.checked.push(name);
      d.queue=d.queue.filter(p=>p.name!==name);
      d.groups[k]++;
      await save();
      progress('Принято партий · '+d.games.length);
      if(complete(d))return;
      break;
    }
  }
}
