import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_POSITION} from '../vendor/chess.js';
import {createAnalysis} from './analysis.js';
import {planSelection,capturePass} from './continuations.js';
const p=createAnalysis().position({fen:DEFAULT_POSITION});
const panel={source:'test',engine:'Stockfish 19',limits:{multiPV:2},depth:12,depths:[12,12],
 mpv:[['e2e4',20],['d2d4',17]],best:'e2e4',engineBest:'e2e4',perspective:'turn'};
const lines=['e2e4 e7e5 g1f3 b8c6 f1c4 g8f6','d2d4 d7d5 c2c4 e7e6 b1c3 g8f6'].map(x=>x.split(' '));
test('preselected controls survive suspicion, ordinary positions omit extras',()=>{
 const draws=[.2,.7,.8],plan=planSelection(3,{rate:.3,random:()=>draws.shift(),thematic:[2]});
 assert.throws(()=>plan[0].random=false);
 assert.equal(capturePass(plan[1],p,panel,lines),null);
 const x=capturePass(plan[0],p,panel,lines,{passId:'a',suspected:true});
 assert.deepEqual(x.reasons,['ordinary','random','suspected']);assert.ok(x.complete6);
 assert.deepEqual(capturePass(plan[2],p,panel,lines,{passId:'b'}).reasons,['ordinary','thematic']);
});
test('mixed depths, root swaps, cancellation and missing alternatives',()=>{
 const [sel]=planSelection(1,{rate:1});
 const save=(root,ls)=>capturePass(sel,p,root,ls,{passId:'a'});
 assert.throws(()=>save({...panel,depths:[12,14]},lines));
 assert.throws(()=>save(panel,[...lines].reverse()));
 assert.throws(()=>save(panel,lines.slice(0,1)));
 assert.throws(()=>save(panel,[['e2e4','e2e4'],lines[1]]));
 assert.equal(save(panel,[['e2e4'],lines[1]]).complete6,false);
 assert.equal(capturePass(sel,p,panel,lines,{signal:{aborted:true}}),null);
});
import {continuationCache} from './continuations.js';
test('byte and entry limits, repeated insert, identity and detached reads',()=>{
 const input={fen:p.fen,history:{startFen:p.fen,moves:[]}};
 const [sel]=planSelection(1,{rate:1});
 const x=capturePass(sel,p,panel,lines,{passId:'a'});
 const cache=continuationCache({maxEntries:1});
 assert.ok(cache.put(input,x));const size=cache.stats().bytes;
 assert.ok(cache.put(input,x));assert.equal(cache.stats().bytes,size);
 cache.get(input,x).lines[0].pop();assert.deepEqual(cache.get(input,x),x);
 assert.equal(cache.get({...input,history:null},x),null);
 assert.equal(cache.get({...input,history:{startFen:p.fen,moves:['g1f3']}},x),null);
 for(const patch of [{engine:'other'},{depth:15},{searchmoves:['d2d4']},{complete:false},{limits:{multiPV:4}}])
  assert.equal(cache.get(input,{...x,root:{...x.root,...patch}}),null);
 assert.equal(cache.get(input,{...x,complete6:false}),null);
 const tight=continuationCache({maxBytes:size-1});
 const base=structuredClone(input);assert.equal(tight.put(input,x),false);assert.deepEqual(input,base);
 cache.put(input,{...x,passId:'b'});assert.equal(cache.get(input,x),null);
});
