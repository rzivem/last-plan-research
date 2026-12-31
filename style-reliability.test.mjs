import {test} from 'node:test';
import assert from 'node:assert/strict';
import {estimate,distance88,observation,report88} from './style-reliability.js';
const model={noise:1,opening:1,player:.2};
const rows=Array.from({length:10},(_,i)=>({group:'a'+i,values:{x:{n:1,residual:.5,raw:.7}}}));
test('separate openings provide more information, GLS matches block formula',()=>{
 const a=estimate(rows,'x',5,model),b=estimate(rows.map(r=>({...r,group:'a'})),'x',5,model);
 assert.equal(a.weight,.5);assert.equal(a.effect,.25);assert.ok(Math.abs(b.weight-2/13)<1e-10);
 assert.ok(b.se>a.se);
 assert.ok(estimate(rows.slice(0,5),'x',5,model).weight<a.weight);
 assert.equal(estimate(rows,'x',5,{...model,player:0}).effect,null);
 assert.equal(estimate(rows,'missing',5,model).weight,null);
});
test('shared positive effects outrank opposite effects, no signal gives no evidence',()=>{
 const a={weight:.4,residual:.2},b={weight:.4,residual:-.2};
 assert.ok(distance88(a,a,.2)<distance88(a,b,.2));assert.equal(distance88(a,b,0),0);
});
test('compact and runtime phases agree, actual rating and platform required',()=>{
 const g={date:111,players:[{rating:1500}],clock:'600+0',prefix:['a','b','c','d'],lichess:{id:'game'}};
 const s={j:0,opening:{moves:10,pawns:3,flank:1,castle:true},opportunity:[0,0,2,1,.4,1],phases:[[],[0,3],[0,2]]};
 const a=observation(g,s);s.phases=[[],[{own:[0,3]}],[{own:[0,2]}]];
 assert.deepEqual(observation(g,s),a);assert.equal(a.values.force.raw,.3);
 assert.equal(observation({...g,clock:'900+10'},s),null);
 assert.equal(observation({...g,lichess:null},s),null);
 assert.deepEqual(report88({summary:{players:{}},games:[],opportunities:{local:{panel:[]}}}).reliability88.players,{});
});
