import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from './vendor/chess.js';
import {classify810,coverage810,pilotId,readPilot,progress6,exportPilot} from './style-pilot.js';
import {concession810} from './style-risk810.js';
import {analyze810,analyze89} from './style-choices89.js';

const fen='4k3/8/8/4p3/8/3P4/8/4K3 w - - 0 11';
const sample=()=>({schema:pilotId,players:1,count:40,selector:'8.10',tasks:[{
  fen,player:'A',rating:1301,game:'game0001',i:20,j:0,half:0,sample:'random',played:'d3d4',beforeWhiteCp:10,
  result:{depth:15,depths:Array(5).fill(15),mpv:['d3d4','e1d1','e1f1','e1e2','e1f2'].map(u=>[u,0])}
}]});

test('preselection uses only board and never mutates the input',()=>{
  const c=new Chess(fen);
  assert.equal(classify810(c,c._moves()).pawn,'d3d4');
  assert.equal(c.fen(),fen);
  const x=new Chess('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 11');
  assert.equal(classify810(x,x._moves(),'d5').material,undefined);
  assert.equal(classify810(x,x._moves()).material,'e4d5');
});
test('unknown and other negative exchanges are not a safe option',()=>{
  assert.equal(concession810({piece:'p'},null),null);
  assert.equal(concession810({piece:'n'},-1),null);
  assert.equal(concession810({piece:'p',captured:'p'},-1),null);
  assert.equal(concession810({piece:'p'},0),false);
});
test('V8.9 control is unchanged, audit counts only random controls',async()=>{
  const a=sample(),r=await analyze810(a);
  assert.equal(r.audit.contact.observed,1);
  assert.equal(r.audit.contact.chosen,1);
  assert.equal(r.audit.contact.both,0);
  assert.equal((await analyze89(a)).tests.pawn,undefined);
  Object.assign(a.tasks[0],{sample:'targeted',theme:'pawn',tags:{pawn:'d3d4'}});
  const restored=await readPilot(exportPilot(a));
  assert.equal(progress6(restored).pawn,1);
  const t=await analyze810(restored);
  assert.deepEqual(t.audit,{});
  assert.equal(t.groups.pawn.features.pawn.observed,1);
  delete a.selector;
  await assert.rejects(readPilot(a));
});
test('planned coverage counts each player once and separates themes',()=>{
 const rows=[0,0,1].map(half=>({half,player:half?'Ada':'ada',theme:'pawn'}));
 rows.push({player:'Ada',half:1,theme:'exchange'});
 assert.deepEqual(coverage810(rows),{pawn:{players:1,both:1},exchange:{players:1,both:0}});
});
