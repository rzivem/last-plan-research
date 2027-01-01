import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from './vendor/chess.js';
import {line93,riskStudy93,gap93} from './style-risk93.js';

const start=new Chess().fen();
const quiet='e2e4 e7e5 g1f3 b8c6 f1c4 g8f6'.split(' ');
const other='d2d4 d7d5 g1f3 g8f6 c2c4 e7e6'.split(' ');
test('short, wrong-root or illegal lines never imply a safe result',()=>{
 for(const line of [null,quiet.slice(0,3),other,[...quiet.slice(0,5),'a1a8']]){
   const x=line93(start,'e2e4',line);
   assert.equal(x.deficit,null);
   assert.equal(x.swing,null);
 }
 assert.equal(line93(start,'e2e4',quiet).deficit,false);
 assert.equal(line93(start,'e2e4',quiet).recovery,null);
});
test('immediately recaptured rook is not sustained instability',()=>{
 const fen='r6k/1r6/8/8/8/8/8/R5K1 w - - 0 20';
 const r=line93(fen,'a1a8','a1a8 b7b8 g1f2 b8a8 f2e3 h8g7'.split(' '));
 assert.equal(r.swing,true);
 const swap=line93('r5rk/8/8/8/8/8/8/R3K3 w - - 0 20','a1a8','a1a8 g8a8 e1f2 h8g7 f2e3 g7f6'.split(' '));
 assert.equal(swap.swing,true);
 assert.equal(swap.pairedSwing,false);
 assert.equal(swap.deficit,false);
});
test('a black mover has the same deficit sign as white',()=>{
 const fen='7k/8/8/8/4P3/3p4/8/K7 b - - 0 20';
 const x=line93(fen,'d3d2','d3d2 a1b2 d2d1q b2c3 h8g7 c3c4'.split(' '));
 assert.equal(x.deficit,false);
});
function score(fen,gap){
 const mpv=new Chess(fen).moves({verbose:true}).slice(0,5).map((m,i)=>[m.lan,i?-gap:0]);
 return {mpv,depth:14,mpvDepths:mpv.map(()=>14),best:mpv[0][0],engineBest:mpv[0][0]};
}
test('future alternatives require complete same-depth legal ranks',()=>{
 const r=score(start,100);assert.ok(gap93(start,r).gap>5);
 r.mpvDepths[1]=12;assert.equal(gap93(start,r),null);
 assert.equal(gap93(start,{...score(start,100),engineBest:'wrong'}),null);
});
test('followup uses all candidate branches, default off and incomplete search excluded',async()=>{
 for(const [limit,low] of [[0,false],[8,true],[8,false]]){
   const study=riskStudy93(limit),bin={date:1,band:'l15'},c=new Chess();
   study.observe({c,root:{lines:[other,quiet]},bin,i:20,options:[{uci:'e2e4'},{uci:'d2d4'}],u:'e2e4'},[{},{}]);
   const pool={pass:async(fens,ids,config,save)=>{
     assert.equal(fens.length,2);
     for(const i of ids){
       const r=score(fens[i],i?0:100);
       if(i&&low)r.depth=9;
       save(i,r);
     }
   }};
   const report=await study.finish(new Map([['a',[bin]]]),()=>true,()=>{},limit?pool:null);
   assert.equal(report.overall.precision.n,limit&&!low?1:0);
   assert.equal(report.overall.precision.chosen,limit&&!low?1:0);
 }
});
test('a panel with an unresolved swing never borrows the previous decision',()=>{
 const s=riskStudy93(),bin={};
 assert.throws(()=>riskStudy93(9));
 const e={c:new Chess(),root:{lines:[quiet,other]},bin,i:20,options:[{uci:'e2e4'},{uci:'d2d4'}],u:'e2e4'};
 bin.details={swing:[[1,.5]],pairedSwing:[[1,.5]]};
 s.observe(e,[{},{}]);
 assert.equal(bin.details.swing.length,1);
});
