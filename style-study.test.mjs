import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from './vendor/chess.js';
import {createPool} from './research-pool.js';
import {reportsZip} from './research-zip.js';
import {readStudies,normalize,plan,processGame,refinement,summarize,parsePgn} from './style-study.js';
import {gameStyleCounts} from './style-v5.js';
const pgn='[Event "Rapid"]\n[White "A, B"]\n[Black "C"]\n[Result "*"]\n[StudySide "Black"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *';
const file=(s,n='a.pgn')=>new File([s],n);
const active=()=>true;
const score=(fen,d=18)=>{
  const c=new Chess(fen),ms=c.moves({verbose:true}).map(m=>m.lan);
  const u=['e2e4','e7e5','g1f3','b8c6','f1b5','a7a6'][c.history().length||(+fen.split(' ')[5]-1)*2+(c.turn()==='b'?1:0)];
  const mpv=[u,...ms.filter(x=>x!==u)].slice(0,5).map((x,i)=>[x,20-i]);
  return {mpv,depth:d,mpvDepths:mpv.map(()=>d)};
};
test('PGN side, merged duplicates, exact names and invalid moves',async()=>{
 const data=await readStudies([file(pgn+'\n\n'+pgn)]);
 assert.equal(data.duplicates,1);assert.deepEqual(plan(data.games[0]).indices,[1,3,5]);
 assert.deepEqual((await readStudies([file(pgn)],'A, B')).games[0].targets,[0]);
 assert.throws(()=>parsePgn(pgn.replace('e4','e5')));
});
test('full JSON and saved ZIP use root POV, reject conflicted depths and merge deeper data',async()=>{
 const g=normalize(parsePgn(pgn)),{fens}=plan(g);
 const a={mpv:[],mpvDepths:[],whiteCp:[]};
 for(const i of [1,3,5]){
   const r=score(fens[i]);a.mpv[i]=r.mpv;a.mpvDepths[i]=r.mpvDepths;a.whiteCp[i]=-20;
 }
 a.mpvDepths[3][1]=9;
 const data={games:[{...g,analysis:a}]};
 const zip=await reportsZip([{name:'rapid',count:1}],async()=>data);
 const {games:[r]}=await readStudies([file(zip,'test.zip'),file(pgn)]);
 assert.ok(r.roots[1]);assert.ok(!r.roots[3]);
 let calls=0;
 const pool=createPool(1,active,async fen=>{calls++;assert.equal(fen,fens[3]);return score(fen)});
 assert.ok(await processGame(r,pool,active,()=>{}));assert.equal(calls,1);
 const again=await readStudies([file(JSON.stringify({games:[r]}),'test.json')]);
 await processGame(again.games[0],pool,active,()=>{});
 assert.equal(calls,1);
 assert.deepEqual(r.sides,again.games[0].sides);
 assert.equal(summarize([r]).players.C.games,1);
});
test('paused queue resumes, output matches V5, offline never schedules searches',async()=>{
 const g=normalize({...parsePgn(pgn),targets:[0,1]});
 let running=true;const calls=[];
 const pool=createPool(1,()=>running,async(fen,{d})=>{calls.push([fen,d]);return score(fen,d)});
 assert.equal(await processGame(g,pool,()=>running,()=>running=false),false);
 running=true;await processGame(g,pool,active,()=>{});
 assert.ok(calls.length>=6&&calls.length<=9);const total=calls.length;
 const expected=gameStyleCounts({...g,source:'pgn',color:'white',analysis:{v:4,mpv:g.roots.map(r=>r.mpv)}});
 assert.deepEqual(g.sides[0].rows,expected.me.rows);
 assert.deepEqual(g.sides[1].rows,expected.ctl.rows);
 await processGame(g,null,active,()=>{},true);
 assert.equal(calls.length,total);
});
test('budget and style changes govern escalation, not fifth-line churn',()=>{
 const indices=Array.from({length:40},(_,i)=>i);
 const g={moves:indices.map(()=>'e2e4'),roots:indices.map(()=>({mpv:[['e2e4',0],['d2d4',-54]],depth:10,stage:10,trail:[]}))};
 assert.equal(refinement(g,indices,[],14).length,10);
 for(const r of g.roots.slice(0,10))Object.assign(r,{stage:14,before:''});
 assert.equal(refinement(g,indices,[],14).length,0);
 assert.equal(refinement(g,indices,[],16).length,0);
 for(const r of g.roots.slice(0,10))r.before='risk';
 assert.equal(refinement(g,indices,[],16).length,2);
});
import {inspect,observations,aggregateStyle} from './style-v5.js';
function fork(start,u,mpv){
 const c=new Chess();for(const m of start.split(' '))c.move(m);
 return inspect(c,u,mpv.map((m,i)=>[m,20-i]));
}
test('real opening choices do not equate development, centre or normal castling with style',()=>{
 const cases=[
 ['d4','d7d5',['g8f6','e7e6','d7d5','c7c6','a7a5'],'4.7'],
 ['Nf3 d5 g3 Nc6 Bg2 e6','e1g1',['d2d4','e1g1','a2a3','c2c4','c2c3'],'2.18'],
 ['e4 e5 Nf3 Nf6','f1c4',['d2d4','f3e5','b1c3','f1c4','f1e2'],'1.21']];
 for(const [moves,u,lines,id] of cases){
  const f=fork(moves,u,lines);assert.ok(f);assert.ok(!f.played.events.some(e=>e.id===id));
 }
});
test('positive contextual signal cannot reduce the axis, even opposite two A signals',()=>{
 const options=[0,0,.3,1,1].map((w,j)=>({u:String(j),m:{},check:false,development:false,loss:j,events:w?[{w,id:String(j),axes:{aggr:1},episodes:{aggr:'king'}}]:[]}));
 const episodes=new Map(),choice={options,played:options[2]};
 const [r]=observations(choice,0,episodes);
 assert.ok(r.d>0&&r.hit===.3&&r.w<=1);
 assert.ok(Math.abs(r.prob.reduce((a,b)=>a+b)-1)<1e-8);
 assert.equal(observations(choice,2,episodes).length,0);
});
test('symmetric shrinkage with missing and sparse observations',()=>{
 const profiles=d=>Array.from({length:6},()=>({me:{rows:[{k:'risk',w:1,d,plus:1,minus:1,hit:1}]}}));
 assert.equal(aggregateStyle([]).risk,null);
 assert.equal(aggregateStyle(profiles(1).slice(0,2)).risk,null);
 assert.equal(aggregateStyle(profiles(1)).risk,7.5);
 assert.equal(aggregateStyle(profiles(-1)).risk,2.5);
});
