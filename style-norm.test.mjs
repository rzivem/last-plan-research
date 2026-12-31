import {test} from 'node:test';
import assert from 'node:assert/strict';
import {report81,compact81,measure81} from './style-features.js';
import {report82} from './style-diagnostics.js';
import {measure83,report83} from './style-norm.js';
const moves='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2'.split(' ');
const game=()=>({players:[{name:'Ada',rating:1200},{name:'Bob',rating:1280}],targets:[0],clock:'600+0',
  date:100,moves,lichess:{evaluations:moves.map(()=>({eval:0}))}});
test('normalization preserves V8.2 and ignores estimated Chess.com ratings',()=>{
  const g=game(),[{norm,...rest}]=measure83(g);
  assert.deepEqual(rest,measure81(g)[0]);
  assert.equal(norm[0][0],1);
  assert.ok(norm.every(t=>t.every(Number.isFinite)));
  g.players[0].chessComRapidEstimate=2150;
  g.lichess.evaluations[20].eval=90;
  assert.deepEqual(measure83(g)[0].norm,norm);
});
test('no norm outside native coverage or with missing evaluations and losses',()=>{
  for(const change of [g=>delete g.lichess,g=>g.clock='900+10',g=>g.players[0].rating=2200,
    g=>g.players[0].rating=799,g=>g.lichess.evaluations.pop(),g=>g.lichess.evaluations[20].eval=-300]){
    const g=game();change(g);
    assert.equal(measure83(g)[0].norm,undefined);
  }
});
test('one vote per game, date order, sparse export and missing opportunities',()=>{
  const games=Array.from({length:10},(_,i)=>{
    const g=game(),sides=measure83(g),n=i<5?2:1;
    sides[0].norm[0]=[n,n*(i<5?1:0),n*.25];
    sides[0].norm[1]=[0,0,0];
    return {...g,sides,date:100-i};
  });
  const base=report82(report81(games,games)),r=compact81(report83(base,games));
  assert.equal(base.games[0].sides[0].context83,undefined);
  assert.deepEqual(r.games[0].sides[0].context83.slice(0,4),[0,2,1,.25]);
  const {force,storm}=r.norm.players.Ada.features;
  assert.equal(force.delta,.25);
  assert.deepEqual(force.halves,[-.25,.75]);
  assert.equal(storm.delta,null);
  assert.equal(r.norm.adjusted,null);
  assert.equal(r.norm.calibrated,false);
});
