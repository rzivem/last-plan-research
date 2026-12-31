import {scoreRanks} from './style-profile.js?v=8.7';
import {reference88 as ref} from './style-reference88.js?v=8.8';
import {stability,adjust,identify} from './style-diagnostics.js?v=8.3';
import {habits} from './style-v8.js?v=8.1';
const keys=Object.keys(ref.models),finite=Number.isFinite;
const counts=a=>a?.[0]===0?a[1]:a?.[0]?.own?.[1]||0;
export function observation(g,s){
  const rating=g.players[s.j].rating;
  if(!g.lichess?.id||g.clock!=='600+0'||!finite(rating)||rating<1100||rating>=2200||
    !finite(g.date)||!(g.prefix?.length>=4)||s.opening.moves!==10)return null;
  const r=(rating-1650)/550,o=s.opening,m=counts(s.phases[1]),z=counts(s.phases[2]);
  const start=g.prefix.slice(0,4).join(' '),index=ref.prefix.indexOf(start);
  const x=[1,r,r*r,s.j,z/Math.max(1,m+z),o.pawns/10,o.flank/10,+o.castle];
  const values={},a=s.opportunity;
  for(let i=0;i<a.length;i+=6){
    if(a[i]!==0)continue;
    const k=keys[a[i+1]],n=a[i+2],beta=ref.models[k].beta;
    const predicted=x.reduce((sum,v,j)=>sum+v*beta[j],index<0?0:beta[x.length+index]);
    const raw=(a[i+3]-a[i+4])/n;
    values[k]={n,raw,residual:raw-predicted};
  }
  return {group:s.j+' '+start,band:Math.floor(rating/100),date:g.date,values};
}
// Exact Gaussian posterior of a player intercept after integrating out each
// repeated color/opening intercept. The standard error treats the fit as fixed.
export function estimate(rows,key,minGames,model=ref.models[key]){
  const blocks=new Map();let games=0,n=0,raw=0;
  for(const row of rows){
    const t=row?.values[key];if(!t)continue;
    const b=blocks.get(row.group)||{num:0,den:0},w=Math.sqrt(Math.min(3,t.n));
    b.num+=w*t.residual;b.den+=w;blocks.set(row.group,b);
    games++;n+=t.n;raw+=t.raw;
  }
  const empty={games,n,openings:blocks.size,raw:null,residual:null,weight:null,effect:null,se:null};
  if(games<minGames)return empty;
  let num=0,den=0;
  for(const b of blocks.values()){
    const d=model.noise+model.opening*b.den;
    num+=b.num/d;den+=b.den/d;
  }
  const residual=num/den,weight=model.player*den/(1+model.player*den);
  return {...empty,raw:raw/games,residual,weight,
    effect:model.player>0?weight*residual:null,se:model.player>0?Math.sqrt(model.player/(1+model.player*den)):null};
}
// Negative log likelihood ratio of shared vs independent player effects.
// Player variance zero gives no matching evidence. Never fit on late games.
export function distance88(a,b,tau2){
  if(!(tau2>0)||!a.weight||!b.weight)return 0;
  const rho=Math.sqrt(a.weight*b.weight),d=1-rho*rho;
  const x=a.residual*Math.sqrt(a.weight/tau2),y=b.residual*Math.sqrt(b.weight/tau2);
  return .5*(Math.log(d)+(rho*rho*(x*x+y*y)-2*rho*x*y)/d);
}
function weightedScore(rows,panel){
  const groups=new Map();
  for(const t of rows){
    if(![...habits,...panel].every(k=>t[k].every(finite)))continue;
    if(!groups.has(t.tag))groups.set(t.tag,[]);
    groups.get(t.tag).push(t);
  }
  const eligible=[...groups.values()].filter(g=>g.length>=4);
  if(eligible.flat().length<8)return null;
  return scoreRanks(eligible.map(g=>g.map(a=>g.map(b=>panel.reduce((d,k)=>
    d+distance88(a.info[k][0],b.info[k][1],ref.models[k].player),0)))));
}
export function report88(base){
  const groups=new Map();
  for(const g of base.games)for(const s of g.sides){
    const id=g.players[s.j].name.trim().toLowerCase();
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push({g,s});
  }
  const entries=[],sample=[],before=[],after=[];
  const panel=base.opportunities.local.panel;
  for(const [name,p] of Object.entries(base.summary.players)){
    const list=groups.get(name.toLowerCase());
    if(!list.every(({g,s})=>g.lichess?.id&&g.clock==='600+0'&&finite(g.date)&&
      finite(g.players[s.j].rating)&&g.players[s.j].rating>=1100&&g.players[s.j].rating<2200))continue;
    const ordered=list.sort((a,b)=>a.g.date-b.g.date||a.g.sourceIndex-b.g.sourceIndex);
    const rows=ordered.map(({g,s})=>observation(g,s)),n=Math.floor(rows.length/2);
    const bands=new Set(list.map(({g,s})=>Math.floor(g.players[s.j].rating/100)));
    const tag=bands.size===1&&n>=5?[...bands][0]:null;
    const player={},raw={tag},adjusted={tag,info:{}};
    for(const k of habits)raw[k]=adjusted[k]=p.habits[k].halves;
    for(const k of keys){
      const metric=estimate(rows,k,5);
      const halves=tag?[rows.slice(0,n),rows.slice(-n)].map(a=>estimate(a,k,3)):[{},{}];
      adjusted.info[k]=halves;
      raw[k]=halves.map(v=>v.raw??null);adjusted[k]=halves.map(v=>v.residual??null);
      player[k]={...metric,halves:adjusted[k]};
    }
    entries.push([name,player]);
    if(tag){sample.push(adjusted);before.push(raw);after.push(adjusted);}
  }
  const tests=Object.fromEntries(keys.map(k=>[k,stability(sample.map(r=>({tag:r.tag,pair:r[k]})),9999)]));
  adjust(Object.values(tests));
  const models=Object.fromEntries(keys.map(k=>{
    const {icc,players,games,player,noise,opening}=ref.models[k];
    return [k,{icc,players,games,player,noise,opening}];
  }));
  const reliability88={reference:ref.id,training:ref.training,models,calibrated:false,draws:9999,
    players:Object.fromEntries(entries),tests,panel,before:identify(before,panel),after:identify(after,panel),weighted:weightedScore(after,panel)};
  return {...base,reliability88,schema:'last-plan.position.v8.8',detector:'STYLE_V8.8'};
}
