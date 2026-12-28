import test from 'node:test';
import assert from 'node:assert/strict';
import {planBatch,planGame,auditNext,conflict} from './research-audit.js';
import {auditSummary} from './research-core.js';
import {createPool} from './research-pool.js';

function fixture(){
  const g={id:'a',moves:['e2e4','e7e5'],savedAnalysis:{
    v:4,best:['e2e4','e7e5','g1f3'],whiteCp:[10,-10,10],
    mpv:[[['e2e4',10],['d2d4',9]],[['e7e5',10],['c7c5',9]],[['g1f3',10],['b1c3',8]]]
  }};
  return {pending:[g]};
}
async function analyze({g,a}){
  const e={ply:0,cause:'unknown',loss:12,weight:1};
  const d={level:'B',decision:{kind:'precise',acceptable:1,examined:2},
    material:{status:'candidate',delta:2,candidate:'materialLossV7'}};
  return {...g,analysis:a,sides:[{weaknesses:{errors:[e]}},{weaknesses:{errors:[]}}],
    v7:{sides:[{errors:[d]},{errors:[]}]}};
}
test('legacy rank corruption, material and controls have deterministic, paired and deduplicated targets',async()=>{
  const rows=[fixture(),fixture()],a=rows[0].pending[0].savedAnalysis;
  assert.equal(conflict(a,0),false);
  a.mpv[2][1][1]=11;assert.equal(conflict(a,2),true);
  const preview=await planBatch(rows,analyze);
  assert.deepEqual(preview.depths,{16:1,18:2});
  assert.equal(preview.unique,3);
  const [x,y]=rows.map(r=>r.pending[0].auditPlan);
  assert.deepEqual(x.checks[0].reasons,['strict','heavy','only']);
  assert.deepEqual(x.checks[1].reasons,['multiPV']);
  assert.deepEqual(y.checks[1].reasons,['cleanControl']);
  assert.ok(x.requests.every(r=>r.shared));
  const game=await analyze({g:rows[1].pending[0],a});
  game.analysis.engineBest=['d2d4'];assert.ok(conflict(a,0));
  assert.deepEqual(planGame(game).checks[0].indices,[0,1]);
});
test('resume preserves partial results, reuses repeated FENs and never claims the time cap as depth',async()=>{
  const rows=[fixture(),fixture()],games=[];
  await planBatch(rows,analyze);
  let calls=0,pause=true;
  const pool=createPool(1,()=>true,async(f,l)=>{
    if(++calls===2&&pause)throw Error('pause');
    const best=f.includes(' b ')?'e7e5':f.endsWith(' 1')?'e2e4':'g1f3';
    return {best,engineBest:best,cp:10,mpv:[[best,10]],depth:l.d-1};
  });
  const ctx={pool,run:rows[0],check(){},cache:new Map(),analyze,save:async()=>{},complete:async(w,g)=>games.push(g)};
  await assert.rejects(auditNext(ctx),/pause/);
  assert.equal(Object.keys(ctx.run.jobs[0].results).length,1);
  pause=false;ctx.run=structuredClone(ctx.run);
  await auditNext(ctx);ctx.run=rows[1];await auditNext(ctx);
  assert.equal(calls,4);assert.equal(auditSummary(games).inconclusive,4);
  assert.equal(games[0].analysis.whiteCp[1],-10);
  assert.equal(games[0].analysis.audit.positions[0].passes[0].target,18);
});
test('large evaluation disagreements escalate and keep old evidence and both passes',async()=>{
  const run=fixture();await planBatch([run],analyze);
  const pool=createPool(2,()=>true,async(f,l)=>{
    const best=f.includes(' b ')?'e7e5':f.endsWith(' 1')?'e2e4':'g1f3';
    return {best,engineBest:best,cp:190,mpv:[[best,190]],depth:l.d};
  });
  await auditNext({run,pool,check(){},cache:new Map(),analyze,save:async()=>{},complete:async(w,g)=>{
    const a=g.analysis.audit;
    assert.equal(a.positions[0].original.whiteCp,10);
    assert.deepEqual(a.positions[0].passes.map(x=>x.target),[18,22]);
    assert.equal(auditSummary([g]).changed,2);
    assert.equal(auditSummary([g]).escalated,3);
  }});
});
