import {inspectV8} from './detector-v8.js?v=1';
import {mergeReports,reusable,selectChecks,nextStage,disputed} from './research-focus.js?v=1';
import {replay,replaceScore} from './research-core.js?v=15';

// Time limits are ceilings, never evidence of achieved depth.
export const limits={16:3500,18:8000,20:16000,22:30000};
export function conflict(a,i){
  const rows=a.mpv[i],depths=a.mpvDepths?.[i];
  return rows.some(([u,cp],k)=>k&&cp>rows[k-1][1])||
    new Set(rows.map(x=>x[0])).size!==rows.length||
    !!(depths&&(depths.length!==rows.length||depths.some(d=>d!==a.depth?.[i])))||
    !!(a.engineBest?.[i]&&a.engineBest[i]!==a.best[i]);
}
function evidence(game){
  const out={};
  for(const [j,s] of game.sides.entries()){
    for(const [k,e] of s.weaknesses.errors.entries()){
      const x=game.v7.sides[j].errors[k],m=x.material;
      out[e.ply]={cause:e.cause,loss:e.loss,weight:e.weight,level:x.level,decision:x.decision.kind,
        only:x.decision.examined>1&&x.decision.acceptable===1,shared:!!x.alternatives?.shared.length,
        material:m&&{status:m.status,candidate:m.candidate,delta:m.delta,actual:m.actual,better:m.better,verified:m.verified}};
    }
  }
  return out;
}
// Deterministic sampling keeps the controls identical across detector runs.
function pick(id,list){
  let h=2166136261;
  for(const c of id)h=Math.imul(h^c.charCodeAt(0),16777619);
  return list[(h>>>0)%list.length];
}
export function planGame(game){
  const a=game.analysis,errors=evidence(game),known=[],clean=[],checks=[],requests=new Map();
  const n=game.moves.length;
  for(let i=0;i<n;i++){
    const e=errors[i],m=e?.material,reasons=[];
    if(conflict(a,i)||conflict(a,i+1))reasons.push('multiPV');
    if(m?.candidate)reasons.push(e.level==='B'?'strict':'probable');
    if(['reverse','unstable','mixed'].includes(m?.status))reasons.push(m.status);
    if(e?.shared)reasons.push('shared');
    if(e?.cause==='unknown'&&e.loss>=10)reasons.push('heavy');
    if(e?.only&&e.cause==='unknown')reasons.push('only');
    if(reasons.length)checks.push({i,reasons});
    else if(e&&e.cause!=='unknown')known.push(i);
    else if(!e&&a.mpv[i].length>1&&a.best[i+1])clean.push(i);
  }
  for(const [tag,list] of [['knownControl',known],['cleanControl',clean]])
    if(list.length)checks.push({i:pick(game.id+tag,list),reasons:[tag]});
  for(const x of checks){
    x.before=errors[x.i]??null;
    x.phase=a.phase?.[x.i]??'unknown';
    const d=x.reasons.some(r=>!['multiPV','only','knownControl','cleanControl'].includes(r))?18:16;
    x.indices=[x.i,x.i+1].filter(i=>a.best[i]);
    for(const i of x.indices)requests.set(i,Math.max(d,requests.get(i)||0));
  }
  return {checks,requests:Array.from(requests,([i,d])=>({i,d}))};
}
export async function planBatch(rows,analyze,progress=()=>{},focused=false){
  const history=focused?mergeReports(rows):null;
  const unique=new Map(),total=rows.reduce((n,r)=>n+r.pending.length,0);
  let done=0,checks=0;
  for(const r of rows){
    r.audit=true;
    for(const g of r.pending){
      progress(++done,total);
      const {savedAnalysis:a,...bare}=g;
      const game=await analyze({g:bare,a});
      g.auditPlan=planGame(game);
    }
  }
  const strata=focused?selectChecks(rows):null;
  for(const r of rows)for(const g of r.pending){
    const plan=g.auditPlan;
    checks+=plan.checks.length;
    if(!plan.requests.length)continue;
    const fens=replay(g);
    for(const q of plan.requests){
      const key=fens[q.i],list=unique.get(key)||[];
      q.prior=reusable(history?.get(g.id)?.get(q.i),key);
      list.push(q);unique.set(key,list);
    }
  }
  const preview={total,checks,unique:unique.size,ms:0,depths:{16:0,18:0},focused,strata,reused:0};
  for(const list of unique.values()){
    const depth=list.reduce((n,x)=>Math.max(n,x.d),0);
    const prior=list.reduce((best,q)=>(q.prior?.depth||0)>(best?.depth||0)?q.prior:best,undefined);
    for(const q of list){q.d=depth;q.prior=prior;if(list.length>1)q.shared=true;}
    if(prior)preview.reused++;
    else preview.ms+=focused?4500:limits[depth];
    preview.depths[depth]++;
  }
  for(const r of rows){
    r.preview=preview;
    if(focused)r.options.auditPlan=preview;
  }
  return preview;
}
function oldScore(a,i){
  return {whiteCp:a.whiteCp[i],best:a.best[i],mpv:a.mpv[i],depth:a.depth?.[i],pv:a.pv?.[i],
    mpvDepths:a.mpvDepths?.[i],engineBest:a.engineBest?.[i]};
}
function changes(x,after,a,b){
  const before=x.before,flags=[];
  if(before?.cause!==after?.cause)flags.push(before&&after?'cause':before?'removed':'new');
  if(before?.material?.candidate!==after?.material?.candidate||
     before?.material?.status!==after?.material?.status||
     before?.material?.delta!==after?.material?.delta)flags.push('material');
  if(before?.only!==after?.only||before?.decision!==after?.decision)flags.push('decision');
  if(before?.shared!==after?.shared)flags.push('shared');
  if(Math.abs((before?.loss||0)-(after?.loss||0))>=5)flags.push('loss');
  if(x.indices.some(i=>a.best[i]!==b.best[i]))flags.push('best');
  if(x.indices.some(i=>Math.abs(a.whiteCp[i]-b.whiteCp[i])>=100))flags.push('evaluation');
  if(x.indices.some(i=>a.mpv[i]?.[1]?.[0]!==b.mpv[i]?.[1]?.[0]))flags.push('alternative');
  return flags;
}
function patched(w){
  const a=structuredClone(w.a);
  delete a.audit;
  for(const [i,x] of Object.entries(w.results))if(x.used)replaceScore(a,x.used,+i);
  return a;
}
function assess(w,game){
  const now=evidence(game);
  return w.plan.checks.map(x=>{
    const after=now[x.i]??null,flags=changes(x,after,w.a,game.analysis);
    const incomplete=!x.indices.length||x.indices.some(i=>{
      const r=w.results[i],last=r.passes.at(-1);
      return !r.used||r.used.depth<last.target||r.used.engineBest!==r.used.best;
    });
    return {...x,after,flags,outcome:incomplete?'inconclusive':flags.some(f=>!['alternative','best'].includes(f))?'changed':'stable'};
  });
}
function escalate(checks){
  const extra=new Map();
  for(const x of checks){
    if(!x.flags.some(f=>!['alternative','best'].includes(f)))continue;
    const d=x.flags.some(f=>['material','evaluation','loss'].includes(f))?22:20;
    for(const i of x.indices)extra.set(i,Math.max(d,extra.get(i)||0));
  }
  return Array.from(extra,([i,d])=>({i,d}));
}
async function pass(w,requests,ctx){
  const {pool,check,save,progress=()=>{},cache}=ctx,fens=replay(w.g);
  const queue=requests.filter(q=>!w.results[q.i]?.passes.some(p=>p.target===q.d));
  let done=requests.length-queue.length,failed;
  async function lane(slot){
    while(!failed&&queue.length&&!slot.disabled&&pool.canStart(slot)){
      check();
      const q=queue.shift(),{i,d}=q,key=d+' '+fens[i];
      progress(done,requests.length,d);
      const reused=q.prior;
      const t=ctx.run.preview?.focused&&d===16?4500:limits[d];
      const r=reused||cache.get(key)||await pool.compute(slot,fens[i],{d,t,audit:true});
      check();
      if(!r){queue.push(q);return;}
      if(q.shared)cache.set(key,r);
      const x=w.results[i]??={original:oldScore(w.a,i),passes:[]};
      x.passes.push({...r,target:d,...(reused?{reused:true,sourceTarget:r.target}:{})});
      if(!r.terminal&&r.depth>=(x.used?.depth??w.a.depth?.[i]??0))x.used=r;
      if(++done%4===0)await save();
    }
  }
  while(queue.length){
    await Promise.all(pool.slots.map(s=>lane(s).catch(e=>{failed??=e;})));
    if(failed)throw failed;
    check();
  }
}
export async function auditNext(ctx){
  const {run,analyze,check,save}=ctx;
  run.jobs??=[];
  if(!run.jobs.length){
    const {savedAnalysis:a,auditPlan:plan,...g}=run.pending.shift();
    run.jobs.push({g,a,plan,results:{}});
  }
  const w=run.jobs[0];
  const detect=async()=>{check();const game=await analyze({g:w.g,a:patched(w)});check();return game;};
  if(run.preview?.focused){
    w.stage??={depth:16,requests:w.plan.requests};
    while(true){
      await pass(w,w.stage.requests,ctx);
      const game=await detect();
      const checks=assess(w,game);
      const requested=new Set(w.stage.requests.map(q=>q.i));
      for(const x of checks){
        x.requested=x.indices.some(i=>requested.has(i));
        if(x.outcome!=='inconclusive')x.outcome=disputed(x)?'changed':'stable';
        x.errorRetained=x.before?!!x.after:null;
        x.sameCandidate=x.before?.material?.candidate?x.before.material.candidate===x.after?.material?.candidate:null;
      }
      w.rounds??=[];
      const requests=nextStage(checks,w.rounds.at(-1)?.checks,w.results,w.stage.depth);
      w.rounds.push({depth:w.stage.depth,checks});
      if(!requests.length){
        for(const [j,x] of checks.entries()){
          const first=w.rounds[0].checks[j];
          x.firstFlags=first.flags;x.firstEvidence=first.after;
          x.rounds=w.rounds.filter(r=>r.checks[j].requested).map(r=>({depth:r.depth,flags:r.checks[j].flags,after:r.checks[j].after}));
        }
        return finish(ctx,w,game,checks);
      }
      w.stage={depth:requests[0].d,requests};
      await save();check();
    }
  }
  let game;
  if(!w.followup){
    await pass(w,w.plan.requests,ctx);
    game=await detect();
    w.initial=assess(w,game);
    w.followup=escalate(w.initial);
    if(w.followup.length)await save();
  }
  if(w.followup.length||!game){
    await pass(w,w.followup,ctx);
    game=await detect();
  }
  const checks=assess(w,game).map((x,j)=>({...x,firstFlags:w.initial[j].flags,firstEvidence:w.initial[j].after}));
  return finish(ctx,w,game,checks);
}
async function finish(ctx,w,game,checks){
  const {check,complete}=ctx;
  const positions=Object.entries(w.results).map(([i,x])=>({i:+i,original:x.original,passes:x.passes,
    usedDepth:x.used?.depth??null}));
  game.analysis.audit={version:1,mode:ctx.run.preview?.focused?'extended':'full',checks,positions,workerLoad:ctx.pool.stats.speed};
  if(game.v7?.version===7)game.v8=inspectV8(game);
  check();await complete(w,game);
}

// A normal smart job keeps its existing ordered queue. Each extra stage
// stores only selected pairs, so a pause can resume at w.next.
export function refineV8(w,game){
 if(!game.v7)return false;
 const a=w.a;
 if(!w.probe){
  const checks=planGame(game).checks.filter(x=>x.indices.length===2&&
    (x.before?.material?.candidate||x.before?.loss>=10&&
     (x.reasons.includes('multiPV')||['pin','missedPin','fork','missedFork','ignoredThreat','trade'].includes(x.before.cause))));
  if(!checks.length)return false;
  const ids=[...new Set(checks.flatMap(x=>x.indices))];
  w.probe={checks,depth:16,positions:ids.map(i=>({i,original:oldScore(a,i),passes:[]}))};
  w.targets=ids;w.next=0;return true;
 }
 const p=w.probe,now=evidence(game),next=new Set();
 const original={best:[],whiteCp:[],mpv:[]};
 for(const pos of p.positions)for(const k of Object.keys(original))original[k][pos.i]=pos.original[k];
 for(const c of p.checks){
  const after=now[c.i]??null;
  c.after=after;c.flags=changes(c,after,original,a);
  const updated=c.indices.some(i=>w.targets.includes(i));
  if(updated)(c.rounds??=[]).push({depth:p.depth,after,flags:c.flags});
  c.errorRetained=!!after;c.sameCandidate=c.before.material?.candidate?c.before.material.candidate===after?.material?.candidate:null;
  const failed=c.indices.some(i=>{
   const pos=p.positions.find(x=>x.i===i),last=pos.passes.at(-1);
   return !last||last.depth<last.target||conflict(a,i)||pos.usedDepth!==a.depth[i];
  });
  c.outcome=failed?'inconclusive':disputed(c)?'changed':'stable';
  if(p.depth===16&&(failed||disputed(c)||c.flags.includes('best')))for(const i of c.indices)next.add(i);
 }
 if(next.size){p.depth=18;w.targets=[...next];w.next=0;return true}
 game.analysis.audit={version:1,mode:'smart-v8',checks:p.checks,positions:p.positions};
 game.v8=inspectV8(game);
 return false;
}
