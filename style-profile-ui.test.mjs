import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measure84} from './style-opportunities.js';

test('V8.7 shares the V8.5 cache, resumes and keeps profile layers separate',async t=>{
  const nodes=new Map();
  class Node {
    constructor(){this.children=[];this.value='';}
    append(child){this.children.push(child);}
    replaceChildren(){this.children=[];}
    add(option){if(!this.children.length)this.value=option.value;this.append(option);}
  }
  const get=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
  const reply=value=>{
    const r={result:value};queueMicrotask(()=>r.onsuccess());return r;
  };
  const writes=new Map();
  const g={players:[{name:'Ada',rating:1200},{name:'Bob',rating:1280}],targets:[0],clock:'600+0',
    date:100,moves:'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8'.split(' '),lichess:{evaluations:Array.from({length:24},()=>({eval:0}))}};
  const sides=measure84(g),games=Array.from({length:10},(_,i)=>({...g,date:i}));
  const cache=games.map(x=>({...x,sides}));
  const db={transaction:()=>{
    const tx={objectStore:()=>({
      get:id=>reply(id.startsWith('features84/')?{games:cache}:writes.get(id)),
      put:(value,id)=>{writes.set(id,structuredClone(value));queueMicrotask(()=>tx.oncomplete());}
    })};return tx;
  }};
  globalThis.document={createElement:()=>new Node(),getElementById:get};
  globalThis.Option=class {constructor(title,value){this.value=value;}};
  globalThis.indexedDB={open:()=>reply(db)};
  t.after(()=>{for(const k of ['document','Option','indexedDB'])delete globalThis[k];});
  const {showLab,study}=await import('./style-lab.js');
  const run={id:'cache',done:10};
  showLab(run,games);
  let on=true;
  await study(run,games,()=>on,s=>{if(s.includes('3 из'))on=false;},'V8.7');
  const [id]=writes.keys();
  assert.ok(id.startsWith('features85/'));
  assert.equal(writes.get(id).games.length,3);
  assert.equal(get('v8File').hidden,true);
  await study(run,games,()=>true,()=>{},'V8.7');
  assert.equal(writes.get(id).games.length,10);
  assert.equal(writes.size,2);
  assert.equal(sides[0].sequence,undefined);
  assert.equal(get('v8File').hidden,false);
  const walk=node=>[node,...(node.children||[]).flatMap(walk)];
  const view=()=>walk(get('v8Results'));
  assert.ok(view().some(x=>x.textContent?.includes('поведенческий профиль')));
  const [person,scope,channel]=view().filter(x=>x.onchange);
  const hasSeries=()=>view().some(x=>x.textContent?.includes('Последовательности'));
  assert.ok(hasSeries());
  person.value='Ada';person.onchange();
  assert.ok(hasSeries());
  assert.ok(view().some(x=>x.textContent?.includes('Белыми · 10 партий')));
  assert.ok(view().some(x=>x.textContent?.includes('e2e4 g1f3 f1b5')));
  await study(run,games,()=>true,()=>{},'V8.6');
  assert.equal(writes.size,3);
  assert.ok(!view().some(x=>x.textContent?.includes('поведенческий профиль')));
  assert.ok(view().some(x=>x.textContent?.includes('проверка характеристик')));
  await study(run,games,()=>true,()=>{},'V8.7');
  assert.equal(writes.size,3);
  assert.ok(view().some(x=>x.textContent?.includes('поведенческий профиль')));
  const [,phase,mode]=view().filter(x=>x.onchange);
  phase.value='middle';phase.onchange();
  assert.ok(!hasSeries());
  phase.value='after';mode.value='choice';mode.onchange();
  assert.ok(!hasSeries());
});
