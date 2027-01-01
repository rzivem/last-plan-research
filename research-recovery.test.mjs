import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {delayFor,retryTime,recover,cooldown} from './research-recovery.js';
import {chessRequests} from './chesscom-requests.js';
import {newStudy,collect,exportCollection,splitBands} from './research-sample.js';
import {reportsZip} from './research-zip.js';
import {readStudies,processGame,normalize} from './style-study.js';
import {createPool} from './research-pool.js';
import {processQueue} from './research-queue.js';
import {Chess} from './vendor/chess.js';
const options=()=>({signal:new AbortController().signal,show:()=>{},wait:async()=>true});
test('backoff respects Retry-After seconds and HTTP dates, never retries bad inputs or quota',()=>{
 const now=Date.UTC(2026,1,1);
 assert.equal(retryTime('125',now),now+125000);
 assert.equal(retryTime(new Date(now+96000).toUTCString(),now),now+96000);
 assert.equal(retryTime(null,now),now+60000);
 assert.equal(delayFor(Error('Chess.com · HTTP 429'),1,now+60000,now),60000);
 assert.equal(delayFor(Error('HTTP 503'),10),120000);
 assert.equal(delayFor(Error('HTTP 403'),1),null);
 assert.equal(delayFor(Error('Архивы указанных игроков исчерпаны.'),1),null);
 assert.equal(delayFor(new DOMException('storage','QuotaExceededError'),1),null);
 assert.equal(delayFor(Error('Stockfish'),6),null);
});
test('manual pause interrupts a countdown and prevents retries',async()=>{
 const ac=new AbortController();let calls=0;
 const job=recover(async()=>{calls++;throw Error('Network error');},{signal:ac.signal,show:()=>queueMicrotask(()=>ac.abort())});
 await job;assert.equal(calls,1);
 assert.equal(await cooldown(10000,ac.signal,()=>assert.fail()),false);
});
test('Chess.com throttle survives through the next attempt',async t=>{
 const run={requests:0,options:{}};
 const c=chessRequests(()=>run,()=>{},()=>{});
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('',{status:429,headers:{'Retry-After':'90'}})});
 const now=Date.now();
 await assert.rejects(c.request('player/me/games/archives',''),/429/);
 assert.ok(run.retry>=now+90000);
 await assert.rejects(c.request('player/me/games/archives',''),/Лимит/);
 assert.equal(calls,1);
});
test('interrupted collection resumes the same archive, keeps completed games and imports ZIP into style',async()=>{
 const run={...newStudy({names:['alice'],mode:'rapid',clock:'600',cap:2,lo:800,hi:899,count:2,perBand:2,single:false}),collection:[]};
 const seen=[],waits=[];
 async function request(path){
  if(path.endsWith('archives'))return {archives:['/2026/01','/2026/02']};
  seen.push(path);
  if(seen.length===2)throw Error('HTTP 503');
  const id=path.endsWith('01')?1:2;
  return {games:[{url:'https://www.chess.com/game/live/'+id,rated:true,time_class:'rapid',time_control:'600',rules:'chess',end_time:1700000000+id,
   white:{username:'alice',rating:813},black:{username:'bob'+id,rating:820},pgn:'[Result "0-1"]\n\n1. e4 e5 2. Nf3 Nc6 0-1'}]};
 }
 await recover(()=>collect(run,request,async()=>{},()=>{}),{...options(),wait:async ms=>{waits.push(ms);return true;}});
 assert.deepEqual(waits,[3000]);assert.equal(seen[1],seen[2]);assert.equal(new Set(run.collection.map(g=>g.id)).size,2);
 const groups=splitBands(run);
 const zip=await reportsZip([{name:groups[0].fileName,count:2}],()=>exportCollection(groups[0]),'games');
 const restored=await readStudies([new File([zip],'study.zip')]);
 assert.equal(restored.games.length,2);assert.ok(restored.games.every(g=>!g.roots.length));
});
test('style analysis retries failed position with a fresh pool and retains earlier roots',async()=>{
 const g=normalize({players:[{name:'alice'},{name:'bob'}],moves:['e2e4','e7e5','g1f3','b8c6','f1b5','a7a6']});
 let calls=0,attempt=0;const roots=[];
 await recover(async()=>{
  attempt++;
  const pool=createPool(1,()=>true,async fen=>{
   roots.push(fen);if(++calls===2)throw Error('Stockfish');
   const mpv=new Chess(fen).moves({verbose:true}).slice(0,5).map((m,i)=>[m.lan,20-i]);
   return {mpv,depth:18,mpvDepths:mpv.map(()=>18)};
  });
  assert.ok(await processGame(g,pool,()=>true,()=>{}));
 },options());
 assert.equal(attempt,2);assert.equal(roots[1],roots[2]);assert.equal(roots.filter(x=>x===roots[0]).length,1);assert.ok(g.sides);
});
test('error detector queue resumes without rerunning finished games or positions',async()=>{
 const run={reuse:true,frozen:true,options:{count:2},pending:[1,2].map(id=>({id,moves:['e2e4'],savedAnalysis:{whiteCp:[0,1]}}))};
 const games=[],calls=[];
 await recover(()=>processQueue({run,games,active:()=>true,pool:createPool(1,()=>true),save:async()=>{},
  analyze:async w=>{calls.push(w.g.id);if(calls.length===2)throw Error('Поток детектора недоступен');return w.g;},
  complete:async(w,g)=>{run.jobs.splice(run.jobs.indexOf(w),1);games.push(g);}}),options());
 assert.deepEqual(calls,[1,2,2]);assert.deepEqual(games.map(g=>g.id),[1,2]);
});
test('Chess.com UI has unique bindings and no engine or analysis commands',()=>{
 const html=readFileSync('style-study.html','utf8'),js=readFileSync('style-chesscom.js','utf8');
 const ids=[...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(ids.length,new Set(ids).size);
 for(const [,key] of js.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes('cc-'+key),key);
 assert.doesNotMatch(js,/createPool|processGame|processQueue|autoAnalyze|Stockfish/);
});
test('Lichess retries the failed request, keeps the selected player and commits only once',async t=>{
 const {collect,draft,enqueue}=await import('./style-lichess.js');
 const d=draft(1200,1200,1,1);
 enqueue(d,[['alice',null]]);
 const player=name=>({user:{name},rating:1250});
 const row={id:'a1234567',rated:true,variant:'standard',speed:'rapid',createdAt:d.until-1000,
  clock:{initial:600,increment:0},status:'resign',players:{white:player('Alice'),black:player('Bob')},
  moves:'e4 e5 Nf3 Nc6',analysis:[{eval:0},{eval:-1},{eval:2},{mate:-5}]};
 const calls=[],messages=[];let writes=0;
 t.mock.method(globalThis,'fetch',async url=>{
   calls.push(url);
   if(calls.length===1)throw new TypeError('Failed to fetch');
   return new Response(JSON.stringify(row));
 });
 await collect(d,new Set(),new AbortController().signal,async()=>writes++,s=>messages.push(s));
 assert.equal(writes,1);assert.equal(d.games.length,1);assert.equal(calls.length,2);
 assert.equal(calls[0],calls[1]);assert.ok(messages.some(x=>x.includes('автоматический повтор')));
});
