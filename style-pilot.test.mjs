import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Chess} from './vendor/chess.js';
import {collectSources,selectPlayer,executePilot,exportPilot,progress6,resultFor,classifyOptions} from './style-pilot.js';
const moves='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8 d2f1 h7h6'.split(' ');
const games=()=>Array.from({length:40},(_,i)=>{
 const j=i%2,players=[{name:'Ada',rating:1234},{name:'Bob'+i,rating:1210}];
 if(j)players.reverse();
 return {players,targets:[j],moves,date:500-i,clock:'600+0',lichess:{id:'game00'+String(i).padStart(2,'0'),evaluations:moves.map(()=>({eval:0}))}};
});
test('repeated imports deduplicate, names ignore case, cohorts keep chronological halves',()=>{
 const g=games(),a=collectSources([g,g]);
 assert.equal(a.count,40);assert.equal(a.duplicates,40);
 const rows=a.players.get('ada');
 assert.equal(rows[0].g.date,461);assert.equal(rows[19].half,0);assert.equal(rows[20].half,1);
 assert.throws(()=>collectSources([g.slice(1)]));
 g[1].players[0].name='BOB0';assert.throws(()=>collectSources([g]),/Пересечение/);
});
test('random controls use only eligible pre-move positions and prevent duplicate boards',()=>{
 const g=games(),a=selectPlayer(collectSources([g]).players.get('ada'));
 assert.ok(a.length>0&&a.length<=6);
 assert.ok(a.every(t=>t.i>=20&&t.i%2===t.j&&t.sample==='random'));
 assert.equal(new Set(a.map(t=>t.game)).size,a.length);
 assert.deepEqual(selectPlayer(collectSources([g.reverse()]).players.get('ada')),a);
});
test('risk and material searches restore board and only cite legal candidates',()=>{
 const c=new Chess('4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1'),fen=c.fen();
 assert.equal(classifyOptions(c,c._moves()).material,'e4d5');
 assert.equal(c.fen(),fen);
});
const task=()=>({sample:'random',fen:new Chess().fen(),played:'a2a3'});
function answer(depth){
 return {mpv:['e2e4','d2d4','c2c4','g1f3','b1c3'].map((m,i)=>[m,20-i]),mpvDepths:Array(5).fill(depth),depth};
}
test('missing played candidate stays unknown, no mixed depths or illegal moves',()=>{
 const t=task(),v=resultFor(t,answer(13));
 assert.equal(v.status,'outside');assert.equal(v.lossPP,null);
 const r=answer(12);r.mpvDepths[0]=10;assert.throws(()=>resultFor(t,r));
 const bad=answer(13);bad.mpv[0][0]='a1a8';assert.throws(()=>resultFor(t,bad));
});
test('saved shallow passes resume only as retries and retain a stronger first result',async()=>{
 const job={tasks:[task(),{...task(),result:resultFor(task(),answer(14))}]};
 const calls=[];let active=true;
 const pool={pass:async(fens,ids,l,save)=>{
   for(const i of ids){calls.push([i,l.t]);await save(i,answer(l.t===2000?11:10));}
 }};
 await executePilot(job,pool,()=>active,async()=>{active=false;});
 assert.equal(progress6(job).done,1);
 active=true;
 await executePilot(job,pool,()=>active,async()=>{});
 assert.deepEqual(calls,[[0,2000],[0,4000]]);
 assert.equal(job.tasks[0].result.depth,11);assert.equal(job.tasks[0].result.retryDepth,10);
 assert.equal(exportPilot(job).summary.done,2);
});
test('failed save cannot mark a position complete',async()=>{
 const job={tasks:[task()]};
 await assert.rejects(executePilot(job,{pass:async(f,i,l,fn)=>fn(0,answer(15))},()=>true,async()=>{throw Error('quota');}));
 assert.equal(progress6(job).done,0);
});
test('pilot UI bindings are present',()=>{
 const html=readFileSync('style-study.html','utf8');
 for(const [,id] of readFileSync('style-pilot-ui.js','utf8').matchAll(/\$\('(pilot\w+)'\)/g))assert.ok(html.includes('id="'+id+'"'),id);
});
test('portable plans verify the position and ignore imported engine limits',async()=>{
 const {pilotPlan,readPilot}=await import('./style-pilot.js');
 const p=await pilotPlan([games()]);
 const loaded=await readPilot({...p,limits:{d:99,t:10000000}});
 assert.equal(loaded.limits.d,16);assert.equal(loaded.limits.t,2000);
 assert.equal(loaded.tasks.length,p.tasks.length);
 const bad=structuredClone(p);bad.tasks[0].fen+='\nquit';
 await assert.rejects(readPilot(bad));
 bad.tasks[0]=p.tasks[1];await assert.rejects(readPilot(bad));
});
test('pilot UI uses isolated storage and can reopen portable plans',async t=>{
 const {installPilot}=await import('./style-pilot-ui.js');
 const {pilotPlan}=await import('./style-pilot.js');
 const records={plans:new Map(),results:new Map()},nodes=new Map();
 const get=id=>{
   if(!nodes.has(id))nodes.set(id,{options:[],files:[],add(x){this.options.push(x)}});
   return nodes.get(id);
 };
 const req=result=>{const r={result};queueMicrotask(()=>r.onsuccess());return r;};
 const db={transaction:()=>{
   const tx={objectStore:k=>({getAllKeys:()=>req([...records[k].keys()]),getAll:()=>req([...records[k].values()]),
     get:id=>req(structuredClone(records[k].get(id))),put:(v,id)=>{records[k].set(id,structuredClone(v));queueMicrotask(()=>tx.oncomplete());}})};
   return tx;
 }};
 globalThis.document={addEventListener(){}};
 globalThis.Option=class{constructor(label,id){this.value=id;}};
 globalThis.indexedDB={open:()=>req(db)};
 globalThis.IDBKeyRange={bound:()=>null};
 t.after(()=>{for(const k of ['document','Option','indexedDB','IDBKeyRange'])delete globalThis[k];});
 let ui;
 const task=async f=>{ui.lock(true);try{await f()}finally{ui.lock(false)}};
 ui=installPilot(get,task,()=>({games:[]}));
 await ui.init();ui.lock(false);
 const plan=await pilotPlan([games()]);
 get('pilotFiles').files=[new File([JSON.stringify(plan)],'plan.json')];
 await get('pilotPlan').onclick();
 assert.equal(records.plans.size,1);
 assert.equal(get('pilotStart').disabled,false);
 await get('pilotHistory').onchange();
 assert.ok(get('pilotStats').textContent.includes('40 партий'));
 assert.equal(get('pilotBar').max,plan.tasks.length);
 assert.equal(get('pilotBar').value,0);
});
