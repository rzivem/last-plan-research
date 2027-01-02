// Parallel research report only. Never rewrite historical analyses or rankings.
import {inspectV8} from './detector-v8.js';
import {measure} from './realization.js';
const named=c=>typeof c==='string'&&c.length>0&&c!=='unknown'&&c!=='endError';
const aliases={materialLossV7:'giveaway',pawnLossV7:'pawnLine',missedGainV7:'missedMaterial',missedPawnV7:'missedMaterial'};
export function evidence(e,d,r=e.realization){
 const objective=e.weight, practical=r?.practicalWeight;
 if(![objective,practical,e.loss].every(Number.isFinite)||e.loss<0||objective<0||practical<0||practical>objective)
   throw RangeError('Invalid error weights');
 const confidence=d?.confidence??'legacy';
 const certain=['confirmed','baseline'].includes(confidence);
 const cause=aliases[d?.cause]??d?.cause??e.cause;
 const share=certain ? 1 : confidence==='probable' ? 0.5 : 0;
 const source=named(e.cause)?(e.allocations??[{cause:e.cause,fraction:1}]):[{cause,fraction:1}];
 let total=0;
 const allocations=[];
 for(const a of source){
   if(!Number.isFinite(a.fraction)||a.fraction<0||(total+=a.fraction)>1+1e-12)throw RangeError('Invalid allocation');
   if(named(a.cause)&&share>0)allocations.push({cause:a.cause,fraction:a.fraction*share});
 }
 const assigned=allocations.reduce((v,a)=>v+a.fraction,0);
 const observed=r.status!=='unobserved'&&Number.isFinite(r.retained);
 const eligible=certain&&named(cause)&&assigned>0;
 const task=eligible&&observed&&r.retained>0;
 return {loss:e.loss,objective,practical,retained:observed?r.retained:null,status:r.status,
   confidence,cause:named(cause)&&share?cause:null,allocations,unassigned:Math.max(0,1-assigned),
   statistics:assigned>0,comment:eligible,task,
   priority:task?practical*assigned:null};
}
// Match by game, side and half-move, never by order or reason label.
export function audit(games){
 const rows=new Map(),ids=new Set(),counts={};
 let comparableDecisions=0,comparableWeight=0,decisions=0,objective=0,practical=0,assigned=0,legacyAssigned=0,tasks=0;
 for(const g of games){
  if(!g.id||ids.has(g.id))throw Error('Missing or duplicate game');
  ids.add(g.id);
  const details=g.v7?.sides?inspectV8(g):null;
  for(const [j,s] of g.sides.entries()){
   const row=s.weaknesses;
   decisions+=row.decisions;
   if(details)comparableDecisions+=row.decisions;
   for(const [i,e] of row.errors.entries()){
    const key=JSON.stringify([g.id,s.color,e.ply]);
    if(rows.has(key))throw Error('Duplicate error');
    const d=details?.sides[j].errors[i];
    const x=evidence(e,d,measure(g,e,row.errors[i+1]?.ply));
    rows.set(key,{original:named(e.cause)?e.cause:null,...x});
    counts[x.confidence]=(counts[x.confidence]||0)+1;
    objective+=x.objective;practical+=x.practical;assigned+=x.practical*(1-x.unassigned);
    if(d){comparableWeight+=x.practical;legacyAssigned+=x.practical*d.share;}
    if(x.task)tasks++;
   }
  }
 }
 return {rows,summary:{games:ids.size,errors:rows.size,decisions,objective,practical,comparableDecisions,comparableWeight,assigned,legacyAssigned,tasks,counts}};
}
export function compare(before,after){
 let retained=0,bothNamed=0,sameName=0;
 for(const [key,a] of before.rows){
  const b=after.rows.get(key);if(!b)continue;
  retained++;
  if(a.original&&b.original){bothNamed++;if(a.original===b.original)sameName++}
 }
 return {before:before.rows.size,after:after.rows.size,retained,bothNamed,sameName};
}
