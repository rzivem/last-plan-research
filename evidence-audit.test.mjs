import test from 'node:test';
import assert from 'node:assert/strict';
import {evidence,compare,audit} from './evidence-audit.js';
import {measure} from './realization.js';
const e={ply:0,loss:20,weight:2,cause:'hanging',allocations:[{cause:'hanging',fraction:.8},{cause:'queen',fraction:.2}]};
const r={status:'partial',practicalWeight:1.4,retained:.62};
const d={confidence:'baseline',cause:'hanging'};
test('split reasons do not duplicate damage',()=>{
 const x=evidence(e,d,r);
 assert.equal(x.unassigned,0);assert.equal(x.priority,1.4);
 assert.throws(()=>evidence({...e,allocations:[...e.allocations,...e.allocations]},d,r));
 assert.throws(()=>evidence(e,d,{...r,practicalWeight:3}));
});
test('uncertainty separates statistics, label, and task',()=>{
 const x=evidence({...e,cause:'unknown'},{confidence:'probable',cause:'missedGainV7'},r);
 assert.equal(x.unassigned,.5);assert.equal(x.statistics,true);assert.equal(x.comment,false);assert.equal(x.task,false);
 for(const confidence of ['review','unknown','hypothesis','legacy']){
  const y=evidence(e,{confidence},r);
  assert.equal(y.unassigned,1);assert.equal(y.objective,2);assert.equal(y.priority,null);
 }
});
test('end and complete recovery keep different weights and neither proves a training need',()=>{
 const g={moves:['e2e4','e7e5'],analysis:{whiteCp:[0,-500,0]}};
 const back=evidence(e,d,measure(g,e));
 const end=evidence(e,d,measure({...g,moves:['e2e4']},e));
 assert.equal(back.retained,0);assert.equal(back.practical,.8);
 assert.equal(end.retained,null);assert.equal(end.practical,2);
 assert.ok(!end.task&&!back.task);
});
test('paired denominator excludes unnamed events from label comparison',()=>{
 const rows=new Map([[1,{original:'fork'}],[2,{original:null}]]);
 assert.deepEqual(compare({rows},{rows}),{before:2,after:2,retained:2,bothNamed:1,sameName:1});
 assert.throws(()=>audit([{id:1,sides:[]},{id:1,sides:[]}]));
});
