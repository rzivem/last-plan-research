import {Chess} from './vendor/chess.js';
import {VAL} from './style-v4.js?v=4';
import {chance} from './weaknesses.js?v=8';
import {families} from './priorities.js?v=2';

const tactical=/^(missed)?(pin|fork|skewer|discovery|material|sequence|trap)$|^(ignoredThreat|trade|hanging|giveaway)$/i;
const family=e=>({opening:'position',activity:'position',pawns:'position',ending:'material'}[e.group]||e.group);
const sameSide=(m,n)=>m&&n&&/^(missed)/.test(m)===/^(missed)/.test(n);
const names=Object.keys(families);
const zero=()=>Object.fromEntries(names.map(k=>[k,0]));
const gain=m=>(VAL[m.captured]||0)+(m.promotion?VAL[m.promotion]-1:0);
function trace(fen,line){
 const b=new Chess(fen),balances=[],checks=[];
 let net=0;
 for(const [j,u] of line.slice(0,20).entries()){
  const m=b.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
  net+=(j%2?-1:1)*gain(m);
  if(!m.captured&&b.inCheck())checks.push(j);
  balances.push(net);
 }
 return {balances,checks,end:b.inCheck()||b.isDraw()||b.isCheckmate()};
}
function snapshot(a,i,positions){
 const p=positions.get(i);
 return p?.passes?.findLast(r=>r.depth===a.depth[i]&&r.best===a.best[i]&&r.cp===a.whiteCp[i]*(i%2?-1:1));
}
function conflict(a,i){
 const rows=a.mpv?.[i]||[];
 return !!(a.engineBest?.[i]&&a.engineBest[i]!==a.best[i])||
  rows.some(([u,cp],j)=>!Number.isFinite(cp)||j&&rows[j-1][1]<cp||rows.findIndex(x=>x[0]===u)!==j||
  a.mpvDepths?.[i]&&a.mpvDepths[i][j]!==a.depth[i]);
}
function evidence(a,e,m,p,q){
 const flags=[],i=e.ply;
 const best=p?.lines?.[0]||a.pv?.[i],reply=q?.lines?.[0]||a.pv?.[i+1];
 const close=a.mpv[i].filter(([,cp])=>chance(m.cp)-chance(cp)<2);
 const out={flags,close:close.length,compared:0};
 if(best?.[0]!==e.best||reply?.[0]!==e.reply||!e.position){flags.push('missing');return out}
 const fen=e.position.split(' ').slice(0,4).join(' ')+' 0 1';
 try{
  const actual=trace(fen,[e.played,...reply]);
  for(const [u] of close){
   const line=u===e.best?best:p?.lines?.find(l=>l[0]===u);
   if(!line){flags.push('missingAlternative');continue}
   const good=trace(fen,line),n=Math.min(actual.balances.length,good.balances.length);
   const times=[...new Set([4,6,8,12,16,n].filter(t=>t<=n&&t>0))];
   const delta=times.map(t=>good.balances[t-1]-actual.balances[t-1]);
   if(u===e.best)Object.assign(out,{times,delta,checks:[good.checks,actual.checks]});
   if(n<6||good.end||actual.end)flags.push('open');
   if(delta.slice(-2).some(x=>x<=0))flags.push(u===e.best?'reversal':'alternative');
   if((m.actual<0?actual.balances[n-1]>=0:good.balances[n-1]<=0))flags.push('direction');
   out.compared++;
  }
 }catch{flags.push('invalidPV')}
 if(e.materialContext?.compensated||m.cp-m.value<Math.min(150,40*m.delta))flags.push('possibleCompensation');
 out.flags=[...new Set(flags)];return out;
}
export function inspectV8(g){
 if(!g.v7?.sides)return null;
 const a=g.analysis,checks=new Map((a.audit?.checks||[]).map(x=>[x.i,x]));
 const positions=new Map((a.audit?.positions||[]).map(p=>[p.i,p]));
 return {version:8,sides:g.sides.map((s,j)=>({errors:s.weaknesses.errors.map((e,k)=>{
  const d=g.v7.sides[j].errors[k],i=e.ply,m=d.material,c=checks.get(i);
  if(!d||d.ply!==i)throw Error('Несовпадение ходов v7 и v8');
  const issue=conflict(a,i)||conflict(a,i+1),uncertain=c?.outcome==='inconclusive';
  const base={ply:i,decision:issue?'insufficient':d.decision.kind,conflict:issue,incomplete:uncertain};
  const known=e.cause!=='unknown'&&e.cause!=='endError';
  if(known){
   const reasons=[];
   if(tactical.test(e.cause)){
    const line=e.source==='reply'?a.pv?.[i+1]:a.pv?.[i];
    if(!line?.length||line[0]!== (e.source==='reply'?e.reply:e.best))reasons.push('missingLine');
    if(/pin|fork|skewer|discovery/i.test(e.cause)&&e.source==='best'&&d.decision.acceptable>1)reasons.push('multiplePlans');
    if(e.materialContext?.compensated)reasons.push('compensation');
    if(c?.flags?.includes('best'))reasons.push('newContinuation');
   }
   const review=reasons.length>0||!!d.alternatives?.shared?.length||!!(c&&c.before?.cause!==e.cause)||
    (tactical.test(e.cause)&&(issue||uncertain||c?.flags?.includes('best')));
   return {...base,cause:e.cause,group:family(e),reasons,confidence:review?'review':'baseline',share:1};
  }
  if(!m?.candidate)return {...base,cause:null,confidence:'unknown',share:0};
  const p=snapshot(a,i,positions),q=snapshot(a,i+1,positions);
  const proof=evidence(a,e,m,p,q);
  const prior=c?.before?.material?.candidate,rounds=c?.rounds||[];
  const repeated=!!prior&&prior===m.candidate&&c.after?.material?.candidate===prior&&
   rounds.every(r=>r.after?.material?.candidate===prior);
  const depth=Math.min(a.depth?.[i]||0,a.depth?.[i+1]||0);
  const reliable=depth>=16&&!issue&&!uncertain&&p&&q&&p.engineBest===p.best&&q.engineBest===q.best;
  const clear=!proof.flags.length&&proof.compared===proof.close&&proof.close>0;
  const paired=reliable&&clear&&repeated&&
   [i,i+1].every(t=>positions.get(t).original?.depth<a.depth[t]);
  const plausible=clear&&!issue&&!uncertain&&depth>=14&&(!c||sameSide(prior,m.candidate));
  const confidence=paired?'confirmed':plausible?'probable':'hypothesis';
  const share=paired?1:plausible?0.5:0;
  return {...base,cause:m.candidate,group:m.actual<0?'material':'tactics',confidence,share,depth,repeated,proof};
 })}))};
}
function row(g,i){
 const r=g.sides[i].weaknesses,detail=g.v8.sides[i].errors;
 const sums=zero();let weight=0,practical=0,unknown=0,unexplained=0,unassigned=0;
 for(const [k,e] of r.errors.entries()){
  const d=detail[k],w=e.realization?.practicalWeight??e.weight;
  weight+=e.weight;practical+=w;
  if(!d.share)unknown++;
  unexplained+=e.weight*(1-d.share);unassigned+=w*(1-d.share);
  if(Object.hasOwn(sums,d.group))sums[d.group]+=w*d.share;
 }
 return {id:g.id,date:g.date,rating:g.players[i].rating,opponent:g.players[1-i].rating,decisions:r.decisions,sums,weight,practical,unknown,unexplained,unassigned};
}
export function rates(rows){
 const sums=zero();let decisions=0,practical=0;
 for(const r of rows){
  const w=r.factor??1;
  decisions+=w*r.decisions;practical+=w*r.practical;
  for(const k of names)sums[k]+=w*Math.min(4,r.sums[k]);
 }
 return {games:rows.length,decisions,per100:decisions?100*practical/decisions:null,
  families:Object.fromEntries(names.map(k=>[k,decisions?100*sums[k]/decisions:null]))};
}
export function trends(rows){
 const list=[...rows].sort((a,b)=>b.date-a.date||String(a.id).localeCompare(String(b.id)));
 if(!list.length)return null;
 const lo=Math.floor(list[0].rating/100)*100;
 const recent=list.slice(0,100);
 const current=recent.filter(r=>r.opponent>=lo&&r.opponent<lo+100).slice(0,20);
 const near=recent.filter(r=>r.opponent>=lo-100&&r.opponent<lo)
  .map(r=>({...r,step:Math.ceil((lo-r.opponent)/10)})).sort((a,b)=>a.step-b.step)
  .slice(0,Math.max(0,10-current.length)).map(r=>({...r,factor:2**(-r.step/5)}));
 const periods=[];
 for(let i=0;i<list.length;i+=10){
  const group=list.slice(i,i+10);
  periods.push({...rates(group),start:group.at(-1).date,end:group[0].date,complete:group.length===10});
 }
 return {lo,current:current.length,supplement:near.map(({id,opponent,factor})=>({id,opponent,factor})),
  matched:rates([...current,...near]),periods};
}
export function reportV8(games,target=null){
 const confidence={},decisions={},rows=[];
 let errors=0,covered=0,weight=0,unexplained=0,practical=0,unassigned=0,unknown=0;
 for(const g of games){
  if(g.v8?.version!==8)continue;
  covered++;
  for(const [i,s] of g.v8.sides.entries()){
   if(target&&g.players[i].name!==target)continue;
   const r=row(g,i);rows.push(r);
   weight+=r.weight;practical+=r.practical;unknown+=r.unknown;unexplained+=r.unexplained;unassigned+=r.unassigned;
   for(const d of s.errors){
    errors++;confidence[d.confidence]=(confidence[d.confidence]||0)+1;
    decisions[d.decision]=(decisions[d.decision]||0)+1;
   }
  }
 }
 const player=target?trends(rows):null;
 if(player&&referenceV8[player.lo]&&games.every(g=>g.mode==='rapid'&&/^600(?:\+0)?$/.test(String(g.clock)))){
  player.reference=Object.fromEntries(names.map((k,i)=>[k,referenceV8[player.lo][i]]));
 }
 return {version:8,covered,errors,unknown,confidence,decisions,weight,unexplained,practical,unassigned,
  weightRate:weight?unexplained/weight:null,practicalRate:practical?unassigned/practical:null,
  training:rates(rows),player};
}

// Frozen descriptive rates. 100 rapid games per band, both players in band.
export const referenceV8={
 600:[7.38,5.51,2.45,3.12,1.36],700:[6.17,4.89,1.99,2.35,1.15],
 800:[6.36,5.51,2.37,2.32,1.00],900:[5.12,4.12,1.61,2.29,.49],
 1000:[5.33,5.54,1.87,2.35,1.07],1100:[5.06,4.26,1.55,2.28,1.03],
 1200:[5.03,3.59,1.91,1.28,.86]
};
