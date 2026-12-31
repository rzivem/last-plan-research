import {groupGames,eventRate,panel86,finite,mean} from './style-axes.js?v=8.6';
import {habits} from './style-v8.js?v=8.1';
import {habitLabels,openingLabels} from './style-behavior.js?v=8.7';
import {stability,adjust} from './style-diagnostics.js?v=8.3';

const keys=Object.keys(habitLabels),opening=Object.keys(openingLabels);
export const panels={strategy:panel86,behavior:['again','captures','wing','queen'],baseline:habits,development:opening};
function distribution(rows,j,field){
  const values=rows.filter(t=>t.j===j&&t.data[field]).map(t=>t.data[field]);
  const counts=new Map();
  for(const v of values)counts.set(v,(counts.get(v)||0)+1);
  return {games:values.length,counts:Object.fromEntries([...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])))};
}
function repertoire(rows){
  return [0,1].map(j=>({line:distribution(rows,j,'line'),shape:distribution(rows,j,'shape')}));
}
export function separation(a,b){
  if(!a.games||!b.games)return null;
  let overlap=0;
  for(const [k,n] of Object.entries(a.counts))overlap+=Math.sqrt(n/a.games*(b.counts[k]||0)/b.games);
  return Math.max(0,1-overlap);
}
function repertoireGap(a,b){
  return mean(a.flatMap((v,j)=>['line','shape'].map(k=>separation(v[k],b[j][k]))));
}
const allKeys=Object.values(panels).flat();
const complete=row=>row.tag&&allKeys.every(k=>row[k]?.length===2&&row[k].every(finite))&&
  row.rep.every(half=>half.every(c=>c.line.games>=2&&c.shape.games>=2));
export function scoreRanks(matrices){
  let top1=0,sum=0,n=0;
  for(const matrix of matrices)matrix.forEach((v,i)=>{
    const earlier=v.filter(x=>x<v[i]-1e-10).length;
    const ties=v.filter(x=>Math.abs(x-v[i])<=1e-10).length;
    if(!earlier)top1+=1/ties;
    sum+=earlier+(ties+1)/2;n++;
  });
  return {meanRank:sum/n,top1};
}
// Fit scales on early observations only. No account identifiers, absolute
// dates, results or opponent identities enter the distances.
export function benchmark(rows){
  const buckets=new Map();
  for(const t of rows.filter(complete)){
    if(!buckets.has(t.tag))buckets.set(t.tag,[]);
    buckets.get(t.tag).push(t);
  }
  const groups=[...buckets.values()].filter(g=>g.length>=4),pool=groups.flat();
  if(pool.length<8)return null;
  const scales={};
  for(const k of allKeys){
    const avg=mean(pool.map(t=>t[k][0]));
    scales[k]=mean(pool.map(t=>(t[k][0]-avg)**2));
  }
  const dist={};
  for(const [k,fields] of Object.entries(panels)){
    const available=fields.filter(f=>scales[f]>1e-12);
    if(!available.length)return null;
    dist[k]=(a,b)=>mean(available.map(f=>(a[f][0]-b[f][1])**2/scales[f]));
  }
  const gaps=[];
  for(const g of groups)for(const a of g)for(const b of g)if(a!==b)gaps.push(repertoireGap(a.rep[0],b.rep[0]));
  const scale=mean(gaps);
  const score=fn=>scoreRanks(groups.map(g=>g.map(a=>g.map(b=>fn(a,b)))));
  // Numeric squared differences have expected size 2 after scaling.
  const debut=(a,b)=>scale>1e-12?
    (dist.baseline(a,b)+dist.development(a,b)+2*repertoireGap(a.rep[0],b.rep[1])/scale)/3:
    (dist.baseline(a,b)+dist.development(a,b))/2;
  const post=(a,b)=>(dist.strategy(a,b)+dist.behavior(a,b))/2;
  return {players:pool.length,groupSizes:groups.map(g=>g.length),
    chance:mean(groups.flatMap(g=>g.map(()=>(g.length+1)/2))),expectedTop1:groups.length,
    baseline:score(dist.baseline),strategy:score(dist.strategy),behavior:score(dist.behavior),
    repertoire:score(debut),post:score(post),full:score((a,b)=>(2*post(a,b)+debut(a,b))/3)};
}
export function report87(base,extra){
  const players=[],samples=[];
  for(const {name,p,tag,rows} of groupGames(base,extra)){
    const n=Math.floor(rows.length/2),sample={tag};
    const metrics={};
    for(const k of [...keys,...opening]){
      const t=eventRate(rows,k);
      if(!tag)t.halves=[null,null];
      metrics[k]=t;sample[k]=t.halves;
    }
    const rep=repertoire(rows);
    players.push([name,{metrics,repertoire:rep.map(c=>Object.fromEntries(Object.entries(c).map(([k,v])=>
      [k,{games:v.games,unique:Object.keys(v.counts).length,top:Object.entries(v.counts).slice(0,3)}])))}]);
    if(!tag)continue;
    for(const k of panel86)sample[k]=base.strategy.players[name][k].halves;
    for(const k of habits)sample[k]=p.habits[k].halves;
    sample.rep=[repertoire(rows.slice(0,n)),repertoire(rows.slice(rows.length-n))];
    samples.push(sample);
  }
  const tests=Object.fromEntries([...keys,...opening].map(k=>[k,stability(samples.map(t=>({tag:t.tag,pair:t[k]})))]));
  adjust(Object.values(tests));
  const profile87={panels,tests,players:Object.fromEntries(players),recognition:benchmark(samples),keys:[...keys,...opening],
    tuple:['index','eligible','used'],signature:['firstThreeOwnMoves','centralPawnsBeforeMoveTen']};
  const games=base.games.map(g=>({...g,sides:g.sides.map(s=>{
    const d=extra[g.sourceIndex][s.j],counts=[];
    profile87.keys.forEach((k,i)=>{if(d[k])counts.push(i,...d[k]);});
    return {...s,behavior87:counts,signature:[d.line||null,d.shape||null]};
  })}));
  return {...base,games,profile87,schema:'last-plan.position.v8.7',detector:'STYLE_V8.7'};
}
