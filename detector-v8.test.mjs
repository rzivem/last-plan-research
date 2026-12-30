import test from 'node:test';
import assert from 'node:assert/strict';
import {trends,reportV8,inspectV8} from './detector-v8.js';
import {refineV8} from './research-audit.js';
import {processQueue} from './research-queue.js';
import {createPool} from './research-pool.js';
import {Chess} from './vendor/chess.js';
function row(id,opponent){return {id,date:id,rating:820,opponent,decisions:20,practical:2,sums:{awareness:2,material:0,tactics:0,king:0,position:0}}}
test('nearest lower bins fill only missing slots, newest first, never crossing another band',()=>{
 const rows=Array.from({length:7},(_,i)=>row(i,800+i));
 const a=trends([...rows,row(9,790),row(10,796),row(11,780),row(12,779),row(13,699),row(14,900)]);
 assert.equal(a.current,7);assert.deepEqual(a.supplement.map(x=>x.opponent),[796,790,780]);
 assert(a.supplement[2].factor<a.supplement[0].factor);
 assert.equal(a.matched.games,10);assert.ok(Math.abs(a.matched.per100-10)<1e-8);
 assert.deepEqual(a.periods.map(p=>p.games),[10,3]);
 assert.equal(a.periods[0].end,14);assert.equal(trends([row(1,695)]).matched.per100,null);
 assert.equal(trends([...rows,...rows,row(21,799)]).supplement.length,0);
});
test('unassigned fractions preserve total weight and do not duplicate practical loss',()=>{
 const g={id:'a',players:[{rating:800},{rating:820}],sides:[{weaknesses:{decisions:10,errors:[{weight:4,realization:{practicalWeight:2}}]}}],
 v8:{version:8,sides:[{errors:[{group:'material',share:.5,confidence:'probable',decision:'wide'}]}]}};
 const r=reportV8([g]);assert.equal(r.weight,4);assert.equal(r.unexplained,2);assert.equal(r.unassigned,1);assert.equal(r.training.families.material,10);
});
test('unavailable lines and mixed engine output cannot confirm a hypothesis',()=>{
 const g={analysis:{mpv:[[['a2a3',30],['a2a4',60]],[]]},sides:[{weaknesses:{errors:[{ply:0,cause:'unknown'}]}}],
 v7:{sides:[{errors:[{ply:0,decision:{kind:'wide'},material:{cp:30,candidate:'pawnLossV7'}}]}]}};
 const e=inspectV8(g).sides[0].errors[0];assert.equal(e.share,0);assert.equal(e.decision,'insufficient');
});
test('smart v8 uses paired rechecks, retries short depth, completes once',async()=>{
 const game={id:'a',moves:['e2e4','e7e5']};
 const run={options:{count:1,smart:true,v8:true,limits:{d:10,t:120},deep:{d:14,t:1000},threshold:4},frozen:true,pending:[game]};
 const games=[],depths=[],active=()=>true;
 const pool=createPool(1,active,async(f,l)=>{
  depths.push(l.d);const best=new Chess(f).moves({verbose:true})[0].lan;
  return {depth:l.d===16?15:l.d,best,engineBest:best,cp:30,pv:[best],mpv:[[best,30]]};
 });
 await processQueue({run,games,active,pool,save:async()=>{},complete:async(w,g)=>{run.jobs.splice(0,1);games.push(g)},
 analyze:async w=>({...w.g,analysis:{...w.a},sides:[{weaknesses:{errors:[{ply:0,cause:'unknown',loss:12,weight:1}]}},{weaknesses:{errors:[]}}],
 v7:{sides:[{errors:[{ply:0,decision:{kind:'wide'},level:'B',material:{cp:30,candidate:'materialLossV7'}}]},{errors:[]}]}})});
 assert.equal(games.length,1);assert.deepEqual(depths.slice(-4),[16,16,18,18]);assert.equal(games[0].analysis.audit.positions[0].passes.length,2);
});
test('controls do not share references and older games cannot fill a recent sample',()=>{
 const rows=Array.from({length:100},(_,i)=>row(i+1,901));
 assert.equal(trends([row(0,890),...rows]).matched.games,0);
 assert.equal(trends(rows.map(x=>({...x,opponent:810}))).matched.games,20);
});
test('a stable gain needs two actual engine passes and no equally good quiet escape',()=>{
 const best=['e4d5','g8f6','g1f3','e7e6','d2d3','f8e7'];
 const reply=['d5e4','g1f3','g8f6','d2d3','e7e6','f1e2'];
 const b=new Chess();b.move('e4');b.move('d5');
 const m={candidate:'missedGainV7',cp:120,value:-130,actual:0,delta:2};
 const state={material:m};
 const positions=[2,3].map((i,j)=>{
  const moves=j?reply:best;
  return {i,original:{depth:14},passes:[{depth:16,cp:j?130:120,best:moves[0],engineBest:moves[0],lines:[moves]}]};
 });
 const a={depth:[0,0,16,16],whiteCp:[0,0,120,-130],best:[null,null,best[0],reply[0]],mpv:[[],[],[[best[0],120]],[[reply[0],130]]],
 audit:{positions,checks:[{i:2,before:state,after:state,outcome:'stable'}]}};
 const g={analysis:a,sides:[{weaknesses:{errors:[{position:b.fen(),ply:2,played:'a2a3',best:best[0],reply:reply[0],cause:'unknown'}]}}],
 v7:{sides:[{errors:[{ply:2,material:m,decision:{kind:'wide'}}]}]}};
 const detail=()=>inspectV8(g).sides[0].errors[0];
 assert.equal(detail().confidence,'confirmed');
 a.audit.checks[0].outcome='inconclusive';assert.equal(detail().share,0);
 a.audit.checks[0].outcome='stable';a.mpv[2].push(['b1c3',118]);
 assert.equal(detail().share,0);
});
