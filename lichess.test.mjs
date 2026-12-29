import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {zstdCompressSync} from 'node:zlib';
import {parse,select,start,analyze} from './lichess-core.js';
import {Chess} from './vendor/chess.js';

const row='00008,r6k/pp2r2p/4Rp1Q/3p4/8/1N1P2R1/PqP2bPP/7K b - - 0 24,f2g3 e6e7 b2b1 b3c1 b1c1 h6c1,1866,76,95,10675,crushing hangingPiece long middlegame,https://lichess.org/game/787zsVup/black#48,,';
const p=parse(row),options={seed:42,count:10000,mode:'normal',min:0,max:5000,pop:-100,plays:0,length:1};
test('original setup is applied once, with neutral events for both colors',()=>{
 const r=analyze(p);
 assert.equal(r.taskFen,start(p));assert.equal(r.turn,'w');assert.equal(r.solution[0],'e6e7');
 assert.equal(r.line.length,6);assert.ok(r.line.every(m=>Array.isArray(m.events)));assert.equal(r.line[0].color,'b');
 assert.throws(()=>analyze({...p,moves:['a1b1','e6e7']}));
});
test('reverse keeps the other side, separates punishment, detects multiple defenses and rejects poor data',()=>{
 const root={best:'b2b1',engineBest:'b2b1',cp:100,depth:12,mpv:[['b2b1',100],['b2a1',95],['f2g3',-400]],lines:[['b2b1'],['b2a1'],['f2g3']]};
 const reply={best:'e6e7',engineBest:'e6e7',depth:12,cp:400};
 const run=()=>analyze(p,{root,reply,target:12});
 const r=run();assert.equal(r.turn,'b');assert.equal(r.taskFen,p.fen);
 assert.equal(r.solution,undefined);assert.equal(r.punishment[0],'e6e7');
 assert.equal(r.reverse.status,'candidate');assert.equal(r.reverse.defenses.length,2);
 root.depth=11;assert.equal(run().reverse.status,'inconclusive');
 root.depth=12;reply.best=reply.engineBest='e6e5';assert.equal(run().reverse.status,'review');
 root.mpv[2][1]=99;assert.equal(run().reverse.status,'rejected');
});
test('CSV and compressed input share filters, duplicates and invalid row tracking',async()=>{
 const files=[new File(['PuzzleId,FEN\r\n'+row+'\r\ninvalid\n'],'test.csv'),new File([zstdCompressSync(row)],'a.csv.zst')];
 const {tasks,stats}=await select(files,options,()=>{});
 assert.equal(tasks.length,1);assert.equal(stats.invalid,1);assert.equal(stats.duplicates,1);
 for(const filter of [{min:1900},{max:1000},{pop:96},{length:4},{plays:11000},{theme:'mate'}])
   assert.equal((await select(files,{...options,...filter},()=>{})).tasks.length,0);
});
test('built-in sample has all ten rating ranges and legal solutions in both colors',async()=>{
 const files=Array.from({length:10},(_,i)=>new File([readFileSync('lichess/'+i+'.csv.zst')],i+'.zst'));
 const {tasks,stats}=await select(files,options,()=>{});
 assert.equal(tasks.length,10000);assert.equal(stats.invalid,0);
 assert.equal(tasks.filter(t=>t.rating<800).length,1000);assert.equal(tasks.filter(t=>t.rating>=2500).length,1000);
 assert.ok(tasks.every(t=>t.rating<1000||t.moves.length>=4));
 const short=await select(files,{...options,count:10},()=>{});
 const repeat=await select(files,{...options,count:10},()=>{});
 assert.deepEqual(short.tasks,repeat.tasks);
 assert.equal(new Set(short.tasks.map(p=>[800,1000,1200,1400,1600,1800,2000,2250,2500].filter(x=>x<=p.rating).length)).size,10);
 for(const t of short.tasks)assert.equal(analyze(t).line.length,t.moves.length);
});
test('normal report can be reselected for reverse study without shifting the original position',async()=>{
 const file=new File([JSON.stringify({schema:'last-plan.lichess.v1',results:[analyze(p)]})],'old.json');
 const {tasks}=await select([file],{...options,mode:'reverse'},()=>{});
 assert.deepEqual(tasks,[p]);
});
