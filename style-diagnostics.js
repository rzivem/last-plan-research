// Fixed tests, no fitting on the players being evaluated. A "pair" is a player,
// never a move. One-sided permutations test positive chronological stability.
import {featureKeys} from './style-features.js?v=8.3';
import {habits,scopes,channels} from './style-v8.js?v=8.1';
const finite=Number.isFinite;
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const valid=p=>p?.length===2&&p.every(finite);
function rng(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}
function correlation(x,y){
  if(x.length<4||x.length!==y.length)return null;
  const u=mean(x),v=mean(y);
  let a=0,b=0,c=0;
  for(let i=0;i<x.length;i++){
    const dx=x[i]-u,dy=y[i]-v;
    a+=dx*dy;b+=dx*dx;c+=dy*dy;
  }
  return b>1e-14&&c>1e-14?Math.max(-1,Math.min(1,a/Math.sqrt(b*c))):null;
}
function blocks(tags){
  const pool=new Map();
  tags.forEach((g,i)=>{if(!pool.has(g))pool.set(g,[]);pool.get(g).push(i);});
  return [...pool.values()];
}
function center(v,sets){
  const out=v.slice();
  for(const rows of sets){
    const m=mean(rows.map(i=>v[i]));
    for(const i of rows)out[i]-=m;
  }
  return out;
}
function separate(rows){
  const sets=blocks(rows.map(t=>t.tag));
  const x=center(rows.map(t=>t.pair[0]),sets),y=center(rows.map(t=>t.pair[1]),sets);
  return {x,y,sets,r:correlation(x,y)};
}
export function stability(data,draws=999){
  const available=data.filter(t=>valid(t.pair));
  const rows=blocks(available.map(t=>t.tag)).filter(b=>b.length>=3).flatMap(b=>b.map(i=>available[i]));
  const {x,y,sets,r}=separate(rows);
  const out={players:rows.length,r,p:null,q:null,leaveOneOut:null};
  if(rows.length<8||!finite(r))return out;
  // Recenter each group every time an individual is removed.
  const omit=rows.map((_,i)=>separate(rows.filter((_,j)=>i!==j)).r);
  if(omit.every(finite))out.leaveOneOut=[Math.min(...omit),Math.max(...omit)];
  const rand=rng(82026),v=y.slice();let hits=0;
  for(let b=0;b<draws;b++){
    for(const set of sets)for(let k=set.length-1;k>0;k--){
      const i=set[k],j=set[Math.floor(rand()*(k+1))];
      [v[i],v[j]]=[v[j],v[i]];
    }
    if(correlation(x,v)>=r-1e-12)hits++;
  }
  out.p=(hits+1)/(draws+1);
  return out;
}
export function adjust(all){
  const tests=all.filter(t=>finite(t.p)).sort((a,b)=>a.p-b.p);
  let limit=1;
  for(let i=tests.length-1;i>=0;i--){
    limit=Math.min(limit,tests[i].p*tests.length/(i+1));tests[i].q=limit;
  }
}
// High correlation within the same games alone can reflect a common position.
// Check A-early vs B-late and the reverse on exactly the same people.
export function overlaps(data,keys){
  const result=[];
  for(const [i,a] of keys.entries())for(const b of keys.slice(0,i)){
    const eligible=data.filter(t=>valid(t[a])&&valid(t[b]));
    const sets=blocks(eligible.map(t=>t.tag)).filter(g=>g.length>=3);
    const rows=sets.flatMap(g=>g.map(j=>eligible[j]));
    if(rows.length<8)continue;
    const groups=blocks(rows.map(t=>t.tag));
    const col=(k,h)=>center(rows.map(t=>t[k][h]),groups);
    const u=col(a,0),v=col(a,1),x=col(b,0),y=col(b,1);
    const full=correlation(u.map((z,j)=>z+v[j]),x.map((z,j)=>z+y[j]));
    const ab=correlation(u,y),ba=correlation(x,v);
    if(![full,ab,ba].every(finite))continue;
    const sign=Math.sign(full);
    const candidate=Math.abs(full)>=.60&&ab*sign>=.30&&ba*sign>=.30;
    result.push({a,b,players:rows.length,full,ab,ba,candidate});
  }
  return result.sort((a,b)=>Math.abs(b.full)-Math.abs(a.full));
}
export const fields={
  own:['force','storm','mobility','invasion','breaks','tension','ground','foothold','advance','weak'],
  choice:['force','mobility','ground','weak','exposure','trade']
};
// Quantify identification in fixed panels, always using the same eligible people.
// Scale from the first half only. Ties use midrank and fractional top-1 credit.
export function identify(data,keys){
  const rows=data.filter(t=>[...keys,...habits].every(k=>valid(t[k])));
  const sets=blocks(rows.map(t=>t.tag)).filter(b=>b.length>=4);
  const ids=sets.flat();
  if(ids.length<8)return null;
  const stats={};
  for(const k of [...keys,...habits]){
    const v=ids.map(i=>rows[i][k][0]),m=mean(v);
    stats[k]=mean(v.map(z=>(z-m)**2));
  }
  function distance(list){
    const good=list.filter(k=>stats[k]>1e-12);
    if(!good.length)return null;
    return (i,j)=>mean(good.map(k=>(rows[i][k][0]-rows[j][k][1])**2/stats[k]));
  }
  const base=distance(habits),model=distance(keys);
  if(!base||!model)return null;
  function score(fn){
    if(!fn)return null;
    let rank=0,wins=0;
    for(const group of sets)for(const i of group){
      const truth=fn(i,i),d=group.map(j=>fn(i,j));
      const better=d.filter(z=>z<truth-1e-10).length,tied=d.filter(z=>Math.abs(z-truth)<=1e-10).length;
      rank+=better+(tied+1)/2;
      if(!better)wins+=1/tied;
    }
    return {meanRank:rank/ids.length,top1:wins};
  }
  // One vote per connected component, formed without looking at late games.
  const clusters=[],early={},eligible=new Set(ids);
  for(const k of keys){
    if(stats[k]<=1e-12)continue;
    early[k]=center(rows.map(t=>t[k][0]),sets).filter((_,i)=>eligible.has(i));
    const linked=clusters.filter(g=>g.some(a=>Math.abs(correlation(early[a],early[k]))>=.65));
    for(const g of linked)clusters.splice(clusters.indexOf(g),1);
    clusters.push([...linked.flat(),k]);
  }
  const measures=clusters.map(distance);
  const balanced=score((i,j)=>mean(measures.map(f=>f(i,j))));
  const style=score(model);
  const contribution=Object.fromEntries(keys.map(k=>{
    const alt=score(distance(keys.filter(z=>z!==k)));
    return [k,alt?alt.meanRank-style.meanRank:null];
  }));
  return {players:ids.length,keys,groupSizes:sets.map(g=>g.length),
    chance:sets.reduce((s,g)=>s+g.length*(g.length+1)/2,0)/ids.length,
    baseline:score(base),style,clusters,balanced,combined:score((i,j)=>(base(i,j)+model(i,j))/2),contribution};
}
function groupLabels(games){
  const tags=new Map();
  for(const g of games)for(const {j} of g.sides){
    const p=g.players[j],name=p.name.trim().toLowerCase();
    const tag=g.lichess&&!finite(p.rating)?null:g.lichess?'lichess/'+(Math.floor(p.rating/100)*100):'other';
    if(!tags.has(name))tags.set(name,tag);
    else if(tags.get(name)!==tag)tags.set(name,null);
  }
  return tags;
}
export function diagnostics(report){
  const tags=groupLabels(report.games);
  const profiles=Object.entries(report.summary.players).map(([name,p])=>({tag:tags.get(name.toLowerCase()),p}))
    .filter(t=>t.tag&&t.p.dated&&t.p.games>=10);
  const result={players:profiles.length,draws:999,adjustment:'BH per phase and channel',
    grouping:'Lichess native hundred (one per player), other games pooled',tests:{}};
  const get=(p,k)=>p[k].halves;
  for(const scope of Object.keys(scopes)){
    result.tests[scope]={};
    for(const ch of channels){
      const rows=profiles.map(({tag,p})=>{
        const row={tag};
        for(const k of featureKeys)row[k]=get(p[scope][ch],k);
        for(const k of habits)row[k]=get(p.habits,k);
        return row;
      });
      const tests=Object.fromEntries(featureKeys.map(k=>[k,stability(rows.map(t=>({tag:t.tag,pair:t[k]})))]));
      adjust(Object.values(tests));
      const pairs=overlaps(rows,featureKeys);
      result.tests[scope][ch]={tests,checkedPairs:pairs.length,
        overlaps:pairs.filter((t,i)=>t.candidate||i<5),
        recognition:identify(rows,fields[ch])};
    }
  }
  return result;
}
export function report82(report){
  return {...report,detector:'STYLE_V8.2',schema:'last-plan.position.v8.2',diagnostics:diagnostics(report)};
}
