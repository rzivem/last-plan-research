import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare9,apply9,readBot9,exportBot9} from './style-bot9.js';
import {axes9} from './style-v9.js';
const profile=()=>exportBot9({games:40,metrics:Object.fromEntries(Object.values(axes9).flatMap(([, ...keys])=>
  keys.map(k=>[k,{n:40,games:20,same:k==='force',z:.7,weight:.5}])))},{metrics:{}});
test('portable vector contains only replicated preferences, no ID',()=>{
 const p=readBot9(JSON.parse(JSON.stringify(profile())));
 assert.equal(Object.keys(p.preferences).length,32);
 assert.equal(p.preferences.storm.value,null);
 assert.ok(p.preferences.force.value>0);
 assert.equal(p.name,undefined);
 p.preferences.force.value=2;
 assert.throws(()=>readBot9(p));
});
test('reweight only comparable choices, retain prior mass and zero probabilities',()=>{
 const a=[true,false,true].map((force,i)=>({uci:'u'+i,flags:{force}}));
 const p=profile(),prior={u0:.25,u1:.25,u2:0,other:.5};
 const after=apply9(p,a,prior);
 assert.ok(after.u0>after.u1);assert.equal(after.other,.5);assert.equal(after.u2,0);
 assert.ok(Math.abs(after.u0+after.u1-.5)<1e-10);
 assert.deepEqual(apply9(p,a,prior,0),prior);
 p.preferences.force.value=null;
 assert.deepEqual(apply9(p,a,prior),prior);
 assert.throws(()=>apply9(p,a,{u0:NaN}));
});
test('history and MultiPV quality gate exclude bad moves or mixed depth',()=>{
 const history='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7'.split(' ');
 const root={mpv:[['b1d2',30],['a2a4',10],['f3g5',-300]],depths:[13,13,13]};
 assert.deepEqual(prepare9(history,root).map(x=>x.uci),['b1d2','a2a4']);
 root.depths[1]=12;assert.deepEqual(prepare9(history,root),[]);
 assert.deepEqual(prepare9([],root),[]);
});
