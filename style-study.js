import {Chess} from './vendor/chess.js';
import {prepare,aggregateStyle} from './style-v6.js?v=6';
import {aggregateStyle as v5Aggregate,prepare as prepare5} from './style-v5.js?v=5';
import {aggregateStyle as legacyAggregate} from './style-v4.js?v=study1';
import {documents} from './research-zip.js';

export const schema='last-plan.style.v1';
export const legacyLevels=[{d:10,t:120},{d:14,t:1000},{d:16,t:3500},{d:18,t:8000}];
export const levels=[{d:10,t:120},{d:14,t:600},{d:16,t:1500}];
export const detector='STYLE_V6';
const norm=s=>s.trim().toLowerCase();
const tick=()=>new Promise(r=>setTimeout(r,0));
const initial=new Chess().fen();
const win=cp=>100/(1+Math.exp(-.00368208*Math.max(-1000,Math.min(1000,cp))));
function hash(s){
  let h=2166136261;
  for(const ch of s)h=Math.imul(h^ch.charCodeAt(0),16777619);
  return h>>>0;
}
export function parsePgn(text){
  const c=new Chess(); c.loadPgn(text);
  const h=c.getHeaders(),hist=c.history({verbose:true});
  if(!hist.length||hist[0].before!==initial||h.Variant&&!/^(standard|chess|normal)$/i.test(h.Variant))
    throw Error('Нужны стандартные шахматы с начальной позиции.');
  return {players:['White','Black'].map(k=>({name:h[k]||'?',rating:Number(h[k+'Elo'])||null})),
    moves:hist.map(m=>m.lan),date:h.Date,event:h.Event,round:h.Round,url:h.GameURL||h.Link||(/^https?:\/\/lichess\.org\//i.test(h.Site||'')?h.Site:undefined),
    clock:h.TimeControl,resultRaw:h.Result,termination:h.Termination,
    targets:h.StudySide==='White'?[0]:h.StudySide==='Black'?[1]:[0,1]};
}
function usable(lines,legal,depths){
  return Array.isArray(lines)&&lines.length===Math.min(5,legal.size)&&
    lines.every((x,j)=>Array.isArray(x)&&legal.has(x[0])&&Number.isFinite(x[1])&&Math.abs(x[1])<=100000&&
    (!j||x[1]<=lines[j-1][1]))&&new Set(lines.map(x=>x[0])).size===lines.length&&
    (depths==null||Array.isArray(depths)&&depths.length===lines.length&&depths.every(d=>Number.isInteger(d)&&d>0&&d===depths[0]));
}
export function normalize(g,filter=[]){
  if(g.players?.length!==2||!g.players.every(x=>typeof x.name==='string')||!Array.isArray(g.moves)||!g.moves.length||g.moves.length>2000)
    throw Error('Неполная партия.');
  const targets=filter.length?[0,1].filter(j=>filter.includes(norm(g.players[j].name))):
    [0,1].filter(j=>(g.targets??[0,1]).includes(j));
  if(!targets.length)return null;
  const c=new Chess(), a=g.analysis, roots=[];
  for(const [i,u] of g.moves.entries()){
    if(typeof u!=='string'||!/^[a-h][1-8][a-h][1-8][nbrq]?$/.test(u))throw Error('Неверный UCI');
    const old=g.roots?.[i],mpv=old?.mpv??a?.mpv?.[i],depths=old?.depths??a?.mpvDepths?.[i];
    if(mpv?.length){
      const legal=new Set(c.moves({verbose:true}).map(m=>m.lan));
      if(usable(mpv,legal,depths)&&(!a||((a.best?.[i]??mpv[0][0])===mpv[0][0]&&
        (a.whiteCp?.[i]==null||a.whiteCp[i]===(i%2?-1:1)*mpv[0][1])))){
        const d=depths?.[0]??old?.depth??a?.depth?.[i];
        roots[i]={mpv,depths,depth:Number.isInteger(d)&&d>0?d:0,source:'file',
          before:typeof old?.before==="string"?old.before:undefined,
          stage:legacyLevels.some(l=>l.d===old?.stage)?old.stage:0,trail:Array.isArray(old?.trail)?old.trail.filter(t=>usable(t?.mpv,legal,t.depths)):[]};
      }
    }
    const m=c.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
    if(m.lan!==u)throw Error('Ход не совпадает с записью.');
  }
  const {players,moves,date,clock,resultRaw,termination,event,round,url}=g;
  return {players,moves,date,clock,resultRaw,termination,event,round,url,targets,roots,...(g.lichess?{lichess:g.lichess}:{})};
}
export async function readStudies(files,names='',progress=()=>{}){
  const filter=names.split(/[;\n]/).map(norm).filter(Boolean);
  const seen=new Map(),budget={count:0,bytes:0};
  let duplicates=0,skipped=0,n=0;
  for(const f of files)for await(const [name,text] of documents(f,budget)){
    let j=0;
    try{
      const data=text.replace(/^\uFEFF/,'').trim();
      const pgn=/\.pgn$/i.test(name)||data.startsWith('[');
      const list=pgn?data.split(/\n(?=\[Event\s+")/):JSON.parse(data).games;
      if(!Array.isArray(list))throw Error('Ожидается PGN или отчёт Research.');
      for(const row of list){
        j++; n++;
        const g=normalize(pgn?parsePgn(row.trim()):row,filter);
        if(n%4===0){progress(n);await tick();}
        if(!g){skipped++;continue;}
        const key=JSON.stringify([g.players.map(p=>norm(p.name)),g.date,g.moves]);
        const old=seen.get(key);
        if(!old)seen.set(key,g);
        else{
          duplicates++;old.targets=[...new Set([...old.targets,...g.targets])].sort();
          g.roots.forEach((r,i)=>{if(r&&(!old.roots[i]||r.depth>old.roots[i].depth))old.roots[i]=r;});
        }
      }
    }catch(e){throw Error(name+' · партия '+j+' · '+e.message);}
  }
  if(!seen.size)throw Error('Нет подходящих партий. Проверь имена.');
  return {games:[...seen.values()],duplicates,skipped};
}

// Skipped roots provide no decision evidence. Never splice in a next-position score.
export function plan(g){
  const c=new Chess(),fens=[],indices=[],skip={};
  for(const [i,u] of g.moves.entries()){
    if(g.targets.includes(i%2)){
      if(c.inCheck())skip[i]='check';
      else if(c._moves().length<2)skip[i]='forced';
      // evaluate() reconstructs a fresh board from FEN. Only these draw
      // conditions survive FEN when there are two or more legal moves.
      else if(c.isDrawByFiftyMoves()||c.isInsufficientMaterial())skip[i]='draw';
      else {indices.push(i);fens[i]=c.fen();}
    }
    c.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
  }
  return {indices,fens,skip};
}
function classify(g,i){
  const root=g.roots[i],u=g.moves[i];
  if(!root)return 'missing';
  const lines=root.mpv,best=win(lines[0][1]),played=lines.find(x=>x[0]===u);
  if(best<=10||best>=90)return 'decided';
  if(!played)return 'outside';
  if(best-win(played[1])>5)return 'loss';
  if(best-win(lines[1][1])>5)return 'single';
  return 'eligible';
}
// Compare the style decision, not the membership or order of the top five.
export function decision(sides,i){
  return sides.flatMap(s=>s.rows.filter(r=>r.i===i).map(r=>
    [r.k,r.sign,Math.sign(r.plus),Math.sign(r.minus),r.hit])).sort().join(';');
}
export function refinement(g,indices,sides,d){
  const jobs=[];
  for(const i of indices){
    const r=g.roots[i];
    if(!r||r.depth>=d||r.stage>=d)continue;
    const state=classify(g,i),best=win(r.mpv[0][1]);
    const edge=r.mpv.some(([u,cp])=>u===g.moves[i]&&Math.abs(best-win(cp)-5)<=1);
    const border=r.mpv.some(([,cp])=>Math.abs(best-win(cp)-5)<=1);
    const before=decision(sides,i);
    const sac=sides.some(s=>s.events[i]?.some(e=>e.proof?.net<=-2));
    const tie=hash(g.moves.slice(0,i+1).join(' '));
    let reason,priority;
    if(d===14){
      if(sac){reason='sacrifice';priority=0;}
      else if(tie%20===0){reason='control';priority=1;}
      else if(edge||before&&border){reason='threshold';priority=2;}
      else if(before){reason='contrast';priority=3;}
      else if(state==='outside'||border){reason='uncertain';priority=4;}
    }else if(d===16&&r.stage===14&&state!=='decided'){
      if(sac){reason='sacrifice';priority=0;}
      else if(r.before!==undefined&&r.before!==before){reason='decision';priority=1;}
      else if(before&&edge){reason='threshold';priority=2;}
    }
    if(reason)jobs.push({i,reason,priority,tie,before});
  }
  const used=indices.filter(i=>g.roots[i]?.stage>=d).length;
  const cap=Math.max(0,Math.ceil(indices.length*(d===14 ? .25 : .05))-used);
  return jobs.sort((a,b)=>a.priority-b.priority||a.tie-b.tie).slice(0,cap);
}
export async function detect(g,active=()=>true,old=false,skip=plan(g).skip){
  const mpv=Array.from({length:g.moves.length},(_,i)=>skip[i]!=='draw'&&g.targets.includes(i%2)?g.roots[i]?.mpv||[]:[]);
  const sides=[];
  for(const j of g.targets){
    const game={moves:g.moves,date:g.date,color:j?'black':'white',source:'study',termination:g.termination,
      resultRaw:g.resultRaw,result:g.resultRaw==='1/2-1/2'?'d':g.resultRaw===(j?'0-1':'1-0')?'w':'l',
      analysis:{v:4,mpv}};
    if(!await (old?prepare5:prepare)([game],active))return null;
    if(!game.sc)throw Error('Не удалось воспроизвести партию');
    sides.push({j,...game.sc.me});
  }
  return sides;
}
export async function processGame(g,pool,active,checkpoint,offline=false){
  const {indices,fens,skip}=plan(g);
  const stats={needed:indices.length,existing:indices.filter(i=>g.roots[i]).length};
  let work=0;
  if(!offline)for(const limits of levels){
    if(!active())return false;
    const d=limits.d;
    if(d===16&&!indices.some(i=>g.roots[i]?.stage===14))continue;
    // Freeze the batch across a pause so a resume cannot spend the cap twice.
    if(!g.batch||g.batch.d!==d){
      if(g.batch?.d>d)continue;
      if(d===10)g.batch={d,items:indices.filter(i=>!g.roots[i]).map(i=>({i,reason:'missing'}))};
      else{
        if(!indices.some(i=>g.roots[i]?.depth<d&&g.roots[i]?.stage<d))continue;
        const preliminary=await detect(g,active,false,skip);
        if(!preliminary)return false;
        g.batch={d,items:refinement(g,indices,preliminary,d)};
      }
    }
    const items=new Map(g.batch.items.map(x=>[x.i,x]));
    // Previously saved batches may still include a now excluded draw.
    const jobs=[...items.keys()].filter(i=>fens[i]&&(!g.roots[i]||g.roots[i].stage<d));
    if(!jobs.length)continue;
    await pool.pass(fens,jobs,limits,async(i,r)=>{
      const old=g.roots[i],{reason:why,before}=items.get(i);
      if(r.terminal){
        skip[i]='draw';
        fens[i]=undefined;
        return;
      }
      if(!r.mpv?.length)throw Error('Stockfish не вернул варианты на полуходе '+(i+1)+'. Нажми «Продолжить».');
      const trail=old?.trail||[];
      const fresh={mpv:r.mpv,depth:r.depth,depths:r.mpvDepths,source:'engine',ms:r.ms,why};
      const use=!old||r.depth>=old.depth;
      if(old){const {trail:_,...prior}=old;trail.push(use?prior:fresh);}
      g.roots[i]={...(use?fresh:old),stage:d,trail,before};
      work++;
      await checkpoint({i,d,work,total:jobs.length,stats});
    });
  }
  if(!active())return false;
  const sides=await detect(g,active,false,skip);
  if(!sides)return false;
  delete g.batch;
  g.sides=sides;
  const observed=new Set(sides.flatMap(s=>s.rows.map(r=>r.i)));
  for(const i of indices){
    if(skip[i])continue;
    const state=classify(g,i);
    if(!observed.has(i))skip[i]=state==='eligible'?'no-contrast-or-suppressed':state;
  }
  g.skip=skip;
  return true;
}
export function summarize(games,version=detector){
  const estimator=version==='STYLE_V4'?legacyAggregate:version==='STYLE_V5'?v5Aggregate:aggregateStyle;
  const all=[],players=new Map(),keys=new Map(),bands=new Map(),byClock=new Map();
  for(const g of games)for(const s of g.sides||[]){
    const p=g.players[s.j],name=p.name;
    const add=(map,key)=>{
      if(!map.has(key))map.set(key,[]);
      map.get(key).push({rows:s.rows,j:s.j,player:name});
    };
    all.push({rows:s.rows,j:s.j,player:name});add(players,name);
    add(byClock,name+' · '+(g.clock||'?'));
    if(p.rating>0)add(bands,g.clock+' · '+Math.floor(p.rating/100)*100);
    for(const row of s.rows)for(const id of new Set(row.choices.map(x=>x[2]).filter(Boolean))){
      const key=row.k+'/'+id;
      if(!keys.has(key))keys.set(key,{opportunities:0,hits:0,chosenResidual:0});
      const t=keys.get(key);t.opportunities++;if(row.id===id){t.hits++;t.chosenResidual+=row.w*row.d;}
    }
  }
  function aggregate(list){
    // Repeated openings are downweighted only within the same player.
    const traits=estimator(list.filter(x=>x.rows.length).map(me=>({me})));
    return {games:list.length,white:list.filter(x=>!x.j).length,traits};
  }
  const groups=m=>Object.fromEntries([...m].map(([k,v])=>[k,aggregate(v)]));
  return {overall:aggregate(all),players:groups(players),byClock:groups(byClock),bands:groups(bands),keys:Object.fromEntries(keys)};
}
