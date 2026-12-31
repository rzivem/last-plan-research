import {test} from 'node:test';
import assert from 'node:assert/strict';
import {separation,scoreRanks,benchmark,panels} from './style-profile.js';
import {behavior} from './style-behavior.js';
import {events} from './style-events.js';
const moves='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8'.split(' ');
test('repertoire uses own moves by color and requires complete openings',()=>{
  const g={moves,targets:[0,1]},[a,b]=behavior(g);
  assert.equal(a.line,'e2e4 g1f3 f1b5');assert.equal(b.line,'e7e5 b8c6 a7a6');
  assert.equal(a.shape,'e4 c3 d2 f2');
  assert.deepEqual(b.shortCastle,[1,1]);
  assert.deepEqual(a.longCastle,[1,0]);
  assert.equal(a.captures,undefined);
  assert.equal(behavior({...g,moves:moves.slice(0,19)})[1].line,undefined);
});
test('new observer does not alter earlier evidence',()=>{
  const g={moves,targets:[0,1],lichess:{evaluations:moves.map(()=>({eval:0}))}};
  const out=behavior(g);
  events(g).forEach((t,j)=>{for(const k in t)assert.deepEqual(out[j][k],t[k]);});
  assert.ok(out[0].again[0]>0);assert.equal(out[0].king,undefined);
});
test('empirical distributions compare shares, missing data stays missing',()=>{
  const a={games:2,counts:{a:2}};
  assert.equal(separation(a,{games:1,counts:{a:1}}),0);
  assert.equal(separation(a,{games:1,counts:{b:1}}),1);
  assert.equal(separation(a,{games:0,counts:{}}),null);
  assert.deepEqual(scoreRanks([[[0,0],[0,0]]]),{top1:1,meanRank:1.5});
});
test('same eligible players, no cross-group match, missing color excludes a profile',()=>{
  const rows=Array.from({length:10},(_,i)=>{
    const dist={games:3,counts:{[i]:3}},both=[{line:dist,shape:dist},{line:dist,shape:dist}];
    return {tag:i<5?'a':'b',rep:[both,both],...Object.fromEntries(Object.values(panels).flat().map(k=>[k,[i,i]]))};
  });
  rows[0].rep[0][0].shape.games=0;
  const r=benchmark(rows);
  assert.equal(r.players,9);assert.deepEqual(r.groupSizes,[4,5]);
  assert.equal(r.full.top1,9);assert.equal(r.expectedTop1,2);
  assert.equal(r.strategy.top1,9);assert.equal(r.repertoire.top1,9);
  rows[1].again[1]=null;assert.equal(benchmark(rows),null);
});
