import {chance} from './weaknesses.js?v=8';

export const experiment={
  version:2,maxReplies:3,weights:{full:1,mostly:.9,partial:.7,returned:.4,immediate:.4,unobserved:1},
  calibration:'Exploratory 350 Chess.com 10+0 games, ratings 600–1299. Weighted remaining loss at ply+9 relative to full, rounded and pooled for returns. No outcome prediction.',
  thresholds:[.9,.6,.1],
  method:'Estimated fraction of original loss retained after up to three actual opponent replies. Only reply losses count toward recovery, capped by observed return toward pre-error evaluation. Stop before next own error. Shares are proxies, not game outcomes. Unobserved keeps original weight and is excluded from rates. Category weights follow original allocations. Rates use observed incidents.'
};

// Index p denotes the position before move p. MultiPV scores are from the
// mover's perspective, whiteCp is always from White's perspective.
export function measure(g,e,nextError=Infinity){
  const {whiteCp:cp=[],mpv=[],best=[]}=g.analysis;
  const i=e.ply, sign=i%2?-1:1, trace=[];
  let retained=1,stop='window';
  for(let j=i+1;j<i+2*experiment.maxReplies;j+=2){
    if(j>nextError){stop='nextError';break;}
    if(j>=g.moves.length){stop='end';break;}
    if(![cp[i],cp[j],cp[j+1],e.loss].every(Number.isFinite)||e.loss<=0){stop='missing';break;}
    const played=g.moves[j],line=mpv[j]?.find(x=>x[0]===played);
    const before=chance(sign*cp[i]),start=chance(sign*cp[j]),end=chance(sign*cp[j+1]);
    // Do not credit evaluation drift on a best reply or a player's own move.
    const gain=played===best[j]?0:Number.isFinite(line?.[1])?chance(-line[1])-start:end-start;
    const recovery=Math.max(0,Math.min(gain,end-start,end-(before-retained*e.loss)));
    retained=Math.max(0,retained-recovery/e.loss);
    trace.push({ply:j,retained,replyGain:gain,deltaFromBaseline:end-before});
    if(retained<=experiment.thresholds[2]){stop='returned';break;}
  }
  const [full,mostly,partial]=experiment.thresholds;
  const status=!trace.length?'unobserved':retained>=full?'full':retained>=mostly?'mostly':
    retained>partial?'partial':trace.length===1?'immediate':'returned';
  const factor=experiment.weights[status];
  return {version:experiment.version,status,stop,trace,retained:trace.length?retained:null,factor,objectiveWeight:e.weight,practicalWeight:e.weight*factor};
}

export function enrich(g,row){
  if(row.errors.every(e=>e.realization?.version===experiment.version))return row;
  return {...row,errors:row.errors.map((e,k)=>({...e,realization:measure(g,e,row.errors[k+1]?.ply)}))};
}

const bucket=()=>({errors:0,observed:0,objectiveWeight:0,practicalWeight:0,retainedSum:0,statuses:{}});
export function comparison(rows){
  const total=bucket(),groups={},causes={};
  function add(b,r,f=1){
    b.errors++;
    b.statuses[r.status]=(b.statuses[r.status]||0)+1;
    b.objectiveWeight+=r.objectiveWeight*f;
    b.practicalWeight+=r.practicalWeight*f;
    if(r.retained!==null){b.observed++;b.retainedSum+=r.retained;}
  }
  for(const row of rows)for(const e of row.errors){
    add(total,e.realization);
    const seen=new Set();
    for(const a of e.allocations){
      const legacy=a.cause==='endError',group=legacy?'unknown':a.group,cause=legacy?'unknown':a.cause;
      add(causes[cause]??=bucket(),e.realization,a.fraction);
      const b=groups[group]??=bucket();
      if(!seen.has(group)){add(b,e.realization,a.fraction);seen.add(group);}
      else{b.objectiveWeight+=e.weight*a.fraction;b.practicalWeight+=e.realization.practicalWeight*a.fraction;}
    }
  }
  for(const b of [total,...Object.values(groups),...Object.values(causes)]){
    b.meanRetained=b.observed?b.retainedSum/b.observed:null;
    b.fullRate=b.observed?(b.statuses.full||0)/b.observed:null;
    b.returnRate=b.observed?((b.statuses.immediate||0)+(b.statuses.returned||0))/b.observed:null;
    b.objectiveShare=total.objectiveWeight?b.objectiveWeight/total.objectiveWeight:null;
    b.practicalShare=total.practicalWeight?b.practicalWeight/total.practicalWeight:null;
  }
  return {total,groups,causes};
}
