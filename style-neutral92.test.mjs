import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from './vendor/chess.js';
import {label92,observe92,summarize92,motifs92,contrast92} from './style-neutral92.js';

test('neutral alternatives use only legal board events, no future or error grade',()=>{
 const fen='k7/8/8/8/4n3/8/8/3Q3K b - - 0 1';
 assert.deepEqual(label92(fen,'e4f2',21).fork,['1.1']);
 const c=new Chess(fen),options=[{uci:'e4f2'},{uci:'e4d6'}],bin={};
 observe92({c,i:21,u:'e4f2',options,bin});
 assert.deepEqual(bin.details.fork,[[1,.5]]);
 assert.equal(c.fen(),fen);
 assert.deepEqual(label92(fen,'e4e6',21),{});
});
test('equivalent IDs supply a single binary observation',()=>{
 const c=new Chess('7k/8/8/8/8/8/P7/R3K3 w - - 0 15'),bin={};
 const tags=observe92({c,i:28,u:'a1b1',options:[{uci:'a1b1'},{uci:'e1d1'}],bin});
 assert.deepEqual(tags[0].file,['14.11','15.1']);
 assert.deepEqual(bin.details.file,[[1,.5]]);
});
test('no contrast, unknown action and sparse games do not imply neutrality',()=>{
 const bin={date:1,band:'l12'};
 contrast92(bin,'pin',[true,true],0);contrast92(bin,'pin',[null,false,true],0);
 assert.equal(bin.details,undefined);
 contrast92(bin,'pin',[true,false],1);
 const r=summarize92(new Map([['a',[bin]]]),motifs92);
 assert.equal(r.players.a.metrics.pin.delta,null);
 assert.equal(r.overall.pin.n,1);
 assert.equal(r.tests.pin.p,null);
});
