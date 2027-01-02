import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Chess} from './vendor/chess.js';
import {see} from './style-v4.js';
import {detectNeutral} from './neutral.js';

// Exercise private branches without adding test hooks to the browser modules.
async function probe(file,names,value){
 let src=readFileSync(new URL(file,import.meta.url),'utf8')
  .replace(/from ['"](\.\/[^'"]+)['"]/g,(_,p)=>'from '+JSON.stringify(new URL(p,import.meta.url).href));
 if(value!==undefined)src=src.replace(/import \{\s*see\s*,/, 'const see=()=>'+JSON.stringify(value)+'; import {');
 return import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {'+names+'};').toString('base64'));
}
test('forced loss for the defender, EP and promotion',()=>{
 const f='5Brk/8/5KP1/8/8/3B4/8/8 w - - 0 1',c=new Chess(f);
 c.move('g7+');assert.deepEqual(c.moves(),['Rxg7']);assert.equal(see(f,'g6g7'),4);
 assert.equal(see('4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1','e2e4'),-1);
 assert.equal(see('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1','e5d6'),1);
 assert.equal(see('4k3/P7/8/8/8/8/8/4K3 w - - 0 1','a7a8q'),8);
});
test('depth and node limits are independent and reversible',async()=>{
 const {exchange}=await probe('style-v4.js','exchange');
 const c=new Chess('3rk3/8/8/8/8/8/3R4/4K3 w - - 0 1'),f=c.fen();
 const target=c._moves().find(m=>m.captured).to;
 for(const [left,depth,expected] of [[0,0,null],[96,7,null],[96,0,0]]){
   assert.equal(exchange(c,target,{left},depth),expected);assert.equal(c.fen(),f);
 }
 const deep=new Chess('7k/8/2N1n3/1N3n2/3n4/1N3n2/2N1n3/K7 w - - 0 1');
 // Eight captures reach the depth limit. The final square is not proven safe.
 const ids=detectNeutral(deep.fen(),'c6d4',{ply:2,previous:{to:'d4',piece:'n',captured:'p'}}).map(x=>x.id);
 const yes=detectNeutral('7k/8/2N5/1N6/3n4/8/8/K7 w - - 0 1','c6d4',{ply:2,previous:{to:'d4',piece:'n',captured:'p'}}).map(x=>x.id);
 assert.ok(yes.includes('10.8')&&yes.includes('25.20'));
 assert.ok(!ids.includes('10.8')&&!ids.includes('25.20'));
});
test('unknown in the alternative is not proof of prevention',async()=>{
 const c=new Chess('3rk3/8/8/8/8/8/3R4/4K3 w - - 0 1'),m=c.move('d2d8');
 for(const v of [null,-1,0,1,3]){
  const t=await probe('research-tactics.js','potentialGain,profitable,matingRecaptures',v);
  const w=await probe('weaknesses.js','sameThreat,threats',v);
  assert.equal(t.potentialGain(v,true),v===null||v>0);
  assert.equal(t.potentialGain(v,false),v!==null&&v>0);
  assert.equal(t.profitable(c,'d8'),v===null?null:v>0);
  assert.equal(t.matingRecaptures(m),v===null?undefined:null);
  const b=new Chess(m.before),u=new Set();
  assert.equal(w.threats(b,'b',u).has('d8'),v===3);
  assert.equal(u.has('d8'),v===null);
  assert.equal(w.sameThreat(b,'d2d8','fork',0,b.fen()),v===null?null:false);
 }
});
