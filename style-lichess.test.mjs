import test from 'node:test';
import assert from 'node:assert/strict';
import {convert,draft,take,complete,enqueue,collect,guardFor,reconcile,historyFromReport} from './style-lichess.js';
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
  const other=game('a1234568');other.players.white.user.name='Dave';
  take(d,'bob',[game(),other,game('a1234569')],seen);
  assert.equal(d.games.length,2);
  assert.ok(!complete(d));
  take(d,'carol',[game('b1234567',1320),game('b1234568',1320)].map(g=>{
    g.players.white.user.name='Carol';g.players.black.user.name=g.id==='b1234567'?'Eve':'Frank';return g;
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
  const f=new File([text,text,text.replace('12345678','abcdefgh').replace('Bob','David')], 'a.pgn');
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
function named(id,a,b,r=1234){
  const g=game(id,r);
  g.players.white.user.name=a;g.players.black.user.name=b;
  return g;
}
test('all participants unique, except one target in its own series; history case-insensitive',()=>{
  const d=draft(1200,1200,2,2),historical=new Set(['veteran','oldop']),
    excluded=new Set(['z1234567']),guard=guardFor(d,historical);
  enqueue(d,[['Veteran',1234],['Alice',1234]],guard);
  assert.deepEqual(d.queue.map(x=>x.name),['alice']);
  take(d,'alice',[named('a1234567','Alice','OldOp'),named('a1234568','Alice','Bob'),
    named('a1234569','Alice','BOB')],excluded,guard);
  assert.equal(d.games.length,0);
  take(d,'alice',[named('a1234568','Alice','Bob'),named('a1234569','Alice','Ed')],excluded,guard);
  assert.equal(d.games.length,2);
  take(d,'bob',[named('b1234567','Bob','Frank'),named('b1234568','Bob','Gina')],excluded,guard);
  assert.equal(d.games.length,2);
  take(d,'carol',[named('b1234567','Carol','ALICE'),named('b1234568','Carol','Frank'),
    named('b1234569','Carol','Gina')],excluded,guard);
  assert.ok(complete(d));
  assert.equal(guard.names.size,8);
  assert.equal(d.games.length,4);
  assert.ok(d.rejected.has('oldop'));
});
test('resume legacy draft, reject entire conflicting series and preserve valid series',()=>{
  const d=draft(1200,1200,2,2),seen=new Set();
  d.games=[named('a1234567','Alice','Bob'),named('a1234568','Alice','Carol'),
    named('b1234567','Ed','Frank'),named('b1234568','Ed','Gina')].map((g,i)=>convert(g,d,i<2?'alice':'ed'));
  d.groups[1200]=2;d.checked=['alice','ed'];
  const {removed,guard}=reconcile(d,seen,new Set(['bob']));
  assert.equal(removed,2);assert.equal(d.groups[1200],1);
  assert.equal(d.games[0].players[0].name,'Ed');
  assert.ok(d.queue.some(x=>x.name==='alice'));
  take(d,'alice',[named('a1234567','Alice','Bob'),named('a1234569','Alice','Henry'),
    named('a1234570','Alice','Irene')],seen,guard);
  assert.ok(complete(d));assert.equal(d.games.length,4);
});
test('history import from both export formats, explicit resampling keeps old game IDs excluded',()=>{
  const d=draft(1200,1200,1,1);
  const a=convert(game(),d,'alice');
  const h=historyFromReport({games:[a]},historyFromReport({games:[
    {players:[{name:'CAROL'},{name:'Ed'}],lichess:{id:'b1234567'}},
    {players:[{name:'Gina'},{name:'Frank'}],url:'https://lichess.org/c1234567'}
  ]}));
  assert.deepEqual([...h.names].sort(),['alice','bob','carol','ed','frank','gina']);
  assert.equal(h.ids.size,3);
  assert.throws(()=>historyFromReport({games:[{players:[{name:'Master'}]}]}));
  const repeat=draft(1200,1200,1,1,now,false),guard=guardFor(repeat,h.names);
  take(repeat,'alice',[a,named('a1234567','Alice','Bob'),named('a1234568','Alice','Gina')],h.ids,guard);
  assert.ok(complete(repeat));assert.equal(repeat.games[0].lichess.id,'a1234568');
});
test('arena series cannot share either participant with historical or newly accepted games',async t=>{
  const d=draft(1200,1200,2,1),h=new Set(['oldop']),guard=guardFor(d,h);
  t.mock.method(globalThis,'fetch',async()=>new Response([
    named('a1234567','Alice','OldOp'),named('a1234568','Alice','Bob'),
    named('a1234569','Alice','Carol'),named('a1234570','Dave','Ed')
  ].map(x=>JSON.stringify(x)).join('\n')));
  await collectFiles(d,[],new Set(),new AbortController().signal,()=>{},()=>{},['arena123'],guard);
  assert.ok(complete(d));assert.equal(new Set(d.games.flatMap(g=>g.players.map(p=>p.name.toLowerCase()))).size,4);
});

import {rapidEstimate,rapidExport,rapidRange} from './style-rapid.js';
test('rapid anchors, interpolation, limits and monotonicity',()=>{
  for(const [r,n] of [[600,177],[800,369],[1500,1259],[1550,1324],[2000,1990],[2400,2417]])assert.equal(rapidEstimate(r),n);
  for(const r of [null,NaN,'1500',599,2401])assert.equal(rapidEstimate(r),null);
  for(let i=601;i<=2400;i++)assert.ok(rapidEstimate(i)>=rapidEstimate(i-1));
  assert.equal(rapidRange(800,2199),'≈ 369–2212');
});
test('both sides, native grouping and cached full/V7 exports',()=>{
  const g=convert(game('b1234567',1500),draft(1500,1500,1,1),'alice');
  assert.equal(g.lichess.group,1500);
  assert.deepEqual(g.players.map(p=>[p.rating,p.chessComRapidEstimate,p.chessComRapidBand]),[[1500,1259,1200],[1501,1260,1200]]);
  const players=g.players.map(({name,rating})=>({name,rating}));
  const old={...g,players},v7={players,clock:g.clock,lichess:{id:g.lichess.id},sides:[]};
  const other={players,clock:g.clock},blitz={...old,clock:'180+0'};
  const data=rapidExport([old,v7,other,blitz]);
  assert.deepEqual(data.games.slice(0,2).map(x=>x.players),[g.players,g.players]);
  assert.equal(data.games[2],other);assert.equal(data.games[3],blitz);
  assert.equal(players[0].chessComRapidEstimate,undefined);
  assert.equal(rapidExport([old],false).games,undefined);
  assert.deepEqual(rapidExport(data.games),data);
});
