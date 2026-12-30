import {keys} from './style-position.js?v=7';
const avg=x=>x.reduce((s,v)=>s+v,0)/x.length;
const sd=x=>{const m=avg(x);return Math.sqrt(avg(x.map(v=>(v-m)**2)));};
const clip=x=>Math.max(-3,Math.min(3,x));
function stats(x){
  const deviation=sd(x);
  if(x.length<24||!(deviation>1e-8))return null;
  const m=avg(x);
  const center=avg(x.map(v=>clip((v-m)/deviation)));
  return [m,deviation,center,x.length];
}
// Only the fixed, external training cohort is used to make this table.
// Pool colours when there are too few games, never substitute another phase.
export function fitReference(games){
  const sides=games.filter((_,i)=>i%5!==0).flatMap(g=>g.sides);
  const table={};
  for(let phase=0;phase<3;phase++)for(let k=0;k<keys.length;k++)for(const layer of ['own','choice']){
    const values=j=>sides.filter(s=>j===2||s.j===j).map(s=>s.phases[phase][k][layer][0]).filter(Number.isFinite);
    const pooled=stats(values(2));
    for(let j=0;j<2;j++)table[[j,phase,k,layer]]=stats(values(j))||pooled;
  }
  const ref={id:'rapid-600-1299-position-1',trainingGames:games.filter((_,i)=>i%5!==0).length,table,offset:{}};
  // Give every observed player-game one vote after combining phases.
  for(const [k,key] of keys.entries()){
    for(const mode of ['own','choice','both']){
      const rows=sides.map(s=>evidence(s,k,ref)).filter(r=>r.mode===mode);
      if(rows.length>=24)ref.offset[[key,mode]]=avg(rows.map(r=>r.value));
    }
  }
  return ref;
}
export function evidence(s,k,ref){
  const layers={};
  for(const layer of ['own','choice']){
    let weight=0,total=0,n=0;
    for(const [phase,bin] of s.phases.entries()){
      const [x,count]=bin[k][layer],baseline=ref.table[[s.j,phase,k,layer]];
      if(!baseline||!Number.isFinite(x)||!count)continue;
      const [m,scale,center]=baseline,w=Math.min(1,count/(layer==='own'?5:2));
      weight+=w;n+=count;total+=w*(clip((x-m)/scale)-center);
    }
    if(weight)layers[layer]={value:total/weight,n};
  }
  const available=Object.values(layers);
  const mode=available.length===2?'both':Object.keys(layers)[0];
  return {...layers,mode,value:available.length?avg(available.map(l=>l.value))-(ref.offset[[keys[k],mode]]||0):null};
}
const scale=(sum,n)=>10/(1+Math.exp(-sum/(n+10)));
function summarize(values){
  const observed=values.filter(Number.isFinite);
  return observed.length?scale(avg(observed)*observed.length,observed.length):null;
}
function profile(a,k,ref){
  const data=a.map(s=>evidence(s,k,ref));
  const usable=data.filter(r=>r.value!==null),n=usable.length;
  const score=summarize(data.map(x=>x.value));
  const split=Math.floor(a.length/2);
  const half=part=>part.filter(r=>r.value!==null).length>=3?summarize(part.map(r=>r.value)):null;
  const layers={};
  for(const key of ['own','choice']){
    const list=data.map(r=>r[key]).filter(Boolean);
    layers[key]={games:list.length,n:list.reduce((s,t)=>s+t.n,0),score:list.length>=5?summarize(list.map(t=>t.value)):null};
  }
  return {score:n>=5?score:null,n,layers,halves:split?[half(data.slice(0,split)),half(data.slice(-split))]:[null,null]};
}
function correlation(x){
  if(x.length<4)return null;
  const a=x.map(p=>p[0]),b=x.map(p=>p[1]),m=avg(a),n=avg(b),den=sd(a)*sd(b);
  return den>1e-9?avg(a.map((v,i)=>(v-m)*(b[i]-n)))/den:null;
}
export function analyze(games,ref){
  const groups=new Map(),all=[];
  for(const g of games)for(const s of g.sides){
    const name=g.players[s.j].name;
    const date=typeof g.date==='number'?g.date:Date.parse(String(g.date).replaceAll('.','-'));
    const item={...s,date};
    all.push(item);
    if(!name||name==='?')continue;
    if(!groups.has(name))groups.set(name,[]);
    groups.get(name).push(item);
  }
  function report(a){
    const dated=a.every(s=>Number.isFinite(s.date));
    if(dated)a.sort((s,t)=>s.date-t.date);
    const complete=a.filter(s=>s.opening.moves===10);
    const opening=Object.fromEntries(['flank','pawns','castle','fianchetto'].map(k=>[k,complete.length?avg(complete.map(s=>+s.opening[k])):null]));
    const axes=Object.fromEntries(keys.map((name,k)=>[name,profile(a,k,ref)]));
    return {games:a.length,dated,complete:complete.length,opening,axes};
  }
  const players=Object.fromEntries([...groups].filter(([,a])=>a.length>=5).map(([name,a])=>[name,report(a)]));
  const repeat={};
  for(const key of keys){
    const pairs=Object.values(players).filter(p=>p.games>=10).map(p=>p.axes[key].halves).filter(x=>x.every(Number.isFinite));
    const loo=pairs.map((_,i)=>correlation(pairs.filter((_,j)=>i!==j))).filter(Number.isFinite);
    repeat[key]={pairs:pairs.length,r:correlation(pairs),leaveOneOut:loo.length===pairs.length&&loo.length?[Math.min(...loo),Math.max(...loo)]:null};
  }
  return {reference:ref.id,overall:report(all),players,repeat};
}

// Permute whole player-games within colours. Only compare profiles with
// sufficient data, using the same sample size for observed and null SD.
export async function permutation(games,ref,active=()=>true,draws=500){
  const groups=new Map();
  for(const g of games)for(const s of g.sides){
    const name=g.players[s.j].name;
    if(!name||name==='?')continue;
    if(!groups.has(name))groups.set(name,[]);
    groups.get(name).push(s);
  }
  let seed=717;
  const rand=n=>Math.floor((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296*n);
  const out={};
  for(const [k,key] of keys.entries()){
    const lists=[...groups.values()].filter(g=>g.length>=10)
      .map(g=>g.map(s=>[s.j,evidence(s,k,ref).value]))
      .filter(g=>g.filter(x=>x[1]!==null).length>=5);
    if(lists.length<4)continue;
    const pool=[0,1].map(j=>lists.flat().filter(x=>x[0]===j).map(x=>x[1]));
    const observed=sd(lists.map(g=>summarize(g.map(x=>x[1])))),random=[];
    for(let b=0;b<draws;b++){
      for(const row of pool)for(let i=row.length-1;i>0;i--){
        const j=rand(i+1);[row[i],row[j]]=[row[j],row[i]];
      }
      const idx=[0,0],sample=lists.map(g=>summarize(g.map(([j])=>pool[j][idx[j]++])));
      if(sample.every(Number.isFinite))random.push(sd(sample));
      if(b%100===0){await new Promise(r=>setTimeout(r,0));if(!active())return null;}
    }
    if(random.length)out[key]={players:lists.length,observed,draws:random.length,random:avg(random),
      p:(1+random.filter(x=>x>=observed).length)/(1+random.length)};
  }
  return out;
}

// Pilot frozen on 12 rapid profiles of 40 games each. The 500 permutations
// and temporal diagnostics above always use the original coordinate system.
// Never estimate a gain from the players currently on screen.
const pilot={
  risk:{observed:.217,random:.118,r:.695},
  dynamic:{observed:.137,random:.110,r:.421},
  space:{observed:.131,random:.098,r:.367}
};
export const calibration={id:'rapid40-pilot-1',pilot,targetSD:1.25,full:40,start:10};
export function pilotScore(key,base,n,choices){
  const fit=pilot[key];
  const unchanged={score:Number.isFinite(base)?base:null,gain:1};
  if(!fit||!Number.isFinite(base)||base<=0||base>=10||!(choices>calibration.start)||!(n>=choices))return unchanged;
  const signal=Math.max(0,1-(fit.random/fit.observed)**2);
  const maturity=Math.min(1,(choices-calibration.start)/(calibration.full-calibration.start));
  const gain=1+(calibration.targetSD/fit.observed-1)*signal*maturity*choices/n;
  // Apply on the log odds after the existing ten-game prior.
  return {score:10/(1+Math.exp(-gain*Math.log(base/(10-base)))),gain};
}
export function calibrateProfiles(summary){
  for(const p of Object.values(summary.players)){
    for(const key of keys){
      const a=p.axes[key];
      if(!Object.hasOwn(a,'baseScore'))a.baseScore=a.score;
      Object.assign(a,pilotScore(key,a.baseScore,a.n,a.layers.choice.games));
    }
  }
  summary.calibration={...calibration,scope:'players.score',diagnostics:'baseScore'};
  return summary;
}
