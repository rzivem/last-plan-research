import {test} from 'node:test';
import assert from 'node:assert/strict';
import {featureKeys,choiceOnly,quality,measure81,report81,compact81} from './style-features.js';
const game=(str,targets=[0,1])=>({players:[{name:'Ada'},{name:'Bob'}],targets,moves:str.split(' '),date:100,clock:'600+0'});
const field=(s,k,p=0)=>s.phases[p][featureKeys.indexOf(k)];
test('Lichess uses White POV, MultiPV mover POV. Missing information is explicit',()=>{
  const g={lichess:{evaluations:[{eval:0},{eval:150},{eval:0},{mate:-2}]}};
  assert.equal(quality(g,0),'unknown');
  assert.equal(quality(g,1),'loss');
  assert.equal(quality(g,2),'loss');
  assert.equal(quality(g,3),'verified');
  assert.equal(quality(g,4),'decided');
  const g2={roots:[,{mpv:[['a',10],['b',-100]]}]};
  assert.equal(quality(g2,1,'b'),'loss');
  assert.equal(quality(g2,1,'a'),'verified');
});
test('recaptures and evasions are not independent preferences',()=>{
  const g=game('e2e4 d7d5 e4d5 d8d5 b1c3 d5e6 f1e2');
  const [a,b]=measure81(g);
  assert.equal(b.audit.recapture,1);
  assert.equal(a.audit.forced,1);
  assert.equal(b.decisions,2);
  assert.equal(field(a,'breaks').own[0],1/3);
  assert.equal(field(a,'breaks').choice[1],0);
  for(const key of choiceOnly)assert.deepEqual(field(a,key).own,[null,0]);
});
test('only observed alternatives with distinct features yield choice evidence',()=>{
  const g=game('e2e4',[0]);
  g.roots=[{mpv:[['e2e4',15],['g1f3',10],['d2d4',-200]]}];
  const [a]=measure81(g);
  assert.equal(a.audit.compared,1);
  assert.deepEqual(field(a,'advance').choice,[1,1]);
  assert.deepEqual(field(a,'trade').choice,[null,0]);
  g.roots[0].mpv[1][1]=-200;
  assert.equal(measure81(g)[0].audit.compared,0);
});
test('loss and decided filters still replay the game and count habits',()=>{
  const g=game('e2e4 e7e5 g1f3 b8c6');
  g.lichess={evaluations:[{eval:0},{eval:800},{eval:780},{eval:750}]};
  const [a,b]=measure81(g);
  assert.equal(a.audit.decided,1);assert.equal(b.audit.loss,1);
  assert.equal(b.opening.moves,2);assert.equal(b.decisions,0);
});
test('compact export preserves component order, denominators and missing contrasts',()=>{
  const g=game('d2d4 d7d5 c2c4 e7e6');
  const m={players:g.players,sides:measure81(g)};
  const r=report81([m],[g]),c=compact81(r);
  assert.equal(c.detector,'STYLE_V8.1');
  assert.equal(c.summary.audit.unknown,4);
  const a=c.games[0].sides[0].phases[0];
  for(let i=0;i<a.length;i+=5){
    const [k,n,x,nc,xc]=a.slice(i,i+5);
    assert.equal(n,field(m.sides[0],c.axes[k]).own[1]);
    assert.ok(Number.isFinite(x));assert.equal(nc,0);assert.equal(xc,null);
  }
  assert.equal(c.summary.overall.after.own.force.mean,null);
});
