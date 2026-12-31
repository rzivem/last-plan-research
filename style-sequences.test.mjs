import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scoreWindow,scan,measure85,report85,comparePanels} from './style-sequences.js';
import {measure84,report84} from './style-opportunities.js';
import {report81,compact81} from './style-features.js';
import {report82} from './style-diagnostics.js';
import {report83} from './style-norm.js';
import {habits} from './style-v8.js';
const pos=()=>({w:{zone:2,attackers:1,map:[2]},b:{reach:12,map:[0]}});
const event=(i,patch={})=>({j:i%2,m:{color:i%2?'b':'w',to:i},id:i,reason:'verified',
  post:pos(),force:2,initial:0,weak:[3],pressure:[3],gain:true,gained:[0],contact:false,
  restrict:3,enemyReach:16,behind:false,threat:true,...patch});
const game=()=>({players:[{name:'Ada',rating:1200},{name:'Bob',rating:1280}],targets:[0,1],clock:'600+0',
  date:100,moves:'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8 d2f1 h7h6'.split(' '),lichess:{evaluations:Array.from({length:26},()=>({eval:0}))}});
test('full windows include every reply, use own moves and never pad the end',()=>{
  const rows=Array.from({length:16},(_,i)=>event(i));
  assert.deepEqual(scan(rows,0).audit.eligible,[7,5,1]);
  assert.deepEqual(scan(rows,1).audit.eligible,[6,4,0]);
  assert.deepEqual(scan(rows.slice(0,3),0).audit.eligible,[0,0,0]);
  for(const reason of ['unknown','loss','decided']){
    rows[2].reason=reason;
    assert.equal(scan(rows,0).audit.eligible[2],0);
  }
});
test('forced and recapture responses cannot initiate or add voluntary activity',()=>{
  for(const reason of ['forced','recapture']){
    const rows=[event(0),event(1),event(2,{reason}),event(3)];
    assert.equal(scan(rows,0).bins[0][0][1],0);
    rows[0].reason=reason;
    assert.equal(scan(rows,0).audit.eligible[0],0);
  }
});
test('same piece cannot count twice, replaced target is lost, reply can end control',()=>{
  const own=[event(0),event(2)],replies=[event(1),event(3)];
  assert.deepEqual(scoreWindow(own,replies),[true,true,true,true,null,true,null]);
  own[1].id=own[0].id;
  own[1].pressure=[4];replies[0].post.w.map[0]=0;
  own[0].behind=true;own[0].contact=true;own[1].opens=true;
  assert.deepEqual(scoreWindow(own,replies),[true,false,false,false,true,true,true]);
});
test('trade chains credited once to the initiating side and counted symmetrically',()=>{
  const rows=[event(0),...[1,2,3].map(i=>event(i,{m:{to:22,color:i%2?'b':'w',captured:'p'},opens:true}))];
  const a=scan(rows,0).audit,b=scan(rows,1).audit;
  assert.equal(a.ownChains,0);assert.equal(a.opponentChains,1);
  assert.equal(b.ownChains,1);assert.equal(b.opponentChains,0);
  assert.equal(a.opponentBreaks,1);assert.equal(b.ownBreaks,1);
});
test('fresh replay equals V8.4 cache, both colors, no V8.4 mutation',()=>{
  const g=game(),cached=measure84(g),sides=measure85(g,cached);
  assert.deepEqual(sides,measure85(g));
  assert.equal(cached[0].sequence,undefined);
  assert.deepEqual(sides.map(s=>s.sequence.audit.eligible[0]),[2,1]);
  const rows=[{...g,sides}],base=report84(report83(report82(report81(rows,rows)),rows),rows);
  const c=compact81(report85(base,rows));
  assert.equal(c.detector,'STYLE_V8.5');
  assert.equal(c.sequences.overall.eligible[0],3);
  assert.equal(c.sequences.byLength[8].overall.build.rate,null);
  assert.equal(c.sequences.byLength[8].comparison,null);
  assert.equal((c.games[0].sides[0].sequence.length-c.sequences.counters.length)%3,0);
});
test('joint identification excludes incomplete profiles in both arms',()=>{
  const players=[],a={panel:['a'],players:{}},b={panel:['b'],players:{}};
  for(let i=0;i<10;i++){
    const name='p'+i,halves=[i,i];
    players.push({name,tag:'g',p:{habits:Object.fromEntries(habits.map(k=>[k,{halves}]))}});
    a.players[name]={a:{halves}};b.players[name]={b:{halves:i?[i,i]:[null,null]}};
  }
  const r=comparePanels(players,a,b);
  assert.equal(r.players,9);assert.equal(r.chance,5);
  assert.equal(r.opportunities.top1,r.combined.top1);
});
