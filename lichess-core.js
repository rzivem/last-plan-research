import {Chess} from './vendor/chess.js';
import {detectNeutral} from './neutral.js?v=5';
import {Decompress} from './vendor/fzstd.js';

const bounds=[800,1000,1200,1400,1600,1800,2000,2250,2500];
const band=r=>bounds.filter(n=>r>=n).length;
const words=s=>s?.trim().split(/\s+/).filter(Boolean)||[];
const uci=/^[a-h][1-8][a-h][1-8][qrbn]?$/;
export function parse(line){
  const [id,fen,raw,r,rd,p,n,t,url,opening,date]=line.replace(/^\uFEFF/,'').trim().split(',');
  if(!id||id==='PuzzleId')return;
  const moves=words(raw);
  if(!/^[a-zA-Z0-9]{5,12}$/.test(id)||!fen||fen.split(' ').length!==6||
     ![r,rd,n].every(x=>/^\d+$/.test(x))||!/^[-]?\d+$/.test(p)||!t||
     moves.length<2||moves.length>100||moves.length%2||!moves.every(m=>uci.test(m)))return null;
  return {id,fen,moves,rating:+r,deviation:+rd,popularity:+p,plays:+n,themes:words(t),
    game:url,openings:words(opening),dailyDate:date||null};
}

// Read at most one compressed chunk plus the frame's decoding window.
export async function scanFile(file,emit,progress){
  if(/\.json$/i.test(file.name)){
    if(file.size>120*1024*1024)throw Error('Для JSON лимит 120 МБ.');
    const data=JSON.parse(await file.text());
    if(data?.schema!=='last-plan.lichess.v1'||!Array.isArray(data.results))throw Error('Нужен JSON исследования задач Lichess.');
    for(const p of data.results){
      if(!p||p.error||!Array.isArray(p.moves)||!Array.isArray(p.themes))continue;
      emit([p.id,p.fen,p.moves.join(' '),p.rating,p.deviation,p.popularity,p.plays,p.themes.join(' '),p.game,p.openings?.join(' '),p.dailyDate].join(','));
    }
    progress(1);return;
  }
  const decoder=new TextDecoder();let tail='';
  function decode(chunk){
    const lines=(tail+decoder.decode(chunk,{stream:true})).split('\n');
    tail=lines.pop();
    if(tail.length>8192)throw Error('Неверный формат CSV');
    for(const line of lines)emit(line);
  }
  const z=/\.zst$/i.test(file.name)?new Decompress(decode):null;
  for(let i=0;i<file.size;i+=262144){
    const data=new Uint8Array(await file.slice(i,i+262144).arrayBuffer());
    if(z)z.push(data,i+data.length>=file.size);else decode(data);
    progress((i+data.length)/file.size);
  }
  tail+=decoder.decode();if(tail.trim())emit(tail);
}

export async function select(files,opt,progress){
  const bins=Array.from({length:10},()=>[]),counts=bins.map(()=>0),seen=new Set(),positions=new Set();
  const stats={read:0,invalid:0,duplicates:0,eligible:0};
  let seed=opt.seed>>>0;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  function accept(line){
    if(!line.trim()||line.startsWith('PuzzleId,'))return;
    stats.read++;
    const p=parse(line);
    if(!p){stats.invalid++;return;}
    if(p.rating<opt.min||p.rating>opt.max||p.popularity<opt.pop||p.plays<opt.plays||
       p.moves.length/2<opt.length||opt.theme&&!p.themes.includes(opt.theme))return;
    const k=band(p.rating),arr=bins[k],key=p.fen.split(' ').slice(0,4).join(' ')+(opt.mode==='normal'?' '+p.moves[0]:'');
    if(seen.has(p.id)||positions.has(key)){stats.duplicates++;return;}
    stats.eligible++;
    const j=arr.length<opt.count?arr.length:Math.floor(rand()*(counts[k]+1));
    counts[k]++;
    if(j>=opt.count)return;
    if(arr[j]){seen.delete(arr[j].p.id);positions.delete(arr[j].key);}
    seen.add(p.id);positions.add(key);arr[j]={key,p};
  }
  for(const [i,source] of files.entries()){
    let file=source;
    if(typeof source==='string'){
      const r=await fetch(source);
      if(!r.ok)throw Error('Не удалось загрузить встроенную выборку. Проверь подключение.');
      file=new File([await r.blob()],source);
    }
    await scanFile(file,accept,f=>progress({file:i+1,total:files.length,part:f,read:stats.read}));
  }
  const tasks=[],active=bins.filter(b=>b.length);
  for(const list of [...active,...[active]])for(let i=list.length-1;i>0;i--){
    const j=Math.floor(rand()*(i+1));[list[i],list[j]]=[list[j],list[i]];
  }
  while(active.length&&tasks.length<opt.count){
    const b=active.shift();tasks.push(b.pop().p);if(b.length)active.push(b);
  }
  return {tasks,stats};
}

function move(c,u){
  const m=c.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
  if(m.lan!==u)throw Error('Некорректный ход '+u);
  return m;
}
export function trace(fen,moves,lines){
  const c=new Chess(fen),log=[],history=[];
  const ply=(c.moveNumber()-1)*2+(c.turn()==='b'?1:0);
  for(const [i,u] of moves.entries()){
    const m=move(c,u);
    const events=detectNeutral(m.before,u,{ply:ply+i,history:moves.slice(0,i),previous:history.at(-1),
      twoBack:history.at(-2),next:moves[i+1],follow:moves[i+2],lines:i===0?lines:undefined});
    log.push({u,san:m.san,color:m.color,events:events.map(x=>x.id)});
    history.push(m);
  }
  return {log,endFen:c.fen(),mate:c.isCheckmate()};
}
export function start(p){
  const c=new Chess(p.fen);move(c,p.moves[0]);return c.fen();
}
const chance=cp=>100/(1+Math.exp(-.00368208*Math.max(-1000,Math.min(1000,cp))));
export function analyze(p,engine){
  const after=start(p),reverse=!!engine;
  const root=engine?.root,main=trace(p.fen,p.moves,root?.mpv);
  const out={...p,taskFen:reverse?p.fen:after,turn:(reverse?p.fen:after).split(' ')[1],
    setup:p.moves[0],solution:p.moves.slice(1),line:main.log,mate:main.mate};
  if(!reverse)return out;
  const {reply,target}=engine;
  const same=root.mpv.find(([u])=>u===p.moves[0])?.[1];
  const played=same??-reply.cp;
  const loss=chance(root.cp)-chance(played);
  const defenses=[];
  for(const [i,[u,cp]] of root.mpv.entries()){
    if(u===p.moves[0]||chance(root.cp)-chance(cp)>=2||cp<=-90000||
       (root.cp>90000&&cp<90000)||chance(cp)-chance(played)<4)continue;
    const pv=root.lines[i];
    if(!pv?.length||pv[0]!==u)continue;
    defenses.push({u,cp,line:trace(p.fen,pv.slice(0,7),root.mpv).log});
  }
  const weak=[root,reply].some(r=>!r.depth||r.depth<target||r.best!==r.engineBest);
  const status=weak?'inconclusive':root.best===p.moves[0]||loss<4||root.cp<=-90000||
    !defenses.length?'rejected':reply.best!==p.moves[1]&&!main.log[1].san.endsWith('#')?'review':'candidate';
  out.reverse={status,loss,played,source:same==null?'after':'sameSearch',defenses,root,reply};
  // Original solution is a punishment, never an answer for the defending side.
  out.punishment=out.solution;delete out.solution;
  return out;
}
