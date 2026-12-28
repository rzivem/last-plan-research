import test from 'node:test';
import assert from 'node:assert/strict';
import {createPool,speeds} from './research-pool.js';
import {evaluate,stopEngine} from './research-engine.js?v=5';
import {Chess} from './vendor/chess.js';

const wait=ms=>new Promise(r=>setTimeout(r,ms));
const limits={d:10,t:120},ids=Array.from({length:18},(_,i)=>i);
test('all loads preserve order during asynchronous saves and cache only matching FEN and limits',async()=>{
 for(const speed of speeds){
  let active=0,peak=0,calls=0;
  const pool=createPool(speed,()=>true,async fen=>{
   calls++;peak=Math.max(peak,++active);
   await wait(fen===0?10:1);active--;return {cp:fen,ms:1};
  });
  const result=[];
  await pool.pass(ids,ids,limits,async(i,r)=>{await wait(1);assert.equal(r.cp,i);result.push(i);});
  assert.equal(peak,Math.ceil(speed));assert.deepEqual(result,ids);
  await pool.pass(ids,[2,5,7],limits,(_,r)=>assert.equal(r.ms,0));
  assert.equal(pool.stats.hits,3);
  await pool.pass(ids,[2,5,7],{...limits,d:14},()=>{});
  assert.equal(calls,ids.length+3);
 }
});
test('failed helper retires, failed primary never commits a gap',async()=>{
 const closed=[],got=[];
 const pool=createPool(2,()=>true,async(f,l,k)=>{
  if(k)throw Error('helper');return {cp:f};
 },k=>closed.push(k));
 await pool.pass(ids,ids,limits,(i,r)=>got.push(r.cp));
 assert.deepEqual(closed,[1]);assert.deepEqual(got,ids);
 const broken=createPool(3,()=>true,async(f,l,k)=>{
  if(!k)throw Error('primary');return {cp:f};
 });
 await assert.rejects(broken.pass(ids,ids,limits,()=>assert.fail()),/primary/);
});
test('pause during save leaves a contiguous prefix and supports resuming at a lower load',async()=>{
 const out=[];let active=true;
 const job=async f=>({cp:f});
 await createPool(5,()=>active,job).pass(ids,ids,limits,async i=>{
  out.push(i);if(i===4)active=false;await wait(1);
 });
 assert.deepEqual(out,ids.slice(0,5));
 await createPool(1,()=>true,job).pass(ids,ids.slice(out.length),limits,i=>out.push(i));
 assert.deepEqual(out,ids);
});
test('pause cancels five cold workers without waiting for their startup timeouts',async()=>{
 const old=globalThis.Worker;let stopped=0;
 globalThis.Worker=class{postMessage(){} terminate(){stopped++;}};
 try{
  const jobs=ids.slice(0,5).map(i=>evaluate(new Chess().fen(),limits,i));
  await wait(1);stopEngine();
  assert.deepEqual(await Promise.all(jobs),Array(5).fill(null));assert.equal(stopped,5);
 }finally{globalThis.Worker=old;}
});
