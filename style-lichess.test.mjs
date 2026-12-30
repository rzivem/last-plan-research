import test from 'node:test';
import assert from 'node:assert/strict';
import {convert,draft,take,complete,enqueue,collect} from './style-lichess.js';
import {normalize} from './style-study.js';
import {measure} from './style-position.js';

const now=Date.now();
const player=(name,rating)=>({user:{name},rating});
const game=(id='a1234567',rating=1234)=>({id,rated:true,variant:'standard',speed:'rapid',createdAt:now,
  clock:{initial:600,increment:0},status:'resign',players:{white:player('Alice',rating),black:player('Bob',rating+1)},
  moves:'e4 e5 Nf3 Nc6',analysis:[{eval:0},{eval:-1},{eval:2},{mate:-5}]});
test('both ratings, analysed only, no fake alternatives, reimport',()=>{
  const d=draft(1200,1200,1,1);
  const g=convert(game(),d,'bob');
  assert.deepEqual(g.targets,[1]);
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(g))).lichess,g.lichess);
  assert.deepEqual(g.roots,[]);
  assert.equal(measure(g)[0].phases[0][1].choice[1],0);
  for(const patch of [{rated:false},{analysis:[]},{analysis:[{}]},{analysis:game().analysis.slice(1)},
    {analysis:[{eval:null},...game().analysis.slice(1)]},{clock:{initial:600,increment:1}},
    {variant:'chess960'},{status:'started'},{createdAt:0},{moves:'e4 e5 Nf3 Nh1'},
    {players:{...game().players,black:player('Bob',1300)}}])
    assert.equal(convert({...game(),...patch},d,'alice'),undefined);
  for(const title of ['BOT','GM']){
    const row=game();row.players.black.user.title=title;
    assert.equal(convert(row,d,'alice'),undefined);
  }
  const row=game();row.players.white.provisional=true;
  assert.equal(convert(row,d,'alice'),undefined);
});
test('strict series, quotas and historical IDs',()=>{
  const d=draft(1200,1300,1,2),seen=new Set(['z1234567']);
  take(d,'alice',[game(),game(),game('z1234567')],seen);
  assert.equal(d.games.length,0);
  take(d,'bob',[game(),game('a1234568'),game('a1234569')],seen);
  assert.equal(d.games.length,2);
  assert.ok(!complete(d));
  take(d,'carol',[game('b1234567',1320),game('b1234568',1320)].map(g=>{
    g.players.white.user.name='Carol';return g;
  }),seen);
  assert.ok(complete(d));
  assert.deepEqual(d.groups,{1200:1,1300:1});
  assert.throws(()=>draft(1300,1200,1,1));
  assert.throws(()=>draft(400,2000,100,60));
});
test('API query and cancellation-safe queue',async t=>{
  const d=draft(1200,1200,1,1);
  enqueue(d,[['Alice',null],['ALICE',null]]);
  assert.equal(d.queue.length,1);
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.match(url,/analysed=true/);assert.match(url,/evals=true/);
    assert.equal(opts.headers.Accept,'application/x-ndjson');
    return new Response(JSON.stringify(game())+'\n');
  });
  const a=new AbortController();a.abort();
  await assert.rejects(collect(d,new Set(),a.signal,()=>{},()=>{}));
  assert.equal(d.queue.length,1);
  await collect(d,new Set(),new AbortController().signal,()=>{},()=>{});
  assert.ok(complete(d));
});
import {archiveRow,collectFiles} from './style-lichess.js';
test('streamed database PGN, duplicate, skipped middle eval, mate and balanced sides',async()=>{
  const text=`[Event "Rated Rapid game"]
[Site "https://lichess.org/12345678"]
[UTCDate "${new Date(now).toISOString().slice(0,10).replaceAll('-','.')}"]
[White "Alice"]
[Black "Bob"]
[WhiteElo "1210"]
[BlackElo "1299"]
[Result "0-1"]
[TimeControl "600+0"]
[Termination "Normal"]

1. f3 { [%eval -0.75] [%clk 0:10:00] } 1... e5 { [%eval -0.5] } 2. g4?? { [%eval #-1] } 2... Qh4# 0-1
`;
  const d=draft(1200,1200,1,2);
  assert.equal(convert(archiveRow(text.replace('[%eval -0.5]','')),d,'alice'),undefined);
  const f=new File([text,text,text.replace('12345678','abcdefgh')], 'a.pgn');
  await collectFiles(d,[f],new Set(),new AbortController().signal,()=>{},()=>{});
  assert.ok(complete(d));
  assert.deepEqual(d.games[0].lichess.evaluations,[{eval:-75},{eval:-50},{mate:-1},null]);
  assert.equal(d.games[0].targets[0],d.games[1].targets[0]);
});
test('arena export filters out games with no analysis',async t=>{
  const d=draft(1200,1200,1,1);
  t.mock.method(globalThis,'fetch',async url=>{
    assert.match(url,/tournament\/arena123\/games\?evals=true/);
    return new Response([game(),{...game('12345678'),analysis:undefined}].reverse().map(x=>JSON.stringify(x)).join('\n'));
  });
  await collectFiles(d,[],new Set(),new AbortController().signal,()=>{},()=>{},['arena123']);
  assert.ok(complete(d));
  assert.equal(d.games[0].lichess.id,'a1234567');
});
