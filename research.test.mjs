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
 assert.equal(data.schema,"last-plan.research.v11");
 assert.equal(data.summary.realization.total.objectiveWeight,data.summary.weaknesses.totalWeight);
 assert.equal(data.opponents.realization.total.errors,data.opponents.weaknesses.errors);
 assert.ok(data.games[0].sides.flatMap(s=>s.weaknesses.errors).every(e=>e.realization));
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
 assert.deepEqual(o.cohorts.map(c=>[c.lo,c.clock,c.games,c.players]),[[600,'600',1,1],[700,'600',2,1],[700,'900+10',1,1]]);
 assert.deepEqual(o.cohorts[1].gameIds,['b','c']);assert.equal(o.cohorts[1].accuracy,60);
 assert.deepEqual([ratingBand(399),ratingBand(400),ratingBand(2499),ratingBand(2500)],[[300,399],[400,499],[2400,2499],[2500,2599]]);
 assert.equal(opponentSummary(games,null),null);
 assert.equal(exportStudy({...newStudy(single),target:'testa'},games).opponents.cohorts.length,3);
 assert.throws(()=>opponentSummary(games,'absent'));
});

import {Chess} from './vendor/chess.js';
import {summarizeWeaknesses,assessPosition} from './weaknesses.js';
import {principalLine,evaluate,releaseEngine} from './research-engine.js';
import {variation} from './research-tactics.js';
function decision(history,played,best,reply,cp,after){
 const c=new Chess();let previous;
 for(const san of history.split(' '))previous=c.move(san);
 return assessPosition({previous,fen:c.fen(),ply:history.split(' ').length,played,best,reply,cp,after,lines:[[best,cp]]});
}
test('intermediate check before recapture and the decision allowing it',()=>{
 const h='e4 e5 Bc4 Nc6 d3 Nf6 Nc3 Bc5 Nf3 O-O Bg5 Na5 Nd5 Be7 Bb3';
 assert.equal(decision(h,'a5b3','f6d5','d5e7',425,-7).cause,'allowedIntermezzo');
 assert.equal(decision(h+' Nxb3','a2b3','d5e7','f6d5',7,-566).cause,'earlyRecapture');
});
test('queen countercheck works against all four evasions',()=>{
 const h='e4 e5 Nf3 Nc6 Nc3 Bc5 Bc4 d6 d3 Nd4 Nxd4 exd4 Qf3 Nf6 Nd5';
 const x=decision(h,'c8g4','f6d5','d5f6',-11,-715);
 assert.equal(x.cause,'allowedIntermezzo');assert.equal(x.detail.defenses,4);
 assert.equal(decision(h+' Bg4','f3g3','d5f6','d8d7',715,273).cause,'missedIntermezzo');
});
test('restricted queen is not declared trapped, and episodes preserve original weights',()=>{
 const h='e4 e5 Bc4 Nf6 d4 exd4 Qxd4 Nc6 Qe3 Be7 Bd2 O-O Nc3 d6 Nge2 Ne5 Bb3 Nfg4 Qg3';
 const r=decision(h,'c7c6','e7h4','h2h4',569,-15);
 assert.equal(r.cause,'missedRestriction');assert.equal(r.detail.safe.length,2);
 const s=summarizeWeaknesses([{version:2,gameId:'test',color:'black',counts:{},decisions:4,
  errors:[r,{...r,ply:r.ply+2},{...r,ply:r.ply+6}]}]);
 assert.equal(s.episodes,2);assert.equal(s.errors,3);assert.equal(s.totalWeight,3*r.weight);
 assert.equal(s.recurring[0].plies.length,2);
});
test('bishop has no safe retreat, same position with no loss gets no weight',()=>{
 const h='Nf3 c5 Nc3 d5 e3 Bg4 h3 Bh5 Be2 Nf6 b3';
 assert.equal(decision(h,'g7g6','b8c6','g2g4',23,-341).cause,'allowedTrap');
 assert.equal(decision(h,'g7g6','b8c6','g2g4',23,20).weight,0);
});
test('v1 generic ending is counted as unresolved, original record retained',()=>{
 const old={version:1,decisions:1,counts:{},errors:[{phase:'end',cause:'endError',weight:2,loss:17,allocations:[{cause:'endError',group:'ending',fraction:1}]}]};
 const s=summarizeWeaknesses([old]);
 assert.equal(s.groups.unknown.weight,2);assert.equal(s.groups.ending.errors,0);
 assert.equal(s.unresolvedByPhase.end.unresolved,1);assert.equal(old.errors[0].cause,'endError');
});
test('UCI parsing preserves the legal best PV, independent from other variants and replaceable on resume',async()=>{
 const fen=new Chess().fen(),line='e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5';
 const previous=globalThis.Worker;
 globalThis.Worker=class {
  postMessage(cmd){
   if(cmd==='isready')this.onmessage({data:'readyok'});
   if(cmd.startsWith('go ')){
    this.onmessage({data:'info depth 13 multipv 1 score cp 20 nodes 1 pv '+line});
    this.onmessage({data:'info depth 13 multipv 2 score cp 10 nodes 2 pv d2d4 d7d5'});
    for(const [i,u] of ['c2c4','g1f3','b1c3'].entries())this.onmessage({data:'info depth 13 multipv '+(3+i)+' score cp 5 pv '+u});
    this.onmessage({data:'info depth 14 multipv 1 score cp 40 pv d2d4'});
    this.onmessage({data:'info depth 13 multipv 2 score cp 20 pv e2e4'});
    this.onmessage({data:'bestmove d2d4 ponder e7e5'});
   }
  }
  terminate(){}
 };
 try{
  const r=await evaluate(fen,{d:13,t:1000});
  assert.equal(r.best,'e2e4');assert.equal(r.engineBest,'d2d4');assert.deepEqual(r.mpvDepths,[13,13,13,13,13]);
  assert.deepEqual(r.pv,line.split(' ').slice(0,7));
  const a=emptyAnalysis();delete a.pv;appendScore(a,r,0);assert.deepEqual(a.pv[0],r.pv);
  replaceScore(a,{...r,pv:['e2e4','c7c5']},0);assert.deepEqual(a.pv[0],['e2e4','c7c5']);
  assert.deepEqual(principalLine(fen,'e2e4 e2e4'),['e2e4']);
  assert.equal(variation(fen,['e2e4','e2e4'],'e2e4'),null);
  assert.equal(variation(fen,r.pv,'d2d4'),null);
 }finally{releaseEngine();globalThis.Worker=previous;}
});

function fixture(fen,played,best,reply,cp,after,replyLine){
 return assessPosition({fen,played,best,reply,cp,after,replyLine,ply:44,lines:[[best,cp]]});
}
test('same queen fork fails to a recapture only after the best defense',()=>{
 const r=fixture('r5r1/p1p2k2/5pNQ/8/P7/2P3P1/1Pq2PP1/R5K1 b - - 0 29','g8g6','c2g6','h6h7',477,-525);
 assert.equal(r.cause,'fork');
});
test('material recapture allows a verified back rank mate',()=>{
 const r=fixture('4r1k1/5ppp/pq6/1p6/4n3/1P3N1P/2Q3P1/4R2K b - - 3 25','e4f2','b6e6','c2f2',422,-336);
 assert.equal(r.cause,'unsafeRecapture');
 assert.deepEqual(r.detail.lines,[['c2f2','b6f2','e1e8']]);
});
test('quiet mating threat is distinct from a forced mate',()=>{
 const r=fixture('rn3rk1/p4ppp/bbp5/3p4/1P2P3/1Q1PqN2/PBP1N1PP/R3K2R w KQ - 2 15','e4d5','f3d4','f8e8',207,-565);
 assert.equal(r.cause,'allowedMateThreat');
 assert.equal(r.detail.threat,'e3e2');
});
for(const [cause,args,line] of [
 ['intermediateCapture',['4r1k1/1r2bppp/p1p2n2/1p2B3/2p5/P5PB/1P3P1P/R3R1K1 b - - 5 23','b7d7','f6d5','e5f6',333,-493],['e5f6','g7f6','h3d7','e8d8','d7h3']],
 ['checkSequence',['r1bR4/1p4kp/4p1p1/2q5/4P3/1P6/1KP1Q1PP/4R3 w - - 1 32','e2c4','e2d3','c5a3',412,-389],['c5a3','b2c3','a3a5','b3b4','a5d8']]
])test(cause+' needs a legal and complete analysis line',()=>{
 assert.notEqual(fixture(...args).cause,cause);
 assert.notEqual(fixture(...args,line.slice(0,3)).cause,cause);
 assert.equal(fixture(...args,line).cause,cause);
});
test('passed pawn on b2 is allowed and then missed by opposite sides',()=>{
 const fen='5k2/5ppp/8/3bP3/p2P2P1/Ppn1B2P/5P2/1R4K1 w - - 3 34';
 const r=fixture(fen,'b1c1','b1b2','b3b2',2,-450);
 assert.equal(r.cause,'passedAdvance');
 const next=new Chess(fen).move('b1c1').after;
 const s=fixture(next,'c3e2','b3b2','g1f1',450,-2);
 assert.equal(s.cause,'missedAdvance');
 assert.equal(s.detail.advance,r.detail.advance);
});

import {collect,fromCollection,exportCollection,importCollection} from './research-sample.js';
test('collect without an engine, recover pending batch after pause, import and replay twice',async()=>{
 const run={...newStudy({...single,names:['testa']}),collection:[]};
 const request=async p=>p.endsWith('archives')?{archives:['x/2026/01']}:{games:[row(1,48),row(2,0,true)]};
 await assert.rejects(collect(run,request,async()=>{},()=>{if(run.pending.length)throw Error('pause')}),/pause/);
 const saved=structuredClone(run);
 await collect(saved,()=>assert.fail('no network'),async()=>{},()=>{});
 assert.equal(saved.collection.length,2);
 assert.equal(saved.available,2);
 const data=JSON.parse(JSON.stringify(exportCollection(saved)));
 const imported=importCollection(data);
 for(const depth of [10,14]){
   const copy=fromCollection(imported,{limits:{d:depth,t:500}});
   assert.equal(copy.options.limits.d,depth);assert.equal(copy.options.count,2);
   assert.equal(copy.target,'testa');assert.ok(copy.frozen);
   assert.deepEqual(copy.pending,saved.collection);
   copy.pending.shift();assert.equal(imported.collection.length,2);
 }
 const report={...data,schema:'last-plan.research.v5'};
 report.games[0].analysis={old:true};
 assert.equal(importCollection(report).collection[0].analysis,undefined);
 assert.throws(()=>importCollection({...data,games:[data.games[0],data.games[0]]}));
 assert.throws(()=>importCollection({...data,sample:{target:'stranger'}}));
 data.games[0].moves[0]='a1a8';assert.throws(()=>importCollection(data));
});
test('mixed collection shares player caps across requests',async()=>{
 const run={...newStudy({...o,count:2,names:['testa','other'],single:false}),collection:[]};
 const second={...raw,url:raw.url+'2',white:{...raw.white,username:'other'},black:{...raw.black,username:'next'}};
 await collect(run,async p=>p.endsWith('archives')?{archives:['x/2026/01']}:
   {games:p.includes('testa')?[raw]:[second]},async()=>{},()=>{});
 assert.equal(importCollection(exportCollection(run)).collection.length,2);
});
import {recurrence} from './recurrence.js';
test('periods use game dates, exact positions and tactical sequences differ, matched peers only',()=>{
 const obs=[4,2,1,3].map(date=>{
   const e={position:'pos'+date%2,cause:'fork',weight:2,ply:4,played:'h5f3',reply:'c6d4',measured:true};
   const row={version:4,color:'white',counts:{fork:2},errors:[e]};
   return [{date,id:String(date),moves:['e2e4','e7e5','f1b5','g7g6','h5f3','c6d4'],san:['e4','e5','Bb5','g6','Qf3','Nd4'],
     players:[{rating:900},{rating:date===1?950:1100}],sides:[{weaknesses:row},{weaknesses:{...row,errors:[]}}]},0];
 });
 const r=recurrence(obs,[{cause:'fork',label:'fork'}],ratingBand);
 assert.deepEqual(r.early,{games:2,from:1,to:2});assert.equal(r.peerGames,1);
 assert.equal(r.causes[0].support,'repeatedBoth');assert.equal(r.causes[0].differencePP,50);
 assert.deepEqual(r.patterns.map(p=>p.hits.length),[4,2,2]);
 assert.equal(r.patterns[0].moves,'Bb5 … Qf3 Nd4');
});
test('same adjacent capture is one episode, different targets and games stay separate',()=>{
 const make=(ply,action)=>({ply,action,cause:'missedMaterial',source:'best',phase:'mid',weight:2,loss:12,
   allocations:[{cause:'missedMaterial',group:'tactics',fraction:1}]});
 const r={version:4,gameId:'a',counts:{},decisions:3,errors:[make(2,'b3f7/b/p'),make(4,'b3f7/b/p'),make(6,'b3d5/b/p')]};
 const w=summarizeWeaknesses([r,{...r,gameId:'b'}]);
 assert.equal(w.episodes,4);assert.equal(w.totalWeight,12);assert.equal(w.errors,6);
});

import {readFiles,batchRuns,nextIndex,reportsZip} from './research-batch.js';
const inputFile=(name,rows)=>({name,text:async()=>JSON.stringify({
  schema:'last-plan.collection.v1',parameters:single,sample:{target:'testa'},games:rows.map(parseGame)
})});
test('batch maintains file order, independent progress and target across a restart',async()=>{
 const files=[inputFile('a.json',[row(1,0)]),inputFile('b.json',[row(1,0),row(2,24)])];
 const sources=await readFiles(files);
 const runs=batchRuns(sources,{limits:{d:10,t:120}});
 const batch=structuredClone(runs[1]).batch;
 assert.deepEqual(batch.map(x=>x.name),['a.json','b.json']);
 assert.equal(nextIndex(batch,[0,0]),0);
 assert.equal(nextIndex(batch,[1,1]),1);
 assert.equal(nextIndex(batch,[1,2]),-1);
 assert.equal(runs[0].target,'testa');assert.notEqual(runs[0].id,runs[1].id);
 assert.equal(runs[1].pending[0].id,runs[0].pending.shift().id);
 assert.equal(sources[0].collection.length,1);
 assert.ok(runs.every(r=>r.frozen&&r.options.limits.d===10));
 assert.equal((await readFiles(files.slice(0,1)))[0].batch,undefined);
});
test('batch reports invalid filename and blocks incomplete archives',async()=>{
 await assert.rejects(readFiles([inputFile('ok.json',[row(1,0)]),{name:'bad.json',text:async()=>'{'}]),/bad.json/);
 await assert.rejects(reportsZip([{name:'1.json',count:2}],async()=>({games:[1]})),/Не все/);
});
test('ZIP separates duplicate unicode filenames and removes directory separators',async()=>{
 const item={name:'../шахматы.json',count:1};
 const zip=await reportsZip([item,item],async(_,i)=>({games:[i]}));
 const data=new DataView(await zip.arrayBuffer()),end=data.byteLength-22;
 assert.equal(data.getUint32(end,true),0x06054b50);
 assert.equal(data.getUint16(end+10,true),2);
 let p=data.getUint32(end+16,true);
 for(const prefix of ['001','002']){
   assert.equal(data.getUint32(p,true),0x02014b50);
   const length=data.getUint16(p+28,true);
   const name=await zip.slice(p+46,p+46+length).text();
   assert.equal(name,prefix+'-.._шахматы-report.json');
   p+=46+length;
 }
 assert.equal(p,end);
});

import {detectNeutral} from './neutral.js';
test('en passant followed by another capture does not attack from an empty square',()=>{
 for(const [fen,move,next,follow] of [
  ['7k/p7/8/3pP3/8/8/R7/K7 w - d6 0 1','e5d6','h8h7','a2a7'],
  ['k7/r7/8/8/3Pp3/8/P7/7K b - d3 0 1','e4d3','h1h2','a7a2']
 ]){
  const events=detectNeutral(fen,move,{next,follow});
  assert.ok(events.length);assert.equal(events.some(e=>e.id==='2.15'),false);
 }
});
test('en passant can remove an actual pawn defender on its original square',()=>{
 for(const [fen,move,next,follow] of [
  ['7k/8/8/3pP3/4n3/8/4R3/K7 w - d6 0 1','e5d6','h8h7','e2e4'],
  ['k7/4r3/8/4N3/3Pp3/8/8/7K b - d3 0 1','e4d3','h1h2','e7e5']
 ]){
  const events=detectNeutral(fen,move,{next,follow});
  assert.ok(events.some(e=>e.id==='2.15'));
 }
});

import {bandCounts,splitBands} from './research-sample.js';
const series={...o,lo:600,hi:1299,count:7,perBand:1,single:false,names:['testa'],clockLabel:'10+0'};
function fixtureBand(lo,id=lo){
 return {...raw,url:raw.url+id,white:{username:'white'+id,rating:lo},black:{username:'black'+id,rating:lo+99}};
}
test('seven hundreds, boundary ratings, duplicates, restart, independent JSON and analysis',async()=>{
 const run={...newStudy(series),collection:[]};
 const rows=Array.from({length:7},(_,i)=>fixtureBand(600+i*100));
 const cross={...fixtureBand(600,2),black:{username:'outside',rating:700}};
 const request=async p=>p.endsWith('archives')?{archives:['x/2026/01']}:
    {games:[cross,...rows,...rows,fixtureBand(600,77),fixtureBand(1300),fixtureBand(500)]};
 await assert.rejects(collect(run,request,async()=>{},()=>{if(run.pending.length)throw Error('interrupt')}),/interrupt/);
 const copy=structuredClone(run);
 await collect(copy,()=>assert.fail('must reuse pending'),async()=>{},()=>{});
 assert.equal(copy.collection.length,7);
 assert.deepEqual([...bandCounts(series,copy.collection).values()],Array(7).fill(0));
 const groups=splitBands(copy);
 assert.deepEqual(groups.map(r=>r.options.lo),[600,700,800,900,1000,1100,1200]);
 for(const r of groups){
   assert.equal(r.collection.length,1);assert.equal(r.options.perBand,undefined);
   assert.equal(importCollection(exportCollection(r)).collection[0].id,r.collection[0].id);
 }
 assert.equal(batchRuns(groups,{smart:true})[0].batch.length,7);
});
test('player limit also applies across hundreds and partial collections',()=>{
 const g=parseGame(fixtureBand(600)),next=fixtureBand(700);
 next.white.username=g.players[1].name;
 const left=bandCounts(series,[g]);
 assert.equal(pickGames([next],series,new Set(),{[next.white.username]:1},1,left).length,0);
 assert.equal(splitBands({options:series,collection:[g]}).length,1);
});
test('equal bishop for knight exchange is not a material giveaway',()=>{
 const r=decision('e4 e5 Nf3 Nc6 Bb5 Be7','b5c6','e1g1','d7c6',42,0);
 assert.equal(r.materialContext.equalExchange,true);
 assert.ok(!['giveaway','hanging'].includes(r.cause));
});
test('theory only applies to an exact catalog ply and never hides a later blunder',()=>{
 const c=new Chess();c.move('e4');c.move('e5');
 const args={fen:c.fen(),ply:2,played:'f2f4',best:'g1f3',reply:'e5f4',cp:50,after:-55,lines:[['g1f3',50]]};
 const r=assessPosition({...args,opening:{name:"King's Gambit",ply:3}});
 assert.equal(r.cause,'gambit');
 assert.equal(assessPosition({...args,opening:{name:"King's Gambit",ply:2}}).cause,'giveaway');
 assert.deepEqual(repeats(['a','b'].map(gameId=>({gameId,errors:[r]}))),[]);
 const withCompensation=assessPosition({...args,lines:[['g1f3',50],['f2f4',10]]});
 assert.equal(withCompensation.materialContext.compensated,true);
 assert.notEqual(withCompensation.cause,'giveaway');
});

import {measure,comparison,enrich} from './realization.js';
import {chance} from './weaknesses.js';
const lost={ply:0,loss:chance(0)-chance(-200),weight:2,allocations:[{cause:'unknown',group:'unknown',fraction:1}]};
function played(cp){
 return {moves:cp.slice(1).map(()=> 'a2a3'),analysis:{whiteCp:cp}};
}
test('reply realization uses both perspectives and five experimental factors',()=>{
 for(const [end,factor] of [[-200,1],[-150,.9],[-90,.7],[0,.4],[200,.4]]){
   assert.equal(measure(played([0,-200,end]),lost).factor,factor);
   assert.equal(measure(played([30,0,200,-end]),{...lost,ply:1}).factor,factor);
 }
 const r=measure(played([0,-200,-150,-150,-110,-110,0]),lost);
 assert.equal(r.factor,.4);assert.equal(r.trace.length,3);
 assert.equal(r.practicalWeight,.8);
});
test('no discount for missing replies, best move drift or own improvement',()=>{
 for(const cp of [[0,-200],[0,-200,null]]){
   const r=measure(played(cp),lost);
   assert.equal(r.status,'unobserved');assert.equal(r.retained,null);assert.equal(r.factor,1);
 }
 const g=played([0,-200,0]);g.analysis.best=['other','a2a3'];
 assert.equal(measure(g,lost).factor,1);
 assert.equal(measure(played([0,-200,-200,0,0]),lost).factor,1);
 g.analysis.best=[];g.analysis.mpv=[[],[['a2a3',200]]];
 assert.equal(measure(g,lost).factor,1);
});
test('reply window stops at next own error or after three replies',()=>{
 const g=played([0,-200,-200,-200,-200,-200,-200,-200,0]);
 const r=measure(g,lost);assert.equal(r.trace.length,3);assert.equal(r.factor,1);
 const earlier=measure(played([0,-200,-200,-300,0]),lost,2);
 assert.equal(earlier.stop,'nextError');assert.equal(earlier.factor,1);
});
test('comparison preserves original weights, fractions, and excludes unobserved from rates',()=>{
 const row={errors:[{...lost,allocations:[{cause:'unknown',group:'unknown',fraction:.8},{cause:'queen',group:'opening',fraction:.2}]},{...lost,ply:2}]};
 const enriched=enrich(played([0,-200,0,-200]),row);
 assert.equal(row.errors[0].realization,undefined);
 const {groups,causes,total}=comparison([enriched]);
 assert.equal(total.observed,1);assert.equal(total.returnRate,1);
 assert.equal(total.objectiveWeight,4);assert.equal(total.practicalWeight,2.8);
 assert.ok(Math.abs(groups.opening.practicalWeight-.16)<1e-8);
 assert.equal(causes.unknown.objectiveWeight,3.6);
 assert.equal(comparison([]).total.returnRate,null);
});

import {personal,scores} from './priorities.js';
import {lineEvidence} from './weaknesses.js';
const trainingEntry=(id,hit=true)=>({id,date:id,rating:883,eligible:true,row:{decisions:20,errors:hit?
  [2,6,10].map(ply=>({ply,cause:'fork',group:'awareness',realization:{practicalWeight:6}})):[]}});
test('repeats are per game, bounded and require recent evidence',()=>{
 const rows=Array.from({length:20},(_,i)=>trainingEntry(i,i<3));
 assert.equal(personal(rows).priorities.length,0);
 rows.push(trainingEntry(21),trainingEntry(21),trainingEntry(22),trainingEntry(23));
 const p=personal(rows);
 assert.equal(p.games,20);assert.equal(p.priorities[0].games,3);
 assert.equal(p.priorities[0].support,'emerging');
 assert.equal(scores([rows[0].row]).rates.awareness,20);
});
test('only comparable games qualify for next-band guidance',()=>{
 const list=Array.from({length:12},(_,i)=>trainingEntry(i));
 const p=personal(list);assert.equal(p.reason,'focus');assert.equal(p.benchmark.focus.games,12);
 assert.ok(p.benchmark.next<p.benchmark.current);
 assert.equal(personal(list,1300).reason,'outside');
 assert.equal(personal(list.map(x=>({...x,rating:1234}))).reason,'upperBound');
 assert.equal(personal(list.slice(0,9)).reason,'sample');
 assert.equal(personal(list.map(x=>({...x,eligible:false}))).benchmark,null);
 assert.equal(personal(list.map(x=>({...x,row:{...x.row,errors:[]}}))).reason,'within');
});
test('unknowns and theory do not become training targets',()=>{
 const rows=Array.from({length:12},(_,i)=>trainingEntry(i));
 for(const {row} of rows)for(const e of row.errors)e.group=e.ply===2?'theory':'unknown';
 assert.equal(personal(rows).priorities.length,0);
 assert.equal(scores(rows.map(x=>x.row)).rates.awareness,0);
});
test('critical context needs alternatives and is not a causal attribution',()=>{
 const args={cp:0,value:-190,loss:16,played:'d2d3',best:'e2e4',reply:'e7e5',lines:[['e2e4',0],['d2d3',-190],['b2b3',-200]]};
 assert.deepEqual(lineEvidence(args),{critical:'defense'});
 assert.equal(lineEvidence({...args,lines:args.lines.slice(0,2)}),null);
 assert.equal(lineEvidence({...args,lines:[...args.lines,['a2a3',-5]]}),null);
});
test('v1 practical factors are recalculated on a saved report',()=>{
 const row={errors:[{...lost,realization:{factor:.15}}]};
 const r=enrich(played([0,-200,0]),row);
 assert.equal(r.errors[0].realization.factor,.4);
 assert.equal(row.errors[0].realization.factor,.15);
});
test('pawn material evidence needs two settled and legal engine continuations',()=>{
 const p={fen:'7k/7r/8/4p3/8/8/8/K3R3 w - - 0 1',played:'e1b1',best:'e1e5',reply:'h7h6',cp:100,value:0,loss:9,
  lines:[['e1e5',100]],bestLine:['e1e5','h7h6','e5a5','h8g7'],replyLine:['h7h6','b1b2','h8g8','b2b3','h6h7']};
 assert.equal(lineEvidence(p)?.cause,'missedPawnLine');
 assert.equal(lineEvidence({...p,replyLine:null}),null);
 assert.equal(lineEvidence({...p,bestLine:['e1e5','h7h6']}),null);
 assert.equal(lineEvidence({...p,bestLine:['e1e5','a1a2','e5a5','h8g7']}),null);
});

import {savedRuns} from './research-batch.js';
import {material,extension,decision as decisionV7,compareVersions} from './detector-v7.js';
import {Chess as BoardV7} from './vendor/chess.js';
test('v7 replays both lines from black POV, keeps v6 and excludes incomplete evidence',()=>{
 const fen='r1q1k1r1/5p1p/3Qpp2/1p6/3N4/2P5/1P3PPP/3R1RK1 b q - 1 21';
 const e={ply:1,loss:6.4,best:'c8d7',played:'c8b7',reply:'d4c6',cause:'unknown',weight:2,realization:{practicalWeight:1}};
 const a={whiteCp:[0,633,1559],mpv:[[],[['c8d7',-633]]],pv:[null,
  'c8d7 d6f4 d7b7 g2g3 e8c8 d1a1 e6e5'.split(' '),'d4c6 b7c7 d6c7 e8f8 f1e1 g8g4 f2f3'.split(' ')]};
 const m=material(e,a,fen);
 assert.equal(m.delta,9);assert.equal(m.verified,true);assert.equal(m.candidate,'materialLossV7');
 assert.equal(material({...e,loss:4.99},a,fen).status,'ineligible');
 assert.equal(material(e,{...a,pv:[]},fen).status,'missingPV');
 assert.equal(material({...e,reply:'a1a2'},a,fen).status,'invalidPV');
 const game={sides:[{weaknesses:{decisions:2,errors:[e]}}],v7:{version:7,sides:[{decisions:{},errors:[{ply:1,level:'B',material:m}]}]}};
 const copy=structuredClone(game),c=compareVersions([game,{}]);
 assert.equal(c.covered,1);assert.equal(c.versions.v6.unknown,1);
 for(const key of ['v7-A','v7-B','v7-C']){
  const r=c.versions[key];assert.equal(r.unknown,0);assert.equal(r.weight,2);assert.equal(r.practical,1);
 }
 m.strict=m.verified=false;
 assert.equal(compareVersions([game]).versions['v7-A'].unknown,1);
 assert.equal(compareVersions([game]).versions['v7-B'].unknown,0);
 m.strict=m.verified=true;assert.deepEqual(game,copy);
});
test('extension respects forced replies, terminal positions and restores the board on abort',()=>{
 const b=new BoardV7('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1'),fen=b.fen();
 assert.throws(()=>extension(b,4,1),/budget/);assert.equal(b.fen(),fen);
 assert.throws(()=>extension(b,4),/terminal/);assert.equal(b.fen(),fen);
 assert.equal(extension(b,0).open,true);
 assert.equal(decisionV7([['a',0],['b',-200]],12).kind,'equality');
 assert.equal(decisionV7([['a',250],['b',0]],12).kind,'advantage');
 assert.equal(decisionV7([['a',10]],12).kind,'insufficient');
});
test('reprocess saved JSON and ZIP in order, ignore stale classifications, reject incomplete data',async()=>{
 const g=parseGame(raw),a=emptyAnalysis();
 const best=['e2e4','e7e5','d1h5','g8f6','h5e5','f6h5','h5e5'];
 [0,0,0,0,0,900,0].forEach((cp,i)=>appendScore(a,{cp,best:best[i],mpv:[[best[i],cp]]},i));
 const r=await finishGame(g,a,replay(g),null);
 const data=exportStudy(newStudy({...o,single:false,names:[],count:1}),[r]);
 const file=()=>new File([JSON.stringify(data)],'run.json');
 const zip=await reportsZip([{name:'report.json',count:1}],()=>data);
 const runs=await savedRuns([file(),new File([zip],'runs.zip')]);
 assert.equal(runs.length,2);
 for(const run of runs){
  assert.ok(run.frozen&&run.reuse&&!run.options.smart);
  const x=run.pending[0],scores=x.savedAnalysis;delete x.savedAnalysis;
  assert.equal(scores.cls,undefined);assert.equal(x.v7,undefined);
  assert.deepEqual((await finishGame(x,scores,replay(x),null)).v7,r.v7);
 }
 const bytes=new Uint8Array(await zip.arrayBuffer()),view=new DataView(bytes.buffer);
 bytes[view.getUint32(bytes.length-6,true)+16]^=1;
 await assert.rejects(savedRuns([new File([bytes],'bad.zip')]),/ZIP/);
 data.games[0].analysis.whiteCp.pop();
 await assert.rejects(savedRuns([file()]),/оценки/);
});

test('new research excludes earlier game IDs across archives, while pending games and imports remain reusable',async()=>{
 const used=new Set(['live-1231']);
 const history={
   seen:async()=>new Set(used),
   claim:async(run,candidates,patchFor)=>{
     const patch=patchFor(candidates.filter(g=>!used.has(g.id)));
     for(const g of patch.pending)used.add(g.id);
     Object.assign(run,patch);
   }
 };
 const a={...raw,url:raw.url+'1'},b={...raw,url:raw.url+'2'},c={...raw,url:raw.url+'3'};
 const req=async p=>p.endsWith('archives')?{archives:['x/2026/01']}:{games:[a,b,c]};
 const config={...o,names:['testa'],single:false,count:1};
 const r=newStudy(config);
 await sample(r,[],req,async()=>{},history);
 assert.notEqual(r.pending[0].id,'live-1231');
 const other=newStudy(config);
 await sample(other,[],req,async()=>{},history);
 assert.notEqual(other.pending[0].id,r.pending[0].id);
 assert.equal(used.size,3);
 const resumed=structuredClone(r);
 resumed.collection=[];
 await collect(resumed,()=>assert.fail('Must reuse pending even if reserved'),async()=>{},()=>{},history);
 assert.deepEqual(resumed.collection,r.pending);
 const imported=importCollection(exportCollection(resumed));
 assert.equal(imported.collection[0].id,r.pending[0].id);
 await assert.rejects(sample(newStudy(config),[],req,async()=>{},history),/исчерпаны/);
});
test('single-player history filters old and tentative picks before time spacing',async()=>{
 const used=new Set(['live-1231','live-1232']);
 const history={seen:async()=>new Set(used),claim:async(run,candidates,patchFor)=>{
   const patch=patchFor(candidates.filter(g=>!used.has(g.id)));
   for(const g of patch.pending)used.add(g.id);
   Object.assign(run,patch);
 }};
 const config={...single,names:['testa'],count:2};
 const run=newStudy(config);
 const request=async p=>p.endsWith('archives')?{archives:['a/2025/01','a/2025/02']}:
   p.endsWith('02')?{games:[row(1,72),row(3,60),row(2,48)]}:{games:[row(4,36),row(5,12)]};
 await sample(run,[],request,async()=>{},history);
 assert.deepEqual(run.pending.map(g=>g.id),['live-1233','live-1234']);
 assert.equal(run.available,2);
});
test('multi-band selection fills a vacancy when another tab claims a candidate first',async()=>{
 const run={...newStudy({...series,hi:699,count:1}),collection:[]};
 const a=fixtureBand(600,1),b=fixtureBand(600,2);
 let n=0,saved=false;
 const request=async p=>p.endsWith('archives')?{archives:['x/2026/01','x/2026/02']}:{games:[++n===1?a:b]};
 const history={seen:async()=>new Set(),claim:async(run,candidates,patchFor)=>{
   const patch=patchFor(n===1?[]:candidates);Object.assign(run,patch);
   if(patch.pending.length)saved=true;
 }};
 await collect(run,request,async()=>{},()=>{},history);
 assert.ok(saved);assert.equal(run.collection[0].id,'live-1232');
});
