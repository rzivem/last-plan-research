import test from 'node:test';
import assert from 'node:assert/strict';
import {eligible,pickGames,parseGame,emptyAnalysis,appendScore,replay,finishGame,summary} from './research-core.js';
const o={lo:700,hi:999,mode:'rapid',clock:'600',cap:1};
const raw={url:'https://www.chess.com/game/live/123',rated:true,rules:'chess',end_time:123,time_control:'600',time_class:'rapid',
 white:{username:'testA',rating:700},black:{username:'testB',rating:999},pgn:'[Result "0-1"]\n\n1. e4 e5 2. Qh5 Nf6 3. a3 Nc6 0-1'};
test('research sample filters both sides, format, duplicates and player cap',()=>{
 assert.ok(eligible(raw,o));
 for(const change of [{white:{...raw.white,rating:699}},{black:{...raw.black,rating:1000}},{rules:'atomic'},{rated:false},{time_control:'900+10'},{time_class:'blitz'}])assert.ok(!eligible({...raw,...change},o));
 assert.equal(pickGames([raw,raw,{...raw,url:raw.url+'4'}],o,new Set(),{},5).length,1);
 assert.equal(pickGames([raw],o,new Set(['live-123']),{},1).length,0);
 assert.equal(pickGames([raw],o,new Set(),{testb:1},1).length,0);
});
test('research requires full scores and analyzes both colors',async()=>{
 const g=parseGame(raw),a=emptyAnalysis(),f=replay(g);
 assert.throws(()=>appendScore(a,{cp:null},0));
 await assert.rejects(finishGame(g,a,f,null));
 const best=['e2e4','e7e5','d1h5','g8f6','h5e5','f6h5','h5e5'];
 [0,0,0,0,0,900,0].forEach((cp,i)=>appendScore(a,{cp,best:best[i],mpv:[[best[i],cp]]},i));
 const r=await finishGame(g,a,f,null);
 assert.equal(r.analysis.cls[4],'blunder');
 assert.ok(r.analysis.acc.w<100);
 assert.equal(r.events.length,6);
 assert.equal(summary([r]).weaknesses.analyzedGames,2);
 assert.ok(summary([r]).weaknesses.errors>0);
});
import {newStudy,sample} from './research-sample.js';
test('automatic sampler survives interruption and resumes the same player',async()=>{
 const run=newStudy({...o,names:[],count:1});
 const call=async path=>path.endsWith('archives')?{archives:['https://api.chess.com/pub/player/testa/games/2026/01']}:path.endsWith('players')?{players:['testA']}:{games:[raw]};
 await assert.rejects(sample(run,[],p=>p.endsWith('01')?Promise.reject(Error('paused')):call(p),async()=>{}));
 assert.equal(run.player.name,'testa');
 await sample(run,[],call,async()=>{});
 assert.equal(run.pending[0].id,'live-123');
 assert.equal(run.archives,1);
});
test('manual sample never expands to other accounts',async()=>{
 const run=newStudy({...o,names:['testa'],count:5});
 await assert.rejects(sample(run,[],async p=>{assert.ok(p.startsWith('player/testa/'));return {};},async()=>{}),/исчерпаны/);
});

import {spaced} from './research-sample.js';
import {deepTargets} from './research-engine.js';
import {replaceScore,repeats,exportStudy} from './research-core.js';
const single={...o,single:true,hours:24,names:[],count:3};
const row=(n,hours,black=false)=>({...raw,url:raw.url+n,end_time:1700000000+hours*3600,
  white:black?{username:'opponent',rating:1400}:raw.white,black:black?raw.white:{username:'other',rating:1500}});
test('single player: opposite colors, inclusive time gap across months and no duplicates',()=>{
 const a=spaced([row(1,48),row(1,48),row(2,47),row(3,24,true)],single,'testa');
 const b=spaced([row(4,1),row(5,0),{...raw,end_time:1700000000,white:{username:'stranger',rating:800}}],single,'testa',a);
 assert.deepEqual(b.map(g=>g.id),['live-1231','live-1233','live-1235']);
 assert.equal(spaced([row(1,0)],single,'other').length,0);
});
test('random single player can resume across calendar months without replacing target',async()=>{
 let run=newStudy(single);
 const request=async p=>p.endsWith('players')?{players:['testa']}:p.endsWith('archives')?{archives:['a/2025/01','a/2025/02']}:p.endsWith('02')?{games:[row(1,48),row(2,24,true)]}:{games:[row(3,0)]};
 await assert.rejects(sample(run,[],p=>p.endsWith('01')?Promise.reject(Error('pause')):request(p),async()=>{}));
 run=JSON.parse(JSON.stringify(run));
 await sample(run,[],request,async()=>{});
 assert.equal(run.target,'testa');assert.equal(run.available,3);
 assert.deepEqual(run.pending.map(g=>g.id),['live-1231','live-1232','live-1233']);
 run.pending=[];
 await assert.rejects(sample(run,[],request,async()=>{}),/закончились/);
});
test('repeated causes must occur in distinct games and exclude unknown',()=>{
 const r={gameId:'x',errors:[{cause:'fork',ply:2},{cause:'fork',ply:4},{cause:'unknown',ply:6}]};
 assert.deepEqual(repeats([r]),[]);
 const hits=repeats([r,{...r,gameId:'y'}]);
 assert.equal(hits.length,1);assert.equal(hits[0].games,2);
});
test('summary and JSON isolate target and preserve both raw colors',async()=>{
 const g=parseGame(row(1,0,true)),a=emptyAnalysis();
 const best=['e2e4','e7e5','d1h5','g8f6','h5e5','f6h5','h5e5'];
 [0,0,0,0,0,900,0].forEach((cp,i)=>appendScore(a,{cp,best:best[i],mpv:[[best[i],cp]]},i));
 const r=await finishGame(g,a,replay(g),null);
 const data=exportStudy({...newStudy(single),target:'testa'},[r]);
 assert.equal(data.summary.accuracy,r.analysis.acc.b);
 assert.equal(data.summary.weaknesses.analyzedGames,1);
 assert.equal(data.summary.weaknesses.errors,r.sides[1].weaknesses.errors.length);
 assert.equal(data.games[0].sides.length,2);
 assert.equal(Object.values(data.summary.grades).reduce((a,b)=>a+b,0),3);
});
test('smart pass checks both sides of losses, no duplicate or terminal evaluations',()=>{
 const a=emptyAnalysis(),moves=['e2e4','e7e5','d1h5','g8f6'];
 const best=['e2e4','e7e5','g1f3','b8c6',null];
 [0,0,0,500,0].forEach((cp,i)=>appendScore(a,{cp,best:best[i],mpv:i===4?[]:[[best[i],cp]],terminal:i===4},i));
 assert.deepEqual(deepTargets(moves,a),[2,3]);
 replaceScore(a,{cp:250,best:'b8c6',mpv:[['b8c6',250]],depth:13},3);
 assert.equal(a.whiteCp[3],-250);assert.equal(a.depth[3],13);
 assert.deepEqual(a.refined,[3]);
 assert.throws(()=>replaceScore(a,{cp:null},3));assert.equal(a.whiteCp[3],-250);
 assert.deepEqual(deepTargets(moves.slice(0,2),a),[]);
});

import {opponentSummary,ratingBand} from './research-core.js';
test('opponents are separated by their own ratings and exact clock, across both colors',()=>{
 const fake=(id,targetIndex,rating,clock,mode,name='same')=>{
   const players=[{name,rating},{name:'testa',rating:800}];
   if(targetIndex===0)players.reverse();
   const side=i=>({result:i===targetIndex?'w':'l',weaknesses:{version:1,gameId:id,decisions:1,counts:{},errors:[]}});
   return {id,date:1000,players,clock,mode,moves:['a','b'],events:[['white-event'],['black-event']],analysis:{acc:{w:60,b:90},cls:['mistake','best']},sides:[side(0),side(1)]};
 };
 const games=[fake('a',0,699,'600','rapid'),fake('b',1,700,'600+0','rapid'),
   fake('c',1,700,'600','rapid'),fake('d',0,700,'900+10','rapid','another')];
 const target=summary(games,'testa'),o=opponentSummary(games,'testa');
 assert.equal(target.players,1);assert.equal(target.results.w,4);assert.equal(o.games,4);
 assert.equal(o.players,2);assert.equal(o.results.l,4);
 assert.equal(o.weaknesses.analyzedGames,4);assert.equal(o.accuracy,75);
 assert.deepEqual(o.motifs,{'black-event':2,'white-event':2});
 assert.deepEqual(o.cohorts.map(c=>[c.lo,c.clock,c.games,c.players]),[[400,'600',1,1],[700,'600',2,1],[700,'900+10',1,1]]);
 assert.deepEqual(o.cohorts[1].gameIds,['b','c']);assert.equal(o.cohorts[1].accuracy,60);
 assert.deepEqual([ratingBand(399),ratingBand(400),ratingBand(2499),ratingBand(2500)],[[0,399],[400,699],[2200,2499],[2500,null]]);
 assert.equal(opponentSummary(games,null),null);
 assert.equal(exportStudy({...newStudy(single),target:'testa'},games).opponents.cohorts.length,3);
 assert.throws(()=>opponentSummary(games,'absent'));
});
