import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measure84,report84,tally} from './style-opportunities.js';
import {measure83,report83} from './style-norm.js';
import {report81,compact81} from './style-features.js';
import {report82} from './style-diagnostics.js';
import {summarize} from './style-series.js';
const moves='e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2'.split(' ');
const game=()=>({players:[{name:'Ada',rating:1200},{name:'Bob',rating:1280}],targets:[0],clock:'600+0',
  date:100,moves,lichess:{evaluations:moves.map(()=>({eval:0}))}});
test('an opportunity needs both options and a known played value',()=>{
  const bin=[[0,0,0,0]];
  for(const list of [[[1],[.5]],[[0],[.2]],[[null],[1]]])tally(bin,list,list[0],1);
  assert.deepEqual(bin[0],[0,0,0,0]);
  tally(bin,[[1],[.6],[0],[null]],[.6],1);
  assert.deepEqual(bin[0],[1,1,2/3,.6]);
});
test('legal screening leaves V8.3 intact, separates absent MultiPV, missing and bad moves',()=>{
  const g=game(),[{opportunity,...side}]=measure84(g);
  assert.deepEqual(side,measure83(g)[0]);
  assert.equal(opportunity.screened,1);
  assert.ok(opportunity.local.some(t=>t[0]));
  assert.equal(opportunity.engine,0);
  for(const e of [null,{eval:-500}]){
    g.lichess.evaluations[20]=e;
    assert.equal(measure84(g)[0].opportunity.verified,0);
  }
});
test('comparable engine panel must contain the move and a distinct alternative',()=>{
  const g=game();g.roots=[];
  for(const [alt,n] of [[10,1],[-300,0]]){
    g.roots[20]={mpv:[['b1d2',30],['a2a4',alt]]};
    const [s]=measure84(g);
    assert.equal(s.opportunity.engine,n);
    assert.equal(s.opportunity.pv[11][0],n);
  }
});
test('equal game weights and empty games retained in chronological halves',()=>{
  const rows=Array.from({length:10},(_,i)=>({value:i<2?[1,1,.5,1]:i<5?[0,0,0,0]:[10,0,2,0]}));
  const result=summarize(rows,0,v=>v,true);
  assert.equal(result.n,52);assert.equal(result.rate,2/7);
  assert.deepEqual(result.halves,[null,-.2]);
});
test('sparse report preserves original measurements and missing observations',()=>{
  const g=game(),rows=[{...g,sides:measure84(g)}];
  const base=report83(report82(report81(rows,rows)),rows),r=compact81(report84(base,rows));
  assert.equal(r.detector,'STYLE_V8.4');
  assert.equal(base.games[0].sides[0].opportunity,undefined);
  assert.equal(r.games[0].sides[0].opportunity.length%6,0);
  assert.equal(r.opportunities.local.overall.advance.rate,null);
});
