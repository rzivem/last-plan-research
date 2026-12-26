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
    this.onmessage({data:'bestmove e2e4 ponder e7e5'});
   }
  }
  terminate(){}
 };
 try{
  const r=await evaluate(fen,{d:13,t:1000});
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
