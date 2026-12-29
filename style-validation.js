import {preference} from './style-choice.js?v=6';
import {AXES} from './style-v6.js?v=6';

const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)));};
function correlation(pairs){
  if(pairs.length<4)return null;
  const x=pairs.map(p=>p[0]),y=pairs.map(p=>p[1]),a=mean(x),b=mean(y),scale=sd(x)*sd(y);
  return scale>1e-10?Math.max(-1,Math.min(1,mean(x.map((v,i)=>(v-a)*(y[i]-b)))/scale)):null;
}
function score(games,old){
  const rows=games.flatMap(g=>g.rows);
  if(!rows.length)return null;
  if(!old)return preference(rows).score;
  const w=rows.reduce((s,r)=>s+r.w,0);
  return 5+5*rows.reduce((s,r)=>s+r.w*r.d,0)/(6+w);
}
function spread(a){
  const valid=a.filter(Number.isFinite);
  return valid.length>=4?sd(valid):null;
}
function day(d){
  if(typeof d==='number')return d;
  return Date.parse(String(d).replaceAll('.','-'));
}
export function cohort(games){
  const people=new Map();
  for(const g of games)for(const s of g.sides||[]){
    const name=g.players[s.j].name;
    if(!name||name==='?')continue;
    if(!people.has(name))people.set(name,[]);
    people.get(name).push({rows:s.rows,j:s.j,date:day(g.date)});
  }
  return [...people].filter(([,a])=>a.length>=10).map(([name,a])=>{
    const dated=a.every(g=>Number.isFinite(g.date));
    if(dated)a.sort((x,y)=>x.date-y.date);
    return {name,dated,games:a};
  });
}
// Resample whole player-games, preserving colour counts in permutations.
// Internal scores here are diagnostic, including below the public display gate.
export async function validate(games,old=false,active=()=>true,progress=()=>{},draws=300){
  const profiles=cohort(games),axes={};
  if(!profiles.length)return {players:0,axes};
  let seed=62107;
  const pick=n=>Math.floor(((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)*n);
  const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  for(const k of AXES){
    const groups=profiles.map(p=>p.games.map(g=>({j:g.j,rows:g.rows.filter(r=>r.k===k)})));
    const players=[],halves=[],colors=[];
    for(const [i,a] of groups.entries()){
      if(!active())return null;
      const split=Math.floor(a.length/2),calc=g=>score(g,old);
      const pair=[calc(a.slice(0,split)),calc(a.slice(-split))];
      const byColor=[0,1].map(j=>calc(a.filter(g=>g.j===j)));
      if(pair.every(Number.isFinite))halves.push(pair);
      if(byColor.every(Number.isFinite))colors.push(byColor);
      const value=calc(a),samples=[];
      let maxChange=0;
      if(value!==null){
        for(let n=0;n<draws;n++){
          const v=calc(a.map(()=>a[pick(a.length)]));
          if(v!==null)samples.push(v);
          if(n%50===49){await pause();if(!active())return null;}
        }
        samples.sort((x,y)=>x-y);
        for(let j=0;j<a.length;j++){
          const v=calc(a.filter((_,t)=>t!==j));
          if(v!==null)maxChange=Math.max(maxChange,Math.abs(value-v));
        }
      }
      const ci=samples.length>=.95*draws?[.025,.975].map(q=>samples[Math.floor(samples.length*q)]):null;
      players.push({name:profiles[i].name,dated:profiles[i].dated,games:a.length,
        observed:a.filter(g=>g.rows.length).length,score:value,ci,maxChange:value===null?null:maxChange,
        halves:pair,byColor,withoutOpening:calc(a.map(g=>({rows:g.rows.filter(r=>r.i>=20)})))});
    }
    const observed=spread(players.map(p=>p.score)),nullSD=[];
    if(observed!==null){
      const pool=[0,1].map(j=>groups.flat().filter(g=>g.j===j));
      for(let n=0;n<draws;n++){
        for(const list of pool)for(let i=list.length-1;i>0;i--){
          const j=pick(i+1);[list[i],list[j]]=[list[j],list[i]];
        }
        const idx=[0,0],v=spread(groups.map(a=>score(a.map(g=>pool[g.j][idx[g.j]++]),old)));
        if(v!==null)nullSD.push(v);
        if(n%25===24){await pause();if(!active())return null;}
      }
    }
    axes[k]={players,halfCorrelation:correlation(halves),pairs:halves.length,colorCorrelation:correlation(colors),
      observedSD:observed,randomSD:nullSD.length?mean(nullSD):null,
      permutationP:nullSD.length?(1+nullSD.filter(v=>v>=observed).length)/(1+nullSD.length):null};
    progress(k);
  }
  return {players:profiles.length,draws,axes};
}
