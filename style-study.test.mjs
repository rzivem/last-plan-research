import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from './vendor/chess.js';
import {createPool} from './research-pool.js';
import {reportsZip} from './research-zip.js';
import {readStudies,normalize,plan,processGame,reason,summarize,parsePgn} from './style-study.js';
import {gameStyleCounts} from './style-v4.js';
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
test('paused queue resumes, output matches published V4, offline never schedules searches',async()=>{
 const g=normalize({...parsePgn(pgn),targets:[0,1]});
 let running=true;const calls=[];
 const pool=createPool(1,()=>running,async(fen,{d})=>{calls.push([fen,d]);return score(fen,d)});
 assert.equal(await processGame(g,pool,()=>running,()=>running=false),false);
 running=true;await processGame(g,pool,active,()=>{});
 assert.equal(calls.length,12);
 const expected=gameStyleCounts({...g,source:'pgn',color:'white',analysis:{v:4,mpv:g.roots.map(r=>r.mpv)}});
 assert.deepEqual(g.sides[0].rows,expected.me.rows);
 assert.deepEqual(g.sides[1].rows,expected.ctl.rows);
 await processGame(g,null,active,()=>{},true);
 assert.equal(calls.length,12);
});
test('escalate changed sets, bounded final stage, preserve deeper roots',()=>{
 const g={moves:['e2e4'],roots:[{mpv:[['e2e4',0],['d2d4',-54]],depth:14,stage:14,trail:[]}]};
 assert.equal(reason(g,0,16),'threshold');
 const r=g.roots[0];r.stage=16;r.trail.push({mpv:[['e2e4',0],['d2d4',-200]]});
 assert.equal(reason(g,0,18),'unstable');r.depth=19;assert.equal(reason(g,0,18),null);
});
