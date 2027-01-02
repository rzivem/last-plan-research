import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess,DEFAULT_POSITION as startFen} from '../vendor/chess.js';
import {createAnalysis} from './analysis.js';
import {see} from '../style-v4.js';
import {detectNeutral} from '../neutral.js';
import {phaseOf} from '../openings.js';

test('same FEN, different repetition histories, including candidate',()=>{
 const a=createAnalysis(), cycles='g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8'.split(' ');
 const other='b1c3 g8f6 g1f3 b8c6 c3b1 c6b8 f3g1 f6g8'.split(' ');
 function input(moves){const b=new Chess();for(const u of moves)b.move(u);return {fen:b.fen(),history:{startFen,moves}}}
 const x=input(cycles),y=input(other);
 assert.equal(x.fen,y.fen);assert.equal(a.position(x).threefold,true);
 assert.equal(a.position(y).threefold,false);assert.equal(a.position({fen:x.fen}).threefold,null);
 for(const moves of [cycles,other])assert.deepEqual(a.candidate(input(moves.slice(0,-1)),moves.at(-1)).after,a.position(input(moves)));
 assert.throws(()=>a.position({...x,fen:startFen}));
});
test('castling, en passant, rule clock, promotion and unknown SEE',()=>{
 const a=createAnalysis();
 const f='r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 99 51';
 assert.ok(a.candidate({fen:f},'e1g1').after.fifty);
 assert.ok(!a.candidate({fen:f.replace('99','0')},'e1g1').after.fifty);
 assert.throws(()=>a.candidate({fen:f.replace('KQkq','-')},'e1g1'));
 const ep='4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1';
 assert.deepEqual(a.candidate({fen:ep},'e5d6').delta,{w:0,b:-1});
 assert.throws(()=>a.candidate({fen:ep.replace('d6','-')},'e5d6'));
 assert.equal(a.candidate({fen:'4k3/P7/8/8/8/8/8/4K3 w - - 0 1'},'a7a8q').delta.w,8);
 assert.equal(a.candidate({fen:'7k/8/2N1n3/1N3n2/3p4/1N3n2/2N1n3/K7 w - - 0 1'},'c6d4').see,null);
});
test('bounded, isolated, immutable and reversible',async()=>{
 const input={fen:startFen},a=createAnalysis({capacity:2}),b=createAnalysis();
 const x=a.candidate(input,'e2e4');
 assert.throws(()=>x.after.legal.pop());assert.throws(()=>x.before.material.w=0);
 await Promise.all(['e2e4','d2d4','c2c4'].map(async u=>{await Promise.resolve();assert.deepEqual(a.candidate(input,u),b.candidate(input,u))}));
 assert.equal(a.stats().entries,2);a.clear();assert.equal(a.stats().entries,0);assert.equal(b.stats().entries,4);
 assert.throws(()=>createAnalysis({capacity:-1}));
});
test('both colors, reversed candidate order and control evidence',()=>{
 const c=new Chess(),cold=createAnalysis({capacity:0}),warm=createAnalysis();
 for(const move of ['e4','e5','Qh5','Nf6','a3','Nxh5']){
  const fen=c.fen(),input={fen},ply=c.history().length;
  const list=c.moves({verbose:true}).map(m=>m.lan).sort();
  for(const u of list){
   const x=warm.candidate(input,u);assert.equal(x.see,see(fen,u));
   assert.deepEqual(x.before.legal,list);assert.equal(x.before.phase,phaseOf(fen,ply));
   assert.equal(x.after.fen,c.move(u).after);c.undo();
  }
  for(const u of list.reverse())assert.deepEqual(warm.candidate(input,u),cold.candidate(input,u));
  const u=c.move(move).lan,x=warm.candidate(input,u);
  assert.deepEqual(detectNeutral(x.before.fen,x.uci,{ply:x.before.ply}),detectNeutral(fen,u,{ply}));
 }
 assert.equal(cold.stats().entries,0);
});
