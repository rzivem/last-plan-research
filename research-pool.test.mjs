import test from 'node:test';
import assert from 'node:assert/strict';
import {createPool,speeds} from './research-pool.js';
import {evaluate,stopEngine} from './research-engine.js?v=6';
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

import {speedMeter} from './research-speed.js';
test('relative rate measures two simultaneous completions against a single-worker reference',()=>{
 let time=0;
 const m=speedMeter(2,()=>time);
 assert.equal(m.calibrationSize(limits),10);
 m.begin(limits,true);
 // Cold startup must not pollute the reference.
 time+=5000;m.fresh();
 for(let i=0;i<9;i++){time+=100;m.fresh();}
 m.end();
 assert.equal(m.calibrationSize(limits),0);
 time+=60000; // archive lookup / detector / pause between passes
 m.begin(limits,false);
 for(let i=0;i<4;i++){time+=100;m.fresh();m.fresh();}
 m.end();
 assert.equal(m.reading.factor,2);
 assert.equal(m.reading.rate,20);
 const deep={d:14,t:1000};
 assert.equal(m.calibrationSize(deep),10);
 m.begin(deep,true);
 for(let i=0;i<10;i++){time+=1000;m.fresh();}
 m.end();
 m.begin(deep,false);
 time+=1000;m.fresh();m.fresh();m.end();
 assert.equal(m.reading.factor,2);
 assert.equal(m.reading.rate,2);
});
test('single-worker mode is always one, and empty cached passes do not create a rate',()=>{
 let time=0;
 const m=speedMeter(1,()=>time);
 assert.equal(m.calibrationSize(limits),0);
 m.begin(limits,false);time+=100;m.end();
 assert.equal(m.reading,null);
 m.begin(limits,false);time+=50;m.fresh();time+=50;m.fresh();m.end();
 assert.equal(m.reading.factor,1);
 assert.equal(m.reading.rate,20);
});
test('calibration reuses actual evaluations and updates after the reference ages',async()=>{
 let time=0,calls=0;
 const pool=createPool(5,()=>true,async i=>{calls++;time+=20;return {cp:i};},()=>{},()=>time);
 const list=Array.from({length:36},(_,i)=>i);
 const got=[];
 await pool.pass(list,list,limits,(i,r)=>{assert.equal(i,r.cp);got.push(i);});
 assert.deepEqual(got,list);
 assert.equal(calls,list.length);
 assert.ok(Number.isFinite(pool.rate.factor));
 const first=pool.rate;
 await pool.pass(list,list,limits,()=>{});
 assert.equal(calls,list.length);
 assert.equal(pool.rate.factor,first.factor);
 assert.equal(pool.stats.hits,list.length);
 let t=0;
 const m=speedMeter(2,()=>t);
 m.begin(limits,true);for(let i=0;i<10;i++){t+=100;m.fresh();}
 m.end();
 m.begin(limits,false);for(let i=0;i<240;i++){t+=50;m.fresh();}
 m.end();assert.equal(m.calibrationSize(limits),8);
});
