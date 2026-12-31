import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stability,identify,overlaps,report82} from './style-diagnostics.js';
import {habits} from './style-v8.js';
import {measure81,report81,compact81} from './style-features.js';
const series=fn=>Array.from({length:12},(_,i)=>({tag:i<6?'a':'b',...fn(i)}));
test('rating differences alone cannot produce repeatability',()=>{
  const data=series(i=>({pair:i<6?[1,2]:[2,3]}));
  assert.equal(stability(data).r,null);
  assert.equal(stability(data.slice(0,7)).players,6);
});
test('shuffle test preserves pairs, direction, missingness and reproducibility',()=>{
  const data=series(i=>({pair:[i,i*3]}));
  const result=stability(data);
  assert.deepEqual(result,stability(data));
  assert.ok(result.p<.01);
  assert.ok(result.leaveOneOut[0]>.999);
  assert.equal(stability(data.slice(0,6)).p,null);
  assert.equal(stability(series(i=>({pair:[i,-i]}))).p,1);
  data[0].pair[1]=null;
  assert.equal(stability(data).players,11);
});
test('a same-game correlation alone is insufficient for merging',()=>{
  const rows=series(i=>({a:[i,i%6===0||i%6===5?1:0]}));
  for(const t of rows)t.b=t.a;
  assert.equal(overlaps(rows,['a','b'])[0].candidate,false);
  for(const t of rows)t.a[1]=t.a[0];
  assert.equal(overlaps(rows,['a','b'])[0].candidate,true);
});
const demo=()=>series(i=>({a:[i,i],b:[-i,-i],...Object.fromEntries(habits.map(k=>[k,[i,i]]))}));
test('same opponents in each benchmark, clusters learned only from early games',()=>{
  const data=demo(),m=identify(data,['a','b']);
  assert.equal(m.clusters.length,1);
  assert.equal(m.balanced.top1,12);
  assert.equal(m.chance,3.5);
  for(const t of data)t.b[1]=0;
  assert.deepEqual(identify(data,['a','b']).clusters,m.clusters);
  data[1].castle[1]=null;
  assert.equal(identify(data,['a','b']).players,11);
});
test('ties use fractional credit and midrank within groups',()=>{
  const data=demo();
  for(const t of data)t.a[1]=1;
  const m=identify(data,['a']);
  assert.equal(m.style.meanRank,m.chance);
  assert.ok(Math.abs(m.style.top1-2)<1e-10);
});
test('V8.2 compact export retains missing data and excludes cross-band players from tests',()=>{
  const g={players:[{name:'Ada',rating:1234},{name:'Bob'}],targets:[0],moves:['e2e4','e7e5'],date:1,lichess:{}};
  const sides=measure81(g),games=Array.from({length:10},(_,i)=>({...g,date:i,sides}));
  const run=()=>compact81(report82(report81(games,games)));
  const out=run();
  assert.equal(out.detector,'STYLE_V8.2');
  assert.equal(out.diagnostics.players,1);
  assert.equal(out.diagnostics.tests.after.choice.tests.trade.q,null);
  games[0].players=[{name:'Ada',rating:1300},g.players[1]];
  assert.equal(run().diagnostics.players,0);
});
