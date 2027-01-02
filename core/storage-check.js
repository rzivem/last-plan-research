import {Chess} from '../vendor/chess.js';
import {saveRecord} from './save-record.js';
import {upgradeHistory} from '../research-history.js?v=2';
import {beginCollection,recordSelected,attachCollection} from './pass-records.js';
import {readContinuations} from './read-continuations.js';

const request=r=>new Promise((resolve,reject)=>{
 r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
const size=x=>new TextEncoder().encode(JSON.stringify(x)).length;
function assert(ok,label){if(!ok)throw Error(label)}
function sample(){
 const moves='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8 d2f1 e7f8 f1g3 g7g6 c1g5 h7h6 g5e3 f8g7'.split(' ');
 const b=new Chess(),a={v:4,whiteCp:[],best:[],mpv:[],depth:[],pv:[],engineBest:[],mpvDepths:[]};
 for(let i=0;i<=moves.length;i++){
  const mpv=b.moves({verbose:true}).slice(0,5).map((m,k)=>[m.lan,20-k]);
  a.mpv.push(mpv);a.best.push(mpv[0][0]);a.whiteCp.push(i%2?-20:20);
  a.depth.push(12);a.mpvDepths.push(mpv.map(()=>12));a.engineBest.push(mpv[0][0]);
  const c=new Chess(b.fen()),line=[mpv[0][0]];c.move(line[0]);
  while(line.length<6){const u=c.moves({verbose:true})[0]?.lan;if(!u)break;c.move(u);line.push(u)}
  a.pv.push(line);
  if(i<moves.length)b.move(moves[i]);
 }
 const lines=a.mpv[0].map(([u])=>{
  const c=new Chess();c.move(u);const line=[u];
  while(line.length<6){const next=c.moves({verbose:true})[0].lan;c.move(next);line.push(next)}
  return line;
 });
 return {moves,a,lines};
}
export function pair(){
 const {moves,a,lines}=sample(),base={moves,analysis:a},extra=structuredClone(base);
 const w={g:extra,a:{whiteCp:[]}};beginCollection(w,{thematic:[0]});
 recordSelected(w,new Chess().fen(),0,{best:a.best[0],engineBest:a.best[0],depth:12,mpv:a.mpv[0],mpvDepths:a.mpvDepths[0],cp:20},{d:12,t:200},false,lines);
 attachCollection(w,extra);
 assert(readContinuations(extra,extra.analysis)?.records[0]?.complete6,'Missing full panel');
 return [base,extra];
}
export async function verify(){
 const name='lp-check-'+crypto.randomUUID();
 async function open(){
  const r=indexedDB.open(name,2);
  r.onupgradeneeded=()=>{
   r.result.createObjectStore('runs',{keyPath:'id'});
   r.result.createObjectStore('games',{keyPath:['study','id']}).createIndex('study','study');
   upgradeHistory(r.result,r.transaction);
  };
  return request(r);
 }
 const inputs=pair(),times=[[],[]],expected=new Map();
 let db=await open();
 try{
  for(let i=0;i<41;i++)for(const mode of i%2?[1,0]:[0,1]){
   const game={id:String(i),...inputs[mode]},run={id:'case'+mode,jobs:[{g:game}]};
   const t=performance.now();
   await saveRecord(db,run,game,false,run.jobs[0]);
   times[mode].push(performance.now()-t);
   expected.set(run.id+'/'+game.id,JSON.stringify(game));
  }
  await new Promise((ok,no)=>{
   const tx=db.transaction(['games','runs'],'readwrite');
   tx.onabort=ok;tx.oncomplete=()=>no(Error('Abort failed'));
   tx.objectStore('games').put({study:'case1',id:'0',data:null});
   tx.objectStore('runs').clear();tx.abort();
  });
  db.close();db=await open();
  const games=await request(db.transaction('games').objectStore('games').getAll());
  const runs=await request(db.transaction('runs').objectStore('runs').getAll());
  assert(runs.length===2&&runs.every(r=>!r.jobs.length),'Interrupted checkpoint');
  let full=0;
  for(const {study,id,data} of games){
   const key=study+'/'+id;assert(expected.get(key)===JSON.stringify(data),'Data mismatch '+key);expected.delete(key);
   full+=readContinuations(data,data.analysis)?.records.filter(r=>r.complete6).length??0;
  }
  assert(!expected.size&&full===41,'Incomplete coverage');
  return {status:'PASS',records:games.length,fullPanelsBefore:41,fullPanelsAfter:full,abortPreserved:true,
   sizes:inputs.map(x=>size(x.analysis)),writeMs:times.map(t=>{t.sort((a,b)=>a-b);return {median:t[20],p95:t[38]}})};
 }finally{db.close();await request(indexedDB.deleteDatabase(name))}
}
