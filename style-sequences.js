import {measure84} from './style-opportunities.js?v=8.4';
import {measure81} from './style-features.js?v=8.4';
import {series,evaluateSeries} from './style-series.js?v=8.4';
import {habits} from './style-v8.js?v=8.1';
import {adjust,identify} from './style-diagnostics.js?v=8.3';

export const windows=[2,4,8];
export const patterns={
  build:'Накопление сил у короля',
  pursuit:'Давление на ту же слабую цель',
  improve:'Рост мобильности разных фигур',
  hold:'Удержание новых полей',
  lever:'Пешечный контакт и вскрытие',
  contain:'Длительное ограничение фигур соперника',
  counter:'Контригра при худшей оценке'
};
const keys=Object.keys(patterns);
const attack=a=>a.zone+2*a.attackers;
const opposite=s=>s==='w'?'b':'w';
const good=t=>t.reason==='verified';
const step=[-16,-1,1,16],diag=[-17,-15,15,17];
const dirs={r:step,b:diag,q:[...step,...diag],n:[-33,-31,-18,-14,14,18,31,33]};
function reach(board,s,type,from){
  const own=board[s].units,enemy=board[opposite(s)].units;
  let n=0;
  for(const d of dirs[type])for(let q=from+d;!(q&136);q+=d){
    if(own.includes(q))break;
    n++;
    if(type==='n'||enemy.includes(q))break;
  }
  return n;
}
function worse(g,i){
  const best=g.roots?.[i]?.mpv?.[0]?.[1];
  const cp=Number.isFinite(best)?best:g.lichess?.evaluations?.[i-1]?.eval*(i%2?-1:1);
  return Number.isFinite(cp)&&100/(1+Math.exp(-.00368208*cp))<40;
}
function controls(b,s,q){return b[s].map[q]>b[opposite(s)].map[q];}
function targets(board,s,ids){
  const enemy=board[opposite(s)];
  return enemy.units.filter(q=>q!==enemy.king&&board[s].map[q]).map(q=>ids[q]);
}
// Track piece identities from the start of the observed middlegame, including
// castling, en passant and promotion. No future board is used for eligibility.
export function tracker(g){
  const ids=Array.from({length:128},(_,i)=>i),events=[];
  function after({i,j,m,reason,pre,post}){
    const s=m.color,enemy=opposite(s),id=ids[m.from];
    ids[m.from]=null;
    if(m.flags&8)ids[m.to+(s==='w'?16:-16)]=null;
    if(m.flags&96){
      const sign=m.to>m.from?1:-1,rook=m.from+(sign>0?3:-4);
      ids[m.from+sign]=ids[rook];ids[rook]=null;
    }
    ids[m.to]=id;
    const a=pre[s],b=post[s],x=pre[enemy],y=post[enemy];
    const gain=dirs[m.piece]&&!m.captured&&reach(post,s,m.piece,m.to)-reach(pre,s,m.piece,m.from)>=2;
    const gained=[];
    for(let q=s==='w'?0:64;q<(s==='w'?64:128);q++){
      if(!(q&136)&&controls(post,s,q)&&!controls(pre,s,q))gained.push(q);
    }
    events.push({i,j,m,id,reason,post,gained,gain,behind:worse(g,i),
      pressure:targets(post,s,ids),weak:y.weakSquares.map(q=>ids[q]),
      contact:m.piece==='p'&&!m.captured&&y.pawn[m.to]>0,
      opens:m.piece==='p'&&m.captured==='p'&&b.open>a.open,
      force:attack(b)-attack(a),initial:attack(a),restrict:x.reach-y.reach,enemyReach:x.reach,
      threat:attack(b)-attack(a)>=2||y.weakSquares.length>x.weakSquares.length});
  }
  return {after,finish:j=>scan(events,j)};
}
export function scoreWindow(own,replies){
  const a=own[0],s=a.m.color,other=opposite(s),end=replies.at(-1).post;
  const active=own.filter(good),later=active.slice(1);
  const hits=active.filter(t=>t.force>=2).length;
  return [
    hits>=2&&attack(end[s])>=a.initial+2,
    a.weak.length?a.weak.some(id=>own.every(t=>t.pressure.includes(id))):null,
    new Set(active.filter(t=>t.gain).map(t=>t.id)).size>=2,
    a.gained.length?a.gained.some(q=>own.every((t,k)=>controls(t.post,s,q)&&controls(replies[k].post,s,q))):null,
    a.contact?later.some(t=>t.id===a.id&&t.opens):null,
    a.restrict>=2&&!a.m.captured?replies.every(t=>t.post[other].reach<=a.enemyReach-2):null,
    a.behind?active.some(t=>t.threat):null
  ];
}
export function scan(events,j){
  const bins=windows.map(()=>keys.map(()=>[0,0,0]));
  const audit={started:0,answered:0,ownChains:0,opponentChains:0,ownBreaks:0,opponentBreaks:0,eligible:[0,0,0]};
  for(let i=0;i<events.length;i++){
    const a=events[i],prev=events[i-1],next=events[i+1];
    const recapture=prev?.m.captured&&a.m.captured&&prev.m.to===a.m.to;
    // Descriptive initiator counts use the same rules for both players.
    // The first ply has no preceding event and cannot establish the initiator.
    if(prev&&!recapture&&a.m.captured&&next?.m.captured&&next.m.to===a.m.to)
      audit[a.j===j?'ownChains':'opponentChains']++;
    if(prev&&a.opens&&!recapture)audit[a.j===j?'ownBreaks':'opponentBreaks']++;
    if(a.j!==j)continue;
    if(recapture)audit.answered++;
    if(!good(a))continue;
    if(a.m.captured&&next?.m.captured&&next.m.to===a.m.to)audit.started++;
    for(const [w,n] of windows.entries()){
      if(i+2*n>events.length)break;
      const own=[],replies=[];
      for(let k=0;k<n;k++){own.push(events[i+2*k]);replies.push(events[i+2*k+1]);}
      if(own.some(t=>!['verified','forced','recapture'].includes(t.reason)))break;
      audit.eligible[w]++;
      scoreWindow(own,replies).forEach((v,k)=>{
        if(v==null)return;
        bins[w][k][0]++;bins[w][k][1]+=+v;
      });
    }
  }
  return {bins,audit};
}
export function measure85(g,cached){
  const t=tracker(g);
  if(cached)measure81(g,null,{after:t.after});
  const sides=cached||measure84(g,t.after);
  return sides.map(s=>({...s,sequence:t.finish(s.j)}));
}
const counters=['started','answered','ownChains','opponentChains','ownBreaks','opponentBreaks'];
function pack(v){
  const out=counters.map(k=>v.audit[k]);
  v.bins.forEach((list,w)=>list.forEach(([n,y],k)=>{
    if(n)out.push(w*keys.length+k,n,y);
  }));
  return out;
}
function totals(rows){
  const result={started:0,answered:0,ownChains:0,opponentChains:0,ownBreaks:0,opponentBreaks:0,eligible:[0,0,0]};
  for(const {value:{audit}} of rows){
    for(const k of counters)result[k]+=audit[k];
    windows.forEach((_,i)=>result.eligible[i]+=audit.eligible[i]);
  }
  return result;
}
// Same players and opponents, fixed panels, one standardized vote per feature.
// This tests whether adding sequences helps beyond opportunities alone.
export function comparePanels(players,chances,episodes){
  const keys=[...chances.panel,...episodes.panel],rows=[];
  for(const {name,p,tag} of players){
    if(!tag)continue;
    const row={tag};
    for(const k of habits)row[k]=p.habits[k].halves;
    for(const data of [chances,episodes])
      for(const k of data.panel)row[k]=data.players[name][k].halves;
    if(keys.every(k=>row[k].every(Number.isFinite)))rows.push(row);
  }
  const a=identify(rows,chances.panel),b=identify(rows,keys);
  if(!a||!b)return null;
  return {players:a.players,chance:a.chance,opportunities:a.style,combined:b.style};
}
export function report85(base,measured){
  const data=series(base,measured,'sequence',pack);
  const tests=[],byLength={};
  for(const [w,n] of windows.entries()){
    const result=evaluateSeries(data,keys,['build','improve','hold'],(a,k)=>a.bins[w][k],false);
    result.comparison=comparePanels(data.players,base.opportunities.local,result);
    byLength[n]=result;
    tests.push(...Object.values(result.tests));
  }
  adjust(tests);
  const sequences={windows,keys,counters,tuple:['windowIndex * keys.length + keyIndex','eligible','observed'],
    adjustment:'BH across lengths and patterns',overall:totals(data.all),
    players:Object.fromEntries(data.players.map(t=>[t.name,totals(t.rows)])),byLength};
  return {...base,games:data.games,sequences,detector:'STYLE_V8.5',schema:'last-plan.position.v8.5'};
}
