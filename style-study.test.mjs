import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from './vendor/chess.js';
import {createPool} from './research-pool.js';
import {reportsZip} from './research-zip.js';
import {readStudies,normalize,plan,processGame,refinement,summarize,parsePgn} from './style-study.js';
import {gameStyleCounts} from './style-v6.js';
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
test('paused queue resumes, output matches V6, offline never schedules searches',async()=>{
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
import {inspect,observations,aggregateStyle} from './style-v6.js';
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
 const profiles=d=>Array.from({length:6},()=>({me:{rows:[{k:'risk',w:1,d,sign:d,mean:0,variance:1,plus:1,minus:1,hit:1}]}}));
 assert.equal(aggregateStyle([]).risk,null);
 assert.equal(aggregateStyle(profiles(1).slice(0,2)).risk,null);
 assert.ok(aggregateStyle(profiles(1)).risk>5);
 assert.equal(aggregateStyle(profiles(1)).risk+aggregateStyle(profiles(-1)).risk,10);
});
import {preference} from './style-choice.js';
import {validate} from './style-validation.js';
test('conditional estimate shrinks sparse choices and discounts repeated positions',()=>{
 const r={w:1,mean:0,variance:1,sign:1};
 assert.equal(preference([]).score,5);
 const many=preference(Array(16).fill(r));
 const repeated=preference(Array(16).fill({...r,opening:'same'}));
 assert.ok(many.score>repeated.score&&repeated.score>preference([r]).score);
 assert.equal(repeated.weight,4);
 assert.ok(Math.abs(16*(1-Math.tanh(many.theta))-2*many.theta)<1e-6);
 assert.equal(preference([r,{...r,sign:-1}]).score,5);
});
test('same quiet geometrical ray alone is not an established goal',()=>{
 const c=new Chess('2r3k1/4npbp/p1p1p1p1/q1PpP3/1N1B4/2P2Q1P/P4PP1/1R4K1 w - - 1 20');
 const memory={targets:{f7:'p'},pieces:{f7:'p'},counts:{f7:1},defense:{f7:1}};
 const f=inspect(c,'f3e2',[['f3e2',0],['b1b2',0],['b1a1',0]],{positions:[memory,memory]});
 assert.ok(f&&f.options.some(x=>x.targets.f7));
 assert.ok(!f.played.events.some(e=>e.id==='V5.switch'));
});
test('queen offer recorded separately from an actual reduction in danger',()=>{
 const c=new Chess('2kr4/ppp3p1/2npq2r/4p2Q/4P3/2NP4/PPP2PPP/R4RK1 w - - 1 14');
 const f=inspect(c,'h5f5',[['h5g5',0],['h5f5',0]]);
 assert.ok(f.played.offer&&f.played.afterPair.retake);
 assert.ok(!f.played.events.some(e=>e.id==='2.23'));
});
test('a weak contrasting option limits confidence and repeated rook episodes decay',()=>{
 const options=[1,-.3].map((v,j)=>({m:{},u:String(j),loss:j,check:false,development:false,
  events:[{id:String(j),axes:{press:Math.sign(v)},episodes:{press:'pressure:rooks'},w:Math.abs(v)}]}));
 const ep=new Map(),f={options,played:options[0]};
 assert.equal(observations(f,0,ep)[0].w,.3);
 assert.equal(observations(f,4,ep)[0].w,.15);
});
test('diagnostic resampling is deterministic and missing halves stay unknown',async()=>{
 const games=Array.from({length:10},(_,i)=>({date:10-i,players:[{name:'player'}],sides:[{j:0,rows:i<5?[]:[{k:'risk',w:1,variance:1,mean:0,sign:1}]}]}));
 const go=()=>validate(games,false,()=>true,()=>{},10);
 const x=await go();assert.deepEqual(x,await go());
 assert.equal(x.axes.risk.halfCorrelation,null);assert.equal(x.axes.risk.players[0].halves[1],null);
 assert.equal(x.axes.press.players[0].ci,null);
 assert.equal(await validate(games,false,()=>false),null);
});
test('a neutral profile with evidence differs from missing data',()=>{
 const make=(variance)=>Array.from({length:5},()=>({me:{rows:[{k:'risk',w:1,sign:0,mean:0,variance,plus:1,minus:1,hit:0}]}}));
 assert.equal(aggregateStyle(make(.25)).risk,5);
 assert.equal(aggregateStyle(make(.01)).risk,null);
});
test('V5 archive score is unchanged, rerunning the same roots does not mutate them',async()=>{
 const g=normalize(parsePgn(pgn)),{fens}=plan(g);
 for(const i of [1,3,5])g.roots[i]=score(fens[i]);
 const snapshot=JSON.stringify(g.roots);
 const {detect}=await import('./style-study.js');
 const prev=await detect(g,active,true);
 const next=await detect(g,active);
 assert.equal(JSON.stringify(g.roots),snapshot);
 assert.deepEqual(prev,await detect(g,active,true));
 assert.deepEqual(next,await detect(g,active));
 const archive={...g,sides:[{j:1,rows:[{k:'risk',w:1,d:1,sign:1,choices:[],plus:1,minus:0,hit:1}]}]};
 assert.equal(summarize(Array(6).fill(archive),'STYLE_V5').players.C.traits.risk,7.5);
});

import {evaluate} from './research-engine.js';
test('resume an old batch across a drawn FEN with legal moves and analyse later moves',async()=>{
 const moves=[...Array(25).fill(['g1f3','g8f6','f3g1','f6g8']).flat(),'e2e4','e7e5'];
 const g=normalize({players:[{name:'a'},{name:'b'}],moves,resultRaw:'*'});
 const c=new Chess();
 for(const u of moves.slice(0,100))c.move(u);
 const drawn=c.fen();
 assert.ok(c.moves().length>1);
 assert.equal((await evaluate(drawn,{d:10,t:120})).terminal,true);
 // Simulate the checkpoint made by the old scheduler just before the error.
 g.batch={d:10,items:moves.map((_,i)=>({i,reason:'missing'}))};
 for(let i=0;i<100;i++)g.roots[i]={depth:18,stage:10,mpv:[['g1f3',0],['e2e4',0]],trail:[]};
 const seen=[];
 const pool=createPool(2,active,async(fen,limits)=>{
   seen.push(fen);
   if(fen===drawn)return evaluate(fen,limits);
   return score(fen);
 });
 assert.ok(await processGame(g,pool,active,()=>{}));
 assert.equal(g.skip[100],'draw');
 assert.equal(g.roots[100],undefined);
 assert.ok(g.roots[101]?.mpv.length);
 assert.equal(seen.length,1);
 assert.equal(g.batch,undefined);
});
test('a terminal result is not a decision, an engine failure remains visible',async()=>{
 const input=()=>normalize({...parsePgn(pgn),targets:[0]});
 const g=input();
 const pool=createPool(1,active,async fen=>fen===new Chess().fen()?{terminal:true,mpv:[]}:score(fen));
 await processGame(g,pool,active,()=>{});
 assert.equal(g.skip[0],'draw');
 assert.ok(g.roots[2].mpv.length);
 const broken=createPool(1,active,async()=>({mpv:[]}));
 await assert.rejects(processGame(input(),broken,active,()=>{}),/полуходе 1/);
});
