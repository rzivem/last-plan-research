import {inspectV8,reportV8} from './detector-v8.js?v=1';
import {seriesStats,purpose} from './research-window.js?v=1';
import {inspectGame,compareVersions} from './detector-v7.js?v=1';
import {scores,personal,reference,families} from './priorities.js?v=2';
import {experiment,enrich,comparison} from "./realization.js?v=2";
import {recurrence} from './recurrence.js?v=2';
import {Chess} from './vendor/chess.js';
import {scanWeaknesses,summarizeWeaknesses,GROUPS,CAUSES} from './weaknesses.js?v=8';
import {neutralReview} from './neutral.js?v=5';
import {phaseOf,openingLine} from './openings.js?v=3';
import {prepare,playerTraits} from './style-v4.js?v=4';
import {metrics,inBook} from './research-engine.js?v=6';

export const mix=items=>{
  const a=[...items];
  for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  return a;
};
const countries='IS EE NZ FI NO PT DK IE CA PL BR ES DE SE FR IN AU GB IT US NL AR TR KZ PH ID CL MX ZA CZ AT CH BE RS HU UA LT LV GR HR GE AM BG RO'.split(' ');
const usable=s=>typeof s==='string'&&/^[a-z0-9_-]{2,50}$/i.test(s);
export function userList(data){
  return [...new Set([data.players,data.weekly,data.monthly,data.all_time].flatMap(a=>Array.isArray(a)?a:[])
    .map(p=>typeof p==='string'?p:p?.username).filter(usable).map(x=>x.toLowerCase()))];
}
export const sources=()=>[...mix(countries).slice(0,2).map(x=>'country/'+x+'/players'),'club/chess-com/members',...mix(countries).map(x=>'country/'+x+'/players')].filter((x,i,a)=>a.indexOf(x)===i);
export function gameKey(g){
  const id=g.url?.match(/\/game\/(?:live|daily)\/(\d+)/)?.[1]||g.url?.match(/\/live\/game\/(\d+)/)?.[1];
  return id?'live-'+id:g.uuid||g.url?.split(/[?#]/)[0];
}
export function eligible(raw,o){
  if(!raw?.rated||raw.rules!=='chess'||!raw.pgn||!gameKey(raw)||!Number.isFinite(raw.end_time))return false;
  if(raw.initial_setup&&raw.initial_setup!=='startpos'&&raw.initial_setup!==new Chess().fen())return false;
  if(raw.time_class!==o.mode||o.clock&&o.clock!==String(raw.time_control).replace(/\+0$/,''))return false;
  const sides=[raw.white,raw.black];
  if(o.target&&!sides.some(p=>p?.username?.toLowerCase()===o.target))return false;
  return sides.every(p=>usable(p?.username)&&Number.isFinite(p.rating)&&((o.target&&p.username.toLowerCase()!==o.target)||(p.rating>=o.lo&&p.rating<=o.hi)))
    &&sides[0].username.toLowerCase()!==sides[1].username.toLowerCase()
    &&/\[Result\s+"(1-0|0-1|1\/2-1\/2)"\]/.test(raw.pgn);
}
export function parseGame(raw){
  const board=new Chess();board.loadPgn(raw.pgn);
  const h=board.getHeaders();
  if(h.FEN&&h.FEN!==new Chess().fen()||h.Variant&&!/^(standard|chess)$/i.test(h.Variant))return null;
  const hist=board.history({verbose:true});
  if(hist.length<2||hist[0].before!==new Chess().fen())return null;
  const players=[raw.white,raw.black].map(p=>({name:p.username.toLowerCase(),rating:p.rating,result:p.result}));
  return {id:gameKey(raw),url:raw.url,players,date:raw.end_time*1000,clock:raw.time_control,mode:raw.time_class,
    resultRaw:h.Result,termination:h.Termination||'',moves:hist.map(m=>m.lan),san:hist.map(m=>m.san)};
}
export function pickGames(games,o,seen,counts,limit,remaining=null){
  const picked=[],taken=new Set(seen),n={...counts};
  for(const raw of mix(games)){
    if(picked.length>=limit)break;
    if(!eligible(raw,o)||taken.has(gameKey(raw)))continue;
    const band=ratingBand(raw.white.rating)[0];
    if(remaining&&(!(remaining.get(band)>0)||ratingBand(raw.black.rating)[0]!==band))continue;
    const users=[raw.white,raw.black].map(x=>x.username.toLowerCase());
    if(users.some(u=>(Object.hasOwn(n,u)?n[u]:0)>=o.cap))continue;
    let g;try{g=parseGame(raw);}catch{continue;}
    if(!g)continue;
    for(const u of users)Object.defineProperty(n,u,{value:(Object.hasOwn(n,u)?n[u]:0)+1,enumerable:true,configurable:true});
    if(remaining)remaining.set(band,remaining.get(band)-1);
    taken.add(g.id);picked.push(g);
  }
  return picked;
}
export function replay(g){
  const c=new Chess(),fens=[c.fen()];
  for(const u of g.moves){c.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});fens.push(c.fen());}
  return fens;
}
export function emptyAnalysis(){return {v:4,pv:[],whiteCp:[],best:[],mpv:[],mpvDepths:[],engineBest:[],depth:[],milliseconds:[]};}
export function appendScore(a,r,i){
  if(!Number.isFinite(r.cp)||a.whiteCp.length!==i||!Array.isArray(r.mpv)||(!r.terminal&&(!r.best||r.mpv[0]?.[0]!==r.best||r.mpv[0][1]!==r.cp)))throw Error('Неполная оценка Stockfish');
  (a.pv??=Array(i).fill(null)).push(r.pv??null);
  a.whiteCp.push(i%2?-r.cp:r.cp);a.best.push(r.best);a.mpv.push(r.mpv);
  (a.mpvDepths??=Array(i).fill(null)).push(r.mpvDepths??null);
  (a.engineBest??=Array(i).fill(null)).push(r.engineBest??null);
  a.depth.push(r.depth??null);a.milliseconds.push(r.ms??null);
}
export async function finishGame(g,a,fens,catalog,active=()=>true){
  if(a.whiteCp.length!==g.moves.length+1)throw Error('Не все позиции оценены');
  const analysis={...a,...metrics(g.moves,fens,a,phaseOf)};
  const sides=[],events=[],line=openingLine(g,catalog,fens),opening=line.at(-1)??null;
  const at=neutralReview({...g,color:'white',result:g.resultRaw==='1/2-1/2'?'d':undefined},{...analysis,fens},inBook,catalog);
  for(let i=0;i<g.moves.length;i++){
    if(!active())return null;
    try{events.push(at(i).map(e=>e.id));}
    catch(e){throw Error(`Партия ${g.id} · ход ${Math.floor(i/2)+1} ${i%2?'чёрных':'белых'} · ситуации: ${e.message}`,{cause:e});}
    if(i%4===3)await new Promise(r=>setTimeout(r,0));
  }
  for(const color of ['white','black']){
    const win=color==='white'?'1-0':'0-1';
    const game={...g,analysis,color,source:'chesscom',result:g.resultRaw==='1/2-1/2'?'d':g.resultRaw===win?'w':'l'};
    const weaknesses=await scanWeaknesses(game,{catalog,active});
    if(!active())return null;
    if(!weaknesses)throw Error('Проверка полноты разбора не пройдена');
    if(!await prepare([game],active))return null;
    sides.push({color,result:game.result,weaknesses:enrich(game,weaknesses),style:playerTraits([game],false)});
  }
  const game={...g,analysis,opening,events,sides};
  game.v7=await inspectGame(game,fens,active);
  if(game.v7)game.v8=inspectV8(game);
  return game.v7?game:null;
}
// Each observation is one side of one analyzed game. Both the main
// report and opponent cohorts use exactly the same metric definitions.
function aggregate(observations){
  const players=new Set(),rows=[],acc=[],motifs={},grades={},results={w:0,d:0,l:0};
  for(const [g,i] of observations){
    players.add(g.players[i].name);
    rows.push(enrich(g,g.sides[i].weaknesses));acc.push(g.analysis.acc[i?'b':'w']);
    results[g.sides[i].result]++;
    for(let j=i;j<g.moves.length;j+=2){
      for(const id of g.events[j])motifs[id]=(motifs[id]||0)+1;
      const k=g.analysis.cls[j];grades[k]=(grades[k]||0)+1;
    }
  }
  return {games:new Set(observations.map(([g])=>g.id)).size,players:players.size,
    accuracy:acc.length?acc.reduce((s,v)=>s+v,0)/acc.length:null,results,
    motifs,grades,training:scores(rows),realization:comparison(rows),weaknesses:summarizeWeaknesses(rows)};
}
function sideOf(g,target){
  const i=g.players.findIndex(p=>p.name===target);
  if(i<0)throw Error('Посторонняя партия в исследовании');
  return i;
}
export function summary(games,target=null){
  const observations=games.flatMap(g=>target?[[g,sideOf(g,target)]]:[[g,0],[g,1]]);
  const repeated=target?repeats(observations.map(([g,i])=>g.sides[i].weaknesses)):[];
  const totals=aggregate(observations);
  const player=target?personal(observations.map(([g,i])=>({id:g.id,date:g.date,
    row:enrich(g,g.sides[i].weaknesses),rating:g.players[i].rating,
    eligible:g.mode==='rapid'&&/^600(?:\+0)?$/.test(String(g.clock))}))):null;
  return {...totals,target,repeated,player,
    recurrence:target?recurrence(observations,repeated,ratingBand,totals.weaknesses.recurring):null};
}
export function ratingBand(rating){
  const lo=Math.floor(rating/100)*100;
  return [lo,lo+99];
}
export function opponentSummary(games,target){
  if(!target)return null;
  const buckets=new Map(),observations=games.map(g=>[g,1-sideOf(g,target)]);
  for(const [g,i] of observations){
    const [lo,hi]=ratingBand(g.players[i].rating);
    const clock=String(g.clock).replace(/\+0$/,'');
    const key=JSON.stringify([lo,hi,g.mode,clock]);
    if(!buckets.has(key))buckets.set(key,{lo,hi,mode:g.mode,clock,observations:[]});
    buckets.get(key).observations.push([g,i]);
  }
  const cohorts=[...buckets.values()].map(({observations:obs,...key})=>({
    ...key,...aggregate(obs),meanRating:obs.reduce((s,[g,i])=>s+g.players[i].rating,0)/obs.length,
    gameIds:obs.map(([g])=>g.id),firstGame:Math.min(...obs.map(([g])=>g.date)),lastGame:Math.max(...obs.map(([g])=>g.date))
  })).sort((a,b)=>a.lo-b.lo||a.mode.localeCompare(b.mode)||a.clock.localeCompare(b.clock));
  return {method:'opponents-of-target',...aggregate(observations),cohorts};
}
export function auditSummary(games){
  const out={games:0,checks:0,stable:0,changed:0,inconclusive:0,positions:0,escalated:0,reasons:{}};
  for(const g of games){
    const a=g.analysis.audit;
    if(a?.version!==1||!Array.isArray(a.checks)||!Array.isArray(a.positions))continue;
    out.games++;out.positions+=a.positions.length;
    out.escalated+=a.positions.filter(p=>p?.passes?.length>1).length;
    for(const c of a.checks){
      if(!['stable','changed','inconclusive'].includes(c?.outcome)||!Array.isArray(c.reasons))continue;
      out.checks++;out[c.outcome]++;
      for(const k of c.reasons){
        if(typeof k!=='string'||!/^([A-Za-z]+)$/.test(k)||k in Object.prototype)continue;
        const row=out.reasons[k]??={stable:0,changed:0,inconclusive:0};
        row[c.outcome]++;
      }
    }
  }
  return out.games?out:null;
}
export function exportStudy(run,games){
  games=games.map(g=>({...g,sides:g.sides.map(s=>({...s,weaknesses:enrich(g,s.weaknesses)}))}));
  return {schema:'last-plan.research.v11',v8:reportV8(games,run.target),audit:auditSummary(games),comparison:compareVersions(games,run.target),reusedAnalysis:!!run.reuse&&!run.audit,createdAt:run.started,exportedAt:Date.now(),parameters:run.options,
    sample:{purpose:purpose(run.target),series:seriesStats(games,run.target),frozen:!!run.frozen,sourceId:run.sourceId||null,target:run.target||null,method:run.target&&run.options.days?'Complete series within the anchored UTC window, bounded gaps between game ends, target rating only. Active player sample.':run.frozen?"Fixed saved sample. No new search.":run.options.single?'Single account, target rating only. Latest qualifying games first, minimum elapsed time between game ends. Random search favors active accounts.':'Random public player lists or supplied seeds, shuffled recent monthly archives and opponents; both ratings inclusive; unique rated standard games, min 2 plies. Not a uniform Chess.com sample.',
    archives:run.archives,lists:run.lists,accountsChecked:run.checked.length,requests:run.requests,completed:games.length,requested:run.options.count},
    conventions:{v8:'Paired engine consistency, not human truth. Confirmed 1, probable 0.5, hypothesis 0. Existing v6 causes retained including review flags. Personal periods newest first, all opponents. Matched sample fills to ten from previous band, factor 2^(-step/5).',audit:'analysis.audit is a historical paired check, zero-based indices. Reasons overlap. Stable refers to labels, not ground truth. Actual depth is recorded per pass. New scores replace only selected positions at equal or greater depth.',v7:{version:7,baseline:'v6 unchanged. Only covered games in comparison. Per-ply evidence: games[].v7.sides[].errors[].',
      variants:{'v7-A':'stable delta >=2, loss >=5 pp','v7-B':'A or stable delta 1, loss >=10 pp','v7-C':'A with stable 2/4/6, both PV >=4 and aligned score (lost <= -80 or missed >=80 cp)'},
      levels:{A:'existing v6 label, not manually verified',B:'material candidate',C:'one-unit hypothesis',D:'unresolved'},
      decisions:'MultiPV within <2 pp of best, unique only among searched moves. Diagnostic, not cause.',
      extension:'Capture/promotion minimax, all check evasions, 1800 nodes per tail per depth. Mixed signs, terminal, unavailable and unstable tails excluded. Hypothetical assignments only.'},reference,families,realization:experiment,recurrence:'Primary causes in distinct games. Early/late by date. Peer comparison limited to same rating band opponents in matched games. gameShare95 is a descriptive Wilson interval across games. Rates use measured opportunities only.',pv:'Best Stockfish line per position in UCI, up to 7 plies. Before and after lines are independent. Null for older or terminal positions.',detector:'Weaknesses v6. Original scores unchanged. v1 endError counts as unresolved. Episodes are supplementary.',engine:'Stockfish 19 lite single, MultiPV 5, depth and time limits per position',refined:'Positions rechecked with deep limits, zero based; depth records achieved depth',whiteCp:'white POV',mpv:'Side to move. mpvDepths lists complete ranks. Null for legacy or terminal. engineBest is the final UCI move and may differ from the last complete snapshot.',ply:'zero-based',events:'neutral detector IDs per ply',weaknesses:run.target?'Summary only for target. Repeated primary causes in distinct games. Raw games include both sides. Opponents is a separate convenience sample, grouped by own rating at game time and exact control.':'Both colors. One loss per decision, allocated fractions. Conditional rates use measured opportunities. Game count in weakness summary counts player-games.',style:'Individual game, no Maia. Sparse axes may be null.',groups:GROUPS,causes:CAUSES},
    summary:summary(games,run.target),opponents:opponentSummary(games,run.target),games};
}

export function replaceScore(a,r,i){
  const temp=emptyAnalysis();
  appendScore(temp,r,0);
  if(i<0||i>=a.best.length)throw Error('Нет исходной позиции');
  a.pv??=Array(a.best.length).fill(null);
  temp.whiteCp[0]*=i%2?-1:1;
  for(const key of Object.keys(temp))if(Array.isArray(temp[key]))(a[key]??=Array(a.best.length).fill(null))[i]=temp[key][0];
  if(!(a.refined??=[]).includes(i))a.refined.push(i);
}
export function repeats(rows){
  const result=[];
  for(const cause of Object.keys(CAUSES)){
    if(cause==='unknown'||CAUSES[cause][0]==='theory')continue;
    const hits=rows.map(r=>({id:r.gameId,plies:r.errors.filter(e=>e.cause===cause).map(e=>e.ply)})).filter(g=>g.plies.length);
    if(hits.length>=2)result.push({cause,label:CAUSES[cause][1],games:hits.length,total:rows.length,hits});
  }
  return result.sort((a,b)=>b.games-a.games);
}
