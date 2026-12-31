import test from 'node:test';
import assert from 'node:assert/strict';
import {alternatives89,contrast89,analyze89} from './style-choices89.js';
import {pilotId} from './style-pilot.js';

const fen='4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 11';
const moves=alternatives89(fen);
const mpv=['e4d5','e4e5','e1d1','e1f1','e1d2'].map((u,i)=>[u,-10*i]);
function sample(){
  return {schema:pilotId,players:1,count:40,tasks:[{game:'abc12345',player:'Test',i:20,j:0,rating:1200,
    fen,beforeWhiteCp:0,played:'e4d5',half:0,sample:'random',result:{depth:14,depths:Array(5).fill(14),mpv:structuredClone(mpv)}}]};
}
test('pawn contact and material capture are distinct',()=>{
  assert.equal(moves.find(x=>x.u==='e4d5').material,true);
  assert.equal(moves.find(x=>x.u==='e4e5').tension,true);
  assert.equal(moves.find(x=>x.u==='e1f1').tension,false);
  assert.equal(contrast89(moves,'e1f1','exchange'),null);
});
test('unknown never becomes refusal',()=>{
  const a=[true,false,null].map((attack,u)=>({attack,u}));
  assert.deepEqual(contrast89(a,2,'attack'),{fraction:.5,action:null});
  assert.equal(contrast89(a.slice(1),1,'attack'),null);
});
test('pilot uses independent strata and no score, checks depth and actual move',async()=>{
  const a=sample(),r=await analyze89(a);
  assert.equal(r.groups.random.features.material.chosen,1);
  assert.equal(r.groups.random.features.material.expected,.2);
  assert.equal(r.tests.material.r,null);
  assert.equal(r.settings.recaptures,'unknown');
  const t=a.tasks[0];t.sample='targeted';t.theme='material';t.tags={material:t.played};
  t.played='e1f2';
  const b=await analyze89(a);
  assert.equal(b.groups.material.features.material.comparable,1);
  assert.equal(b.groups.material.features.material.observed,0);
  assert.equal(b.groups.random.total,0);
  t.result.depth=11;t.result.depths.fill(11);
  assert.equal((await analyze89(a)).groups.material.low,1);
  t.result.pending=true;await assert.rejects(analyze89(a),/Заверши/);
});
test('a sole good move and a decided position are not choices',async()=>{
  const a=sample(),r=a.tasks[0].result;
  r.mpv[0][1]=100;
  assert.equal((await analyze89(a)).groups.random.features.material.observed,0);
  r.mpv.forEach(x=>x[1]=1000);
  assert.equal((await analyze89(a)).groups.random.features.material.comparable,0);
});
test('full sources remove a recapture even as an unplayed alternative',async()=>{
  const {Chess}=await import('./vendor/chess.js');
  const moves='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 e5d4 c3d4'.split(' ');
  const c=new Chess();for(const u of moves.slice(0,20))c.move(u);
  const a=sample(),t=a.tasks[0];t.fen=c.fen();t.played='c3d4';
  t.result.mpv=['c3d4','f3d4','b3c2','a2a3','a2a4'].map(u=>[u,0]);
  const games=Array.from({length:40},(_,i)=>({moves,date:i,clock:'600+0',targets:[0],
    players:[{name:'test',rating:1200},{name:'opp'+i,rating:1210}],
    lichess:{id:i?'xyz'+String(10000+i):t.game,evaluations:[]}}));
  const result=await analyze89(a,undefined,undefined,[games]);
  assert.equal(result.rows[0].recaptureSquare,'d4');
  assert.deepEqual(result.rows[0].signals,{});
  t.half=1;
  await assert.rejects(analyze89(a,undefined,undefined,[games]),/исходная/);
});
test('all V8.9 controls are bound',async()=>{
  const {readFileSync}=await import('node:fs');
  const html=readFileSync('style-study.html','utf8');
  for(const [,id] of readFileSync('style-pilot-ui.js','utf8').matchAll(/'(choices\w+)'/g))
    assert.ok(html.includes('id="'+id+'"'),id);
});
