import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from './vendor/chess.js';
import {measure,position,keys} from './style-position.js';
import {analyze,permutation,fitReference} from './style-calibration.js';
import {reference7} from './style-reference7.js';

const sample={targets:[0,1],moves:'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7'.split(' ')};
test('colour symmetry and board geometry match chess.js',()=>{
 const c=new Chess();
 for(const u of [...sample.moves,null]){
  const p=position(c);
  if(!c.history().length)for(const k of ['space','shield','active','material','reach','contacts'])assert.equal(p.w[k],p.b[k]);
  for(let i=0;i<120;i++)if(!(i&136))for(const s of ['w','b']){
    const square='abcdefgh'[i&7]+(8-(i>>4));
    assert.equal(p[s].map[i],c.attackers(square,s).length);
  }
  if(u)c.move(u);
 }
});
test('PGN-only material, simplification and exposure remain unknown',()=>{
 const sides=measure(sample);
 assert.ok(sides[0].opening.fianchetto&&sides[0].opening.castle);
 for(const side of sides)for(const k of ['risk','simpl','material']){
  const a=side.phases[0][keys.indexOf(k)];
  assert.deepEqual(a.choice,[null,0]);assert.deepEqual(a.own,[null,0]);
 }
 assert.deepEqual(measure({...sample,targets:[1]}),[sides[1]]);
});
test('only comparable root scores count as alternatives',()=>{
 const g={targets:[0],moves:['e2e4'],roots:[{mpv:[['e2e4',20],['g1f3',10]]}]};
 const a=measure(g)[0].phases[0];
 assert.ok(a.some(r=>r.choice[1]===1));
 g.roots[0].mpv[1][1]=-500;
 assert.ok(measure(g)[0].phases[0].every(r=>!r.choice[1]));
});
test('en passant and promotion replay via legal moves, invalid data fails closed',()=>{
 const ep={targets:[0],moves:'e2e4 a7a6 e4e5 d7d5 e5d6'.split(' ')};
 assert.equal(measure(ep)[0].decisions,3);
 const promotion={targets:[0],moves:'a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2 b7a8q'.split(' ')};
 assert.ok(measure(promotion)[0].decisions);
 assert.throws(()=>measure({...ep,moves:['e2e5']}));
});
test('holdout does not affect the fitted reference, missing games never score',async()=>{
 const sides=measure(sample),g={players:[{name:'a'},{name:'b'}],sides};
 const series=Array(40).fill(g);
 const ref=fitReference(series);
 assert.deepEqual(ref,fitReference(series.map((v,i)=>i%5?v:{sides:[]})));
 const summary=analyze(series,reference7);
 assert.equal(summary.players.a.axes.material.score,null);
 assert.equal(summary.repeat.activity.r,null);
 assert.deepEqual(await permutation(series,reference7),{});
 assert.ok(Object.values(analyze([g],reference7).overall.axes).every(x=>x.score===null));
});

import {pilotScore,calibrateProfiles} from './style-calibration.js';
test('pilot preserves centre, symmetry, missing data and controls sensitivity by coverage',()=>{
 for(const key of keys){
  const score=(x,n=40,c=n)=>pilotScore(key,x,n,c).score;
  assert.equal(score(null),null);
  assert.equal(score(5),5);
  assert.equal(score(5.3,10),5.3);
  assert.equal(score(5.3,40,0),5.3);
  assert.ok(Math.abs(score(5.3)+score(4.7)-10)<1e-10);
  if(['risk','space','dynamic'].includes(key)){
    assert.ok(score(5.3)>score(5.3,20)&&score(5.3,20)>5.3);
    assert.ok(score(5.3,40,20)<score(5.3,20));
    assert.equal(score(5.3,100),score(5.3));
  }else assert.equal(score(5.3),5.3);
 }
});
test('pilot is stable across archive reloads and leaves the original diagnostics alone',()=>{
 const sides=measure(sample),series=Array(40).fill({players:[{name:'a'},{name:'b'}],sides});
 const summary=analyze(series,reference7);
 const base=structuredClone(summary);
 summary.players.a.axes.risk={score:5.25,n:40,layers:{choice:{games:40}},halves:[5.1,5.3]};
 const applied=calibrateProfiles(summary);
 assert.ok(applied.players.a.axes.risk.score>5.9);
 assert.equal(applied.players.a.axes.risk.baseScore,5.25);
 assert.deepEqual(applied.overall,base.overall);
 assert.deepEqual(applied.repeat,base.repeat);
 assert.deepEqual(calibrateProfiles(JSON.parse(JSON.stringify(applied))),JSON.parse(JSON.stringify(applied)));
});
