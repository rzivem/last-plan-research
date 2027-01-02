import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from '../vendor/chess.js';
import {processQueue} from '../research-queue.js';
import {createPool} from '../research-pool.js';
import {beginCollection,persistOptional} from './pass-records.js';

function setup(extended=true){
 const moves='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8 d2f1 e7f8 f1g3 g7g6 c1g5 h7h6 g5e3 f8g7'.split(' ');
 const run={pending:[{moves,id:'one'}],frozen:true,options:{count:1,limits:{d:12,t:200},
  continuations:extended?{rate:0,thematic:[0,1]}:null}};
 let calls=0;
 const pool=createPool(2,()=>true,async(fen,limits)=>{
  calls++;
  const board=new Chess(fen),mpv=board.moves({verbose:true}).slice(0,5).map((m,i)=>[m.lan,10-i]);
  const best=mpv[0][0];
  if(fen===new Chess().fen())await new Promise(r=>setTimeout(r,10));
  limits.onLines?.(mpv.map(([u])=>[u]));
  return {best,engineBest:best,mpv,mpvDepths:mpv.map(()=>12),cp:10,depth:12,pv:[best]};
 });
 const games=[];
 return {run,pool,games,active:()=>true,count:()=>calls,save:async()=>{},
  analyze:async w=>({...w.g,analysis:structuredClone(w.a)}),
  complete:async(w,g)=>{run.jobs.splice(run.jobs.indexOf(w),1);games.push(g)}};
}
test('out-of-order workers, identical searches and immutable baseline',async()=>{
 const x=setup(),y=setup(false);await processQueue(x);await processQueue(y);
 assert.equal(x.count(),y.count());assert.equal(x.count(),33);
 const {continuations:c,...base}=x.games[0].analysis;
 assert.deepEqual(base,y.games[0].analysis);
 assert.ok(c.records.length>0);assert.equal(c.records[0].passId,'base/0');
 assert.equal(c.records[0].lines[0][0],base.best[0]);
 assert.ok(JSON.stringify(x.games[0].analysis).length<=JSON.stringify(base).length*1.2);
});
test('quota abort retries the base only, with no second search',async()=>{
 const x=setup(),complete=x.complete;let calls=0;
 x.complete=async(w,g)=>{
  if(++calls===1){assert.ok(g.analysis.continuations);throw new DOMException('full','QuotaExceededError')}
  assert.ok(!g.analysis.continuations);await complete(w,g);
 };
 await processQueue(x);assert.equal(calls,2);assert.equal(x.games.length,1);assert.equal(x.count(),33);
});
test('checkpoint preserves selection, ordinary errors do not retry',async()=>{
 const w={a:{whiteCp:[]},g:{moves:['e2e4']}};
 beginCollection(w,{random:()=>0,rate:.5});
 const restored=structuredClone(w);
 beginCollection(restored,{random:()=>{throw Error('redrawn')}});
 assert.deepEqual(restored.collection05.random,[0,1]);
 let tries=0;
 await assert.rejects(persistOptional({jobs:[w]},null,async()=>{tries++;throw Error('interrupted')}),/interrupted/);
 assert.equal(tries,1);assert.deepEqual(w,restored);
});
test('reuse never backfills an old record',async()=>{
 const x=setup();x.run.reuse=true;
 x.run.pending[0].savedAnalysis={whiteCp:[0]};
 await processQueue(x);assert.equal(x.count(),0);assert.deepEqual(x.games[0].analysis,{whiteCp:[0]});
});
test('a short record stays within the cap even if no complete panel fits',async()=>{
 const x=setup();x.run.pending[0].moves.length=8;await processQueue(x);
 const a=x.games[0].analysis,{continuations,...base}=a;
 assert.equal(continuations?.records.length??0,0);
 assert.ok(JSON.stringify(a).length<=JSON.stringify(base).length*1.2);
});
test('UCI parser returns alternatives from the last complete iteration only',async()=>{
 const {evaluate,retire}=await import('../research-engine.js');
 const prev=globalThis.Worker;
 let calls=0,lines;
 globalThis.Worker=class {
  terminate(){}
  postMessage(x){
   const send=data=>this.onmessage({data});
   if(x==='isready')send('readyok');
   if(x.startsWith('go ')){
    calls++;
    ['e2e4','d2d4','c2c4','g1f3','b1c3'].forEach((u,i)=>send('info depth 12 multipv '+(i+1)+' score cp '+(20-i)+' pv '+u+' e7e5'));
    send('info depth 13 multipv 1 score cp 35 pv d2d4 d7d5');
    send('bestmove e2e4');
   }
  }
 };
 try{
  const result=await evaluate(new Chess().fen(),{d:13,t:100,onLines:x=>{lines=x}},91);
  assert.equal(calls,1);assert.equal(result.depth,12);
  assert.deepEqual(lines.map(x=>x[0]),result.mpv.map(x=>x[0]));
  assert.equal(result.lines,undefined);
 }finally{retire(91);globalThis.Worker=prev}
});
test('a quota error never discards imported evidence',async()=>{
 const x=setup();x.run.reuse=true;
 x.run.pending[0].savedAnalysis={whiteCp:[0],continuations:{records:[{passId:'saved'}]}};
 let calls=0;
 x.complete=async()=>{calls++;throw new DOMException('full','QuotaExceededError')};
 await assert.rejects(processQueue(x),{name:'QuotaExceededError'});
 assert.equal(calls,1);
 assert.equal(x.run.jobs[0].a.continuations.records[0].passId,'saved');
});
