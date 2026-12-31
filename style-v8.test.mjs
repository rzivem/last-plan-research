import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyze8} from './style-v8.js';
import {measure,keys} from './style-position.js';
import {draft,historyFromReport} from './style-lichess.js';
import {readFileSync} from 'node:fs';

function sample(name,date,x=1){
  const bin=(v,n)=>keys.map((k,i)=>({own:i===1?[null,0]:[v,n],choice:i===1?[-v,n]:[null,0]}));
  return {players:[{name},{name:'Verdiyan,Bagrat'}],date,clock:'900+10',
    moves:'d2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8'.split(' '),
    sides:[{j:0,decisions:14,opening:{moves:10,castle:false,pawns:3,flank:1,fianchetto:true},
      phases:[bin(0,10),bin(x,1),bin(0,3)]}]};
}
const run=a=>analyze8(a,a);
test('independent phase/channel values, missing data and no mutation',()=>{
  const games=Array.from({length:10},(_,i)=>sample(i%2?'Alice':'ALICE',i));
  const before=JSON.stringify(games);
  const a=run(games),p=a.summary.players.ALICE;
  assert.equal(a.summary.individuals,1);
  assert.equal(p.habits.castle.mean,0);
  assert.equal(p.habits.fianchetto.mean,1);
  assert.equal(p.opening.own.aggr.mean,0);
  assert.equal(p.middle.own.aggr.mean,1);
  assert.equal(p.ending.own.aggr.mean,0);
  assert.equal(p.after.own.aggr.mean,.25);
  assert.equal(p.after.own.aggr.observations,40);
  assert.equal(p.after.own.aggr.prefixes,1);
  assert.equal(p.after.choice.risk.mean,-.25);
  assert.equal(p.after.own.risk.mean,null);
  assert.equal(p.after.choice.aggr.mean,null);
  assert.equal(JSON.stringify(games),before);
});
test('equal game weights, minimum evidence and incomplete opening',()=>{
  const a=Array.from({length:5},(_,i)=>sample('Bob',i,i?0:1));
  a[0].sides[0].phases[1][0].own[1]=100;
  a[0].sides[0].opening.moves=8;
  const p=run(a).summary.players.Bob;
  assert.equal(p.middle.own.aggr.mean,.2);
  assert.equal(p.habits.castle.mean,null);
  assert.equal(p.habits.castle.games,4);
  assert.deepEqual(p.middle.own.aggr.halves,[null,null]);
  assert.equal(run(a.slice(1)).summary.players.Bob,undefined);
});
test('chronological split omits odd middle, unknown dates and constants do not imply correlation',()=>{
  const a=[1,2,3,4].flatMap(k=>Array.from({length:11},(_,i)=>sample('p'+k,10-i,i===5?0:i<5?k/8:k/4)));
  const r=run(a).summary;
  assert.deepEqual(r.players.p1.middle.own.aggr.halves,[.25,.125]);
  assert.equal(r.reliability.middle.own.aggr.r,1);
  assert.equal(r.reliability.habits.flank.r,null);
  a[0].date='????.??.??';
  const t=run(a).summary;
  assert.equal(t.reliability.middle.own.aggr.pairs,3);
  assert.equal(t.reliability.middle.own.aggr.r,null);
  assert.equal(t.players.p1.dated,false);
});
test('exclude only known mislabeled side, regardless of record order',()=>{
  const a=sample('Carlsen, Magnus','2026.06.17');
  const b=sample('Carlsen, Magnus','2026.06.18');
  a.sides.push({...a.sides[0],j:1});
  const t=run([b,a]);
  assert.equal(t.excluded.length,1);assert.equal(t.games[1].sides[0].j,1);
  assert.equal(t.summary.overall.games,2);
  assert.equal(a.sides.length,2);
});
test('real moves without engine, cohort preset, V8 history import',()=>{
  const g={...sample('Alice',1),targets:[0],lichess:{id:'abcd1234',group:1100}};
  g.players[1].name='Bob';
  const m={players:g.players,lichess:g.lichess,sides:measure(g)};
  const t=analyze8([m],[g]);
  assert.equal(t.summary.overall.after.own.aggr.observations,0);
  assert.equal(t.summary.overall.opening.choice.risk.observations,0);
  assert.equal(historyFromReport(t).names.size,2);
  const d=draft(1100,1400,10,40);
  assert.equal(Object.keys(d.groups).length*d.people*d.count,1600);
  assert.equal(d.historyStrict,true);
});
test('page provides every static UI binding once',()=>{
  const html=readFileSync(new URL('style-study.html',import.meta.url),'utf8');
  const ids=Array.from(html.matchAll(/ id="([^"]+)"/g),m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const name of ['style-lab.js','style-ui.js']){
    const js=readFileSync(new URL(name,import.meta.url),'utf8');
    for(const [,id] of js.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),id);
  }
});
test('a completed V7 record is reusable without database writes or rerunning the board',async t=>{
  const nodes=new Map();
  class Node {
    constructor(){this.children=[];this.value='';}
    append(child){this.children.push(child);}
    replaceChildren(){this.children=[];}
    add(option){if(!this.children.length)this.value=option.value;this.append(option);}
  }
  const get=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
  const rows=Array.from({length:10},(_,i)=>sample('Alice',i));
  const result=value=>{
    const r={result:value};queueMicrotask(()=>r.onsuccess());return r;
  };
  const db={transaction:(store,mode)=>{
    assert.equal(mode,undefined);
    return {objectStore:()=>({get:()=>result({summary:{},games:rows})})};
  }};
  globalThis.document={createElement:()=>new Node(),getElementById:get};
  globalThis.Option=class {constructor(title,value){this.value=value;}};
  globalThis.indexedDB={open:()=>result(db)};
  t.after(()=>{for(const k of ['document','Option','indexedDB'])delete globalThis[k];});
  const {showLab,study}=await import('./style-lab.js');
  const run={id:'cache',done:10};
  const games=rows.map(r=>({...r,moves:['no replay']}));
  showLab(run,games);
  let status;
  await study(run,games,()=>true,x=>status=x,'V8');
  assert.match(status,/10 партий/);
  assert.equal(get('v8File').hidden,false);
  assert.ok(get('v8Results').children.length);
  showLab({...run,id:'other'},games);
  assert.equal(get('v8File').hidden,true);
  assert.equal(get('v8Results').children.length,0);
});
