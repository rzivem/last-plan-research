import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from '../vendor/chess.js';
import {beginCollection,recordSelected,attachCollection} from './pass-records.js';
import {readContinuations} from './read-continuations.js';
import {savedRuns} from '../research-batch.js';
import {continuationCache,capturePass,planSelection} from './continuations.js';
import {createAnalysis} from './analysis.js';
function fixture(){
 const moves='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8 d2f1 e7f8 f1g3 g7g6 c1g5 h7h6 g5e3 f8g7'.split(' ');
 const board=new Chess(),n=moves.length+1,game={id:'fixture',moves,mode:'rapid',clock:'600',date:1,
  players:[{name:'white',rating:800},{name:'black',rating:805}],resultRaw:'1-0'};
 const a={v:4,whiteCp:[],best:[],mpv:[],pv:[],depth:[],mpvDepths:[],engineBest:[]};
 const w={g:game,a};beginCollection(w,{thematic:[0]});
 for(let i=0;i<n;i++){
  const mpv=board.moves({verbose:true}).slice(0,5).map((m,k)=>[m.lan,22-k]),best=mpv[0][0];
  const r={best,engineBest:best,mpv,cp:22,depth:12,mpvDepths:mpv.map(()=>12)};
  if(i===0)recordSelected(w,board.fen(),i,r,{d:12,t:200},false,mpv.map(([u])=>[u]));
  a.whiteCp.push(i%2?-22:22);a.best.push(best);a.mpv.push(mpv);a.pv.push([best]);a.depth.push(12);a.mpvDepths.push(r.mpvDepths);a.engineBest.push(best);
  if(i<n-1)board.move(moves[i]);
 }
 game.analysis=a;attachCollection(w,game);assert.equal(a.continuations.records.length,1);
 return game;
}
const file=g=>new File([JSON.stringify({schema:'last-plan.research.v11',
 parameters:{lo:600,hi:1299,mode:'rapid',clock:'600',single:false,limits:{d:12,t:200}},games:[g]})],'pilot.json');
test('valid extensions survive read, JSON import, duplicate import and no mutation; old data still reads',async()=>{
 const game=fixture(),snapshot=structuredClone(game);
 const x=readContinuations(game,game.analysis);
 assert.deepEqual(x,game.analysis.continuations);assert.notEqual(x,game.analysis.continuations);
 const [first,second]=await savedRuns([file(game),file(game)]);
 assert.deepEqual(first.pending[0].savedAnalysis.continuations,x);assert.deepEqual(second.pending[0].savedAnalysis.continuations,x);
 assert.deepEqual(game,snapshot);
 // A later search is allowed to change the final panel; the captured pass is not backfilled.
 game.analysis.whiteCp[0]=99;game.analysis.mpv[0][0][1]=99;
 assert.deepEqual(readContinuations(game,game.analysis),x);
 delete game.analysis.continuations;assert.equal(readContinuations(game,game.analysis),null);
 assert.ok(!('continuations' in (await savedRuns([file(game)]))[0].pending[0].savedAnalysis));
});
test('bad optional fields are rejected before writes, not silently stripped or assigned',async()=>{
 for(const patch of [
  c=>{c.version=17},c=>{c.records.push(structuredClone(c.records[0]))},
  c=>{c.records[0].lines[0]=['a1a8']},c=>{c.records[0].complete6=true},
  c=>{c.records[0].reasons=['ordinary','random']},
  c=>{c.records[0].limits.multiPV=1},c=>{c.records[0].limits.depth=1}
 ]){
  const game=fixture();patch(game.analysis.continuations);
  await assert.rejects(savedRuns([file(game)]),/Продолжения/);
 }
});
test('derived cache clear keeps imported evidence and base records intact',()=>{
 const game=fixture(),copy=structuredClone(game),fen=new Chess().fen(),input={fen,history:{startFen:fen,moves:[]}};
 const record=readContinuations(game,game.analysis).records[0];
 const panel={source:'research',engine:'Stockfish 19 lite single 19.0.2',perspective:'turn',limits:record.limits,depth:record.depth,
  depths:record.mpv.map(()=>record.depth),mpv:record.mpv,best:record.mpv[0][0],engineBest:record.mpv[0][0]};
 const pass=capturePass(planSelection(1,{thematic:[0]})[0],createAnalysis().position(input),panel,record.lines,{passId:record.passId});
 const cache=continuationCache();assert.ok(cache.put(input,pass));cache.clear();assert.deepEqual(cache.stats(),{bytes:0,entries:0});
 assert.equal(cache.get(input,pass),null);assert.deepEqual(game,copy);
});
