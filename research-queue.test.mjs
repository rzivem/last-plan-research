import test from 'node:test';
import assert from 'node:assert/strict';
import {processQueue} from './research-queue.js';
import {createPool} from './research-pool.js';
import {emptyAnalysis,appendScore,replay} from './research-core.js';
import {Chess} from './vendor/chess.js';
import {studyIds} from './research-history.js';
const sleep=t=>new Promise(r=>setTimeout(r,t));
function fixture(id){
 const b=new Chess(),moves=[];
 for(const m of 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O'.split(' '))moves.push(b.move(m).lan);
 return {id:String(id),moves};
}
function study(n){return {options:{count:n,limits:{d:10,t:120},smart:true,threshold:4,deep:{d:14,t:1000}},
 frozen:true,pending:Array.from({length:n},(_,i)=>fixture(i+1))};}
function score(fen,l){
 const best=new Chess(fen).moves({verbose:true})[0].lan,cp=100;
 return {best,cp,mpv:[[best,cp]],depth:l.d,pv:[best]};
}
function opts(run,speed=3){
 const games=[],active=()=>true;
 return {run,games,active,pool:createPool(speed,active,async(f,l,i)=>{await sleep(i?1:3);return score(f,l);}),
 save:async()=>{},complete:async(w,game)=>{run.jobs.splice(run.jobs.indexOf(w),1);games.push(game);},
 analyze:async w=>({...w.g,analysis:w.a})};
}
test('distinct games progress together, detector overlaps engines, cache shared, all games committed once',async()=>{
 const run=study(7),o=opts(run);
 let parallel=false,overlap=false,help=false;
 const analyze=o.analyze;
 o.analyze=async w=>{await sleep(12);return analyze(w);};
 o.progress=({slots,detecting})=>{
  const ids=slots.filter(s=>s.running).map(s=>s.job.g.id);
  if(new Set(ids).size>=2)parallel=true;
  if(detecting&&ids.length)overlap=true;
  if(ids.length>new Set(ids).size)help=true;
 };
 await processQueue(o);
 assert.ok(parallel&&overlap);assert.ok(o.pool.stats.hits>0);
 assert.equal(new Set(o.games.map(g=>g.id)).size,7);
 assert.equal(run.jobs.length,0);
 for(const game of o.games){
  const a=game.analysis;
  assert.equal(a.whiteCp.length,17);
  assert.ok(a.refined.length);assert.equal(new Set(a.refined).size,a.refined.length);
  for(const [i,fen] of replay(game).entries())assert.equal(a.best[i],score(fen,{d:1}).best);
 }
});
test('idle slots divide final positions and helper failure is retried',async()=>{
 const run=study(1),o=opts(run);let helped=false,failed=false;
 o.pool=createPool(3,o.active,async(f,l,i)=>{
   if(i===2&&!failed){failed=true;throw Error('helper');}
   await sleep(i?1:4);return score(f,l);
 },()=>{});
 o.progress=({slots})=>{if(slots.filter(s=>s.running).length>1)helped=true;};
 await processQueue(o);
 assert.ok(helped&&failed&&o.pool.stats.limited);
 assert.equal(o.games[0].analysis.whiteCp.length,17);
});
test('legacy prefix and multiple checkpoints resume with a smaller pool',async()=>{
 const run=study(5),g=run.pending.shift(),a=emptyAnalysis();
 appendScore(a,score(replay(g)[0],run.options.limits),0);run.work={g,a};
 const o=opts(run);let active=true;
 o.active=()=>active;
 o.progress=({slots})=>{if(slots.filter(s=>s.running).length>1)active=false;};
 await processQueue(o);
 assert.ok(run.jobs.length>=2);assert.equal(run.work,null);
 assert.equal(studyIds(run).size,5);
 const again=opts(structuredClone(run),1);
 await processQueue(again);
 assert.equal(again.games.length,5);
});
test('live prefetch counts active games and drains them if later search fails',async()=>{
 const run=study(3);run.frozen=false;run.pending.length=1;
 const o=opts(run);
 let overlap=false;
 o.fill=async list=>{assert.equal(list.length,1);await sleep(10);throw Error('archive');};
 o.progress=({fetching,slots})=>{if(fetching&&slots.some(s=>s.running))overlap=true;};
 await assert.rejects(processQueue(o),/archive/);
 assert.ok(overlap);assert.equal(o.games.length,1);
});
test('saved reports bypass Stockfish, preserve their analysis and restart detector after failure',async()=>{
 const run=study(3);run.reuse=true;
 for(const g of run.pending)g.savedAnalysis={whiteCp:Array(17).fill(0)};
 const o=opts(run);o.analyze=async()=>{throw Error('detector');};
 await assert.rejects(processQueue(o),/detector/);
 const second=opts(structuredClone(run));
 await processQueue(second);assert.equal(second.games.length,3);assert.equal(second.pool.rate,null);
});
test('live input prepares new games before the first game is done and never exceeds quota',async()=>{
 const run=study(8);run.pending=[];run.frozen=false;
 const o=opts(run,3);let parallel=false;
 o.fill=async list=>{
  const n=list.length+1;
  assert.ok(n<=8);assert.equal(new Set(list.map(g=>g.id)).size,list.length);
  if(list.length>0&&o.games.length===0)parallel=true;
  await sleep(2);run.pending=[fixture(n)];
 };
 await processQueue(o);
 assert.ok(parallel);
 assert.equal(new Set(o.games.map(g=>g.id)).size,8);
});
test('simultaneous duplicate requests share work and utilization excludes waiting',async()=>{
 let time=0,calls=0,resolve;
 const pool=createPool(2,()=>true,()=>{calls++;return new Promise(ok=>resolve=ok);},()=>{},()=>time);
 const a=pool.compute(pool.slots[0],'same',{d:10,t:120});
 const b=pool.compute(pool.slots[1],'same',{d:10,t:120});
 time=100;resolve({cp:42,ms:100});
 assert.equal((await a).cp,42);assert.equal((await b).ms,0);
 time=200;assert.equal(calls,1);assert.equal(pool.usage(pool.slots[0]),0.5);assert.equal(pool.usage(pool.slots[1]),0);
});
