import {test} from 'node:test';
import assert from 'node:assert/strict';
import {events} from './style-events.js';
import {combine,eventRate,novelSpace,groupGames} from './style-axes.js';
test('no neutral substitution when evidence is missing',()=>{
  const a={games:10,n:25,delta:.25,halves:[.1,.2]},b={games:4,n:4,delta:null,halves:[.3,null]};
  assert.deepEqual(combine([a,b],'delta'),{value:null,minGames:4,minN:4,halves:[.2,null]});
});
test('unknown evaluations do not create checks or patience evidence',()=>{
  const moves='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2'.split(' ');
  const g={moves,targets:[0]};
  assert.deepEqual(events(g),[{},{}]);
  g.lichess={evaluations:moves.map(()=>({eval:0}))};
  assert.deepEqual(events(g),[{check:[1,0],wait:[1,1]},{}]);
});
test('game weights, missing halves and odd middle game',()=>{
  const data=Array.from({length:11},(_,i)=>({data:i<3?{}:{check:i<=5?[1,1]:[9,0]}}));
  const result=eventRate(data,'check');
  assert.equal(result.rate,3/8);assert.deepEqual(result.halves,[null,0]);
});
test('novel lines are side-specific and never move the split',()=>{
  const rows=Array.from({length:10},(_,i)=>({j:i>=7?1:0,prefix:Array(6).fill('a'),opportunity:[0,0,2,1,.5,1]}));
  assert.deepEqual(novelSpace(rows,['advance']),{games:3,advance:.25,territory:null});
});
test('match retained source index and use native rating group',()=>{
  const base={summary:{players:{Ada:{dated:true}}},games:Array.from({length:10},(_,i)=>({sourceIndex:i+1,date:10-i,lichess:{},players:[{name:'ADA',rating:1340,chessComRapidEstimate:800}],sides:[{j:0}]}))};
  const [g]=groupGames(base,Array.from({length:11},(_,i)=>[i]));
  assert.equal(g.rows[0].data,10);assert.equal(g.tag,'l13');
});
