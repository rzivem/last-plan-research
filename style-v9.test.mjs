import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from './vendor/chess.js';
import {axis9,metric9} from './style-v9.js';
import {candidates9,panel9,uci9,contrasts9,collect9} from './style-risk9.js';
test('material concessions count as one risk family and absence stays unknown',()=>{
 const keys=['exposure','replies','pawnCost','pieceCost'],v={weight:.4,z:.5};
 const data={pawnCost:v,pieceCost:v};
 assert.equal(axis9(keys,data,true).score,null);
 assert.ok(axis9(keys,{...data,replies:v},true).score>5);
 assert.equal(metric9({n:100,games:4,delta:1},[0,1]).z,null);
 const row={n:60,games:20,delta:.4,halves:[.4,.4]};
 assert.ok(metric9(row,[0,1]).weight>metric9({...row,halves:[.4,-.4]},[0,1]).weight);
});
test('a pawn allowed en prise is separate from other costs, board restored',()=>{
 const fen='4k3/8/8/4p3/8/3P4/8/4K3 w - - 0 11',c=new Chess(fen);
 const legal=c._moves(),root={mpv:[['d3d4',0],['e1d1',0]]};
 const moves=panel9(c,legal,null,root,'d3d4');
 const options=candidates9(c,legal,moves);
 assert.equal(c.fen(),fen);
 assert.equal(contrasts9(options,'d3d4').pawnCost,.5);
 assert.equal(contrasts9(options,'d3d4').pieceCost,undefined);
 assert.deepEqual(panel9(c,legal,null,root,'e1f1'),[]);
 root.mpv[1][1]=-300;
 assert.deepEqual(panel9(c,legal,null,root,'d3d4'),[]);
 assert.equal(uci9(moves[0]),'d3d4');
});
test('no MultiPV cannot generate evidence',async()=>{
 const base={games:[{sourceIndex:0,players:[{name:'Ada'}],sides:[{j:0}]}]};
 const data=await collect9(base,[{moves:[]}]);
 assert.equal(data.audit.panels,0);
 assert.deepEqual(data.rows.get('ada')[0].metrics,{});
});
