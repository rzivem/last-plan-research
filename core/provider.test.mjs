import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess,DEFAULT_POSITION as startFen} from '../vendor/chess.js';
import {LocalAnalysisProvider,whiteScore} from './provider.js';
import {createAnalysis} from './analysis.js';
const p=new LocalAnalysisProvider();
const board=new Chess();board.move('e4');
const panel={source:'test',engine:'Stockfish 19 lite',perspective:'turn',limits:{multiPV:2,depth:16},
 depth:14,depths:[14,14],mpv:[['e7e5',99900],['c7c5',-25]],best:'e7e5',engineBest:'e7e5'};
const a={schema:1,kind:'before',fen:board.fen(),history:{startFen,moves:['e2e4']},candidates:['e7e5','c7c5'],panel};
const wire=x=>JSON.parse(JSON.stringify(x));
test('JSON and direct invocation preserve black candidates and mate direction',async()=>{
 const x=await p.run(wire(a));
 assert.equal(x.status,'complete');assert.deepEqual(wire(x),await p.run(a));
 assert.deepEqual(x.result.candidates[0],createAnalysis().candidate(a,'e7e5'));
 assert.deepEqual(x.result.panel.lines.map(l=>l.score),[{mateWinner:'b',mateMoves:1},{cp:25}]);
 assert.deepEqual(whiteScore(-100000,'b'),{mateWinner:'w',mateMoves:0});
 assert.equal(whiteScore(null,'w'),null);
});
test('reject inconsistent boards, engine records and future data',async()=>{
 for(const patch of [{depths:[14,15]},{depths:[14]},{best:'c7c5'},{engineBest:'c7c5'},
  {mpv:[['e7e5',0],['e7e5',0]]},{mpv:[['e7e5',0],['c7c5',1]]},
  {mpv:[['e7e5',0],['e2e4',-1]]},{mpv:[['e7e5',0],['c7c5',null]]},
  {perspective:'white'},{searchmoves:['e7e5']},{depth:17}])
   await assert.rejects(p.run({...a,panel:{...panel,...patch}}));
 for(const v of [100001,99999,Infinity,NaN,'42'])assert.throws(()=>whiteScore(v,'b'));
 for(const patch of [{continuation:[]},{played:'c7c5'},{schema:2},{history:{startFen,moves:[]}},
   {candidates:['e7e5','e7e5']},{kind:'review',played:'e7e5',continuation:['e2e4']}])
    await assert.rejects(p.run({...a,...patch}));
});
test('partial and restricted search remain distinct',async()=>{
 const short={...panel,mpv:panel.mpv.slice(0,1),depths:[14]};
 assert.equal((await p.run({...a,panel:short})).status,'partial');
 const {result}=await p.run({...a,panel:{...short,searchmoves:['e7e5']}});
 assert.equal(result.panel.scope,'restricted');assert.equal(result.panel.complete,true);
 assert.equal(result.panel.legalCount,20);
 assert.deepEqual((await p.run({...a,panel:null,history:null})).result.missing,['panel','repetition']);
});
test('changing actual continuation cannot alter candidate facts',async()=>{
 const review=continuation=>p.run({...a,kind:'review',played:'e7e5',continuation});
 const [x,y,z]=await Promise.all([review(['g1f3']),review(['d2d4']),p.run(a)]);
 assert.deepEqual(x.result.candidates,y.result.candidates);
 assert.deepEqual(y.result.candidates,z.result.candidates);
 assert.deepEqual(wire(x),x);assert.ok(!('review' in z.result));
});
test('interruption, partial response, retry and batch isolation',async()=>{
 const ctrl=new AbortController(),steps=[];
 const r=await p.run(a,{signal:ctrl.signal,onProgress:({done})=>{steps.push(done);ctrl.abort()}});
 assert.equal(r.status,'cancelled');assert.equal(r.result.candidates.length,1);assert.deepEqual(steps,[1]);
 assert.equal((await p.run(a,{signal:ctrl.signal})).result,null);
 const out=await p.batch([a,{...a,schema:-1},a]);
 assert.deepEqual(out.map(x=>x.status),['complete','error','complete']);
 assert.deepEqual(out[0],out[2]);assert.deepEqual(out[0],await p.run(a));
});
