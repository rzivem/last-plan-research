import test from 'node:test';
import assert from 'node:assert/strict';
import {chain,archiveMonths,validateWindow,splitSeries} from './research-series.js';
import {sample,newStudy,collect,exportCollection,importCollection} from './research-sample.js';
import {calibrate,liveMeter} from './research-reference.js';
import {Chess} from './vendor/chess.js';
const end=Date.UTC(2026,11,28),hr=3600000;
const opts={lo:600,hi:1299,mode:'rapid',clock:'600',single:true,hours:24,maxHours:168,days:60,each:20,people:5,cohort:true,count:700,clockLabel:'10+0'};
function raw(name,rating,id,ago){
 return {url:'https://www.chess.com/game/live/'+id,rated:true,rules:'chess',end_time:(end-ago*hr)/1000,time_control:'600',time_class:'rapid',
 white:{username:name,rating},black:{username:'opponent',rating:1940},pgn:'[Result "0-1"]\n\n1. e4 e5 2. Qh5 Nf6 3. a3 Nc6 0-1'};
}
test('UTC lookback crosses year, interval boundaries and bridge over a greedy dead end',()=>{
 assert.deepEqual(archiveMonths(Date.UTC(2026,0,3),7),['2026/01','2025/12']);
 assert.throws(()=>validateWindow({...opts,days:7}),/19/);
 assert.throws(()=>validateWindow({...opts,maxHours:23}),/интервал/);
 const pick=(ts,max=168)=>chain(ts.map(t=>({end_time:t*3600})),{...opts,each:3,maxHours:max}).map(x=>x.end_time/3600);
 assert.deepEqual(pick([0,24,192]),[192,24,0]);
 assert.deepEqual(pick([0,24,193]),[]);
 assert.deepEqual(pick([0,30,45,70],40),[70,30,0]);
});
test('35 disjoint complete player series, automatic restart and 700 games, separate reimportable files',async()=>{
 const names=Array.from({length:35},(_,i)=>'player'+i);
 let run={...newStudy({...opts,names}),started:end,collection:[]};
 const req=async path=>{
   const name=path.split('/')[1],i=+name.slice(6),rating=600+100*Math.floor(i/5);
   return {games:Array.from({length:20},(_,j)=>raw(name,rating+j,i*100+j,24*j))};
 };
 let interrupted=false;
 await assert.rejects(collect(run,req,async()=>{},()=>{if(run.collection.length===60&&!interrupted){interrupted=true;throw Error('pause');}}),/pause/);
 run=structuredClone(run);await collect(run,req,async()=>{},()=>{});
 assert.equal(run.collection.length,700);assert.equal(new Set(run.collection.map(g=>g.id)).size,700);
 const groups=splitSeries(run);
 assert.equal(groups.length,35);assert.equal(new Set(groups.map(g=>g.target)).size,35);
 for(let lo=600;lo<=1200;lo+=100)assert.equal(groups.filter(g=>g.options.lo===lo).length,5);
 for(const group of groups){
   const out=exportCollection(group);
   assert.equal(out.sample.purpose,'personal-guidance');assert.equal(out.sample.series.ratingChange,-19);
   assert.equal(out.sample.series.meanGapHours,24);assert.equal(out.sample.series.playingDaysUTC,20);
   assert.equal(importCollection(out).target,group.target);
 }
 assert.equal(exportCollection({options:{},collection:[]}).sample.purpose,'rating-reference');
});
test('sparse accounts, last year and previously reserved games cannot fill a series',async()=>{
 const run={...newStudy({...opts,each:3,count:3,cohort:false,names:['testa']}),started:end};
 const rows=[raw('testa',800,1,1),raw('testa',800,2,25),raw('testa',800,3,49),raw('testa',800,4,9000)];
 await assert.rejects(sample(run,[],async()=>({games:rows}),async()=>{},{seen:async()=>new Set(['live-3'])}),/полных/);
 assert.equal(run.pending.length,0);
});
test('a concurrent reservation never produces an incomplete series',async()=>{
 const run={...newStudy({...opts,each:3,count:3,cohort:false,names:['testa']}),started:end};
 const history={seen:async()=>new Set(),claim:async(r,c,patch)=>Object.assign(r,patch(c.slice(1)))};
 await assert.rejects(sample(run,[],async()=>({games:[1,2,3].map(i=>raw('testa',800,i,i*24))}),async()=>{},history),/полных/);
 assert.equal(run.series.length,0);
});
test('fixed reference survives reload, ignores cold start and keeps quick and deep costs separate',async()=>{
 const stored=new Map(),storage={getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)};
 const configs=[{d:10,t:120},{d:14,t:1000}];
 let time=0,calls=0;
 const measure=async(f,l)=>{assert.ok(!new Chess(f).isGameOver());time+=calls++?l.t:10000;return {cp:0};};
 for(let i=0;i<2;i++){
   const refs=new Map();
   await calibrate(configs,measure,()=>time,()=>true,()=>{},refs,storage);
   assert.equal(calls,25);
   const tick=liveMeter(refs,5);
   let r;
   for(let j=1;j<=100;j++)r=tick(configs[0],j*60);
   assert.equal(r.factor,2);assert.equal(r.current,2);
   r=tick(configs[1],6500);assert.equal(r.factor,2);
 }
});
test('random search skips inactive archives and selects another player without checking old months',async()=>{
 const run={...newStudy({...opts,each:3,count:3,cohort:false,names:[]}),started:end};
 run.queue=['inactive','active'];
 const calls=[];
 await sample(run,[],async path=>{
   calls.push(path);
   if(path.endsWith('archives'))return {archives:['url/2025/03',...(path.includes('/active/')?['url/2026/12']:[])]};
   assert.equal(path,'player/active/games/2026/12');
   return {games:[0,1,2].map(n=>raw('active',750,n,n*24))};
 },async()=>{});
 assert.equal(run.target,'active');assert.equal(calls.length,3);
});
test('direct cohort analysis fetches the next series, groups finished games by ID and excludes partial files',async()=>{
 const {processQueue}=await import('./research-queue.js');
 const {createPool}=await import('./research-pool.js');
 const run={...newStudy({...opts,each:3,people:1,hi:799,count:6,names:['usera','userb']}),started:end};
 const games=[],pool=createPool(2,()=>true,async fen=>{
  const best=new Chess(fen).moves({verbose:true})[0].lan;
  return {best,cp:10,mpv:[[best,10]]};
 });
 run.options.limits={d:10,t:120};
 const request=async path=>{
   const name=path.split('/')[1],rating=name==='usera'?650:750;
   return {games:[0,1,2].map(n=>raw(name,rating,rating+n,n*24))};
 };
 await processQueue({run,games,pool,active:()=>true,fill:list=>sample(run,list,request,async()=>{}),save:async()=>{},
   complete:async(w,g)=>{run.jobs.splice(run.jobs.indexOf(w),1);games.push(g);},
   analyze:async w=>w.g});
 assert.equal(games.length,6);
 assert.equal(splitSeries(run,games.slice(0,2)).length,0);
 const parts=splitSeries(run,games.reverse());
 assert.equal(parts.length,2);
 for(const p of parts)assert.ok(p.collection.every(g=>g.players[0].name===p.target));
});
