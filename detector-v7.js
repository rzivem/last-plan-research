// Research overlay. Never change the v6 record, loss, weights or reference cohort.
import {Chess} from './vendor/chess.js';
import {VAL} from './style-v4.js?v=4';
import {chance} from './weaknesses.js?v=8';
import {detectNeutral} from './neutral.js?v=5';
import {scores,personal} from './priorities.js?v=2';

const gain=m=>(VAL[m.captured]||0)+(m.promotion?VAL[m.promotion]-1:0);
const square=n=>'abcdefgh'[n&7]+(8-(n>>4));
const uci=m=>square(m.from)+square(m.to)+(m.promotion||'');
const exception=reason=>{throw new Error(reason)};
function follow(fen,line,root){
  if(!Array.isArray(line)||line[0]!==root||!line.length||line.length>7)exception('invalidPV');
  const board=new Chess(fen);
  let balance=0;
  for(const [i,u] of line.entries()){
    const m=board._moves().find(m=>uci(m)===u);
    if(!m)exception('invalidPV');
    balance+=(i%2?-1:1)*gain(m);board._makeMove(m);
  }
  if(board.isDraw()||board.isCheckmate())exception('terminal');
  return {board,balance,sign:line.length%2?-1:1};
}
// Negamax with refusal of voluntary captures. Never stand pat in check.
// Cutoffs are bounds. Only the root with an open window is used as a score.
export function extension(board,depth,budget=1800){
  let nodes=0;
  function search(left,alpha,beta){
    if(++nodes>budget)exception('budget');
    const check=board.inCheck(),legal=board._moves();
    if(!legal.length||board.isInsufficientMaterial()||board.isDrawByFiftyMoves())exception('terminal');
    const moves=legal.filter(m=>check||m.captured||m.promotion).sort((a,b)=>gain(b)-gain(a));
    if(!left)return {value:0,path:[],open:check||!!moves.length};
    let best={value:check?-Infinity:0,path:[],open:false};
    if(!check){if(0>=beta)return best;alpha=Math.max(0,alpha);}
    for(const m of moves){
      const g=gain(m);
      let child;
      board._makeMove(m);
      try{child=search(left-1,g-beta,g-alpha);}finally{board._undoMove();}
      const value=g-child.value;
      if(value>best.value)best={value,path:[uci(m),...child.path],open:child.open};
      alpha=Math.max(alpha,value);
      if(alpha>=beta)break;
    }
    return best;
  }
  return {...search(depth,-Infinity,Infinity),nodes};
}

export function material(e,a,fen){
  if(e.loss<5||e.played===e.best||!e.reply)return {status:'ineligible'};
  const i=e.ply,sign=i%2?-1:1,cp=sign*a.whiteCp[i];
  const value=a.mpv[i].find(x=>x[0]===e.played)?.[1]??sign*a.whiteCp[i+1];
  if(Math.max(Math.abs(cp),Math.abs(value))>=90000)return {status:'mate'};
  const good=a.pv?.[i],bad=a.pv?.[i+1];
  if(!good?.length||!bad?.length)return {status:'missingPV'};
  const result={cp,value,depths:[]};
  try{
    const first=follow(fen,[e.played],e.played);
    const x=follow(fen,good,e.best),y=follow(first.board.fen(),bad,e.reply);
    const pair=d=>{
      const u=extension(x.board,d),v=extension(y.board,d);
      const better=x.balance+x.sign*u.value,actual=first.balance-y.balance-y.sign*v.value;
      const r={depth:d,better,actual,delta:better-actual,open:u.open||v.open,
        bestTail:u.path,replyTail:v.path};
      result.depths.push(r);return r;
    };
    const shallow=pair(2),four=pair(4);
    let last=four;
    const stable=(r,s)=>r.actual===s.actual&&r.better===s.better;
    if(four.open||!stable(shallow,four)||Math.abs(four.delta)>=1)last=pair(6);
    const {actual,better,delta}=last;
    const consistent=last===four?stable(shallow,four):stable(four,last);
    Object.assign(result,{consistent,delta,actual,better});
    if(!consistent||last.open)return {...result,status:'unstable'};
    if(delta<0)return {...result,status:'reverse'};
    if(delta<2&&!(delta===1&&e.loss>=10))return {...result,status:'small'};
    // Mixed cases have two simultaneous explanations. Keep both balances for review.
    if(actual<0&&better>0)return {...result,status:'mixed'};
    const lost=actual<0,kind=lost?'materialLossV7':'missedGainV7';
    const candidate=delta>=2?kind:lost?'pawnLossV7':'missedPawnV7';
    const aligned=lost?value<=-80:cp>=80;
    const long=good.length>=4&&bad.length>=4;
    return {...result,status:'candidate',candidate,aligned,long,
      strict:delta>=2,verified:delta>=2&&aligned&&long&&stable(shallow,four)};
  }catch(err){
    if(!['budget','terminal','invalidPV'].includes(err.message))throw err;
    return {...result,status:err.message};
  }
}

export function decision(lines,legal){
  const best=lines[0][1],gap=lines.length>1?chance(best)-chance(lines[1][1]):null;
  const good=lines.filter(x=>chance(best)-chance(x[1])<2);
  let kind='several';
  if(lines.length<2)kind='insufficient';
  else if(good.length>=4||good.length===legal)kind='wide';
  else if(good.length===1){
    const second=lines[1][1];
    kind=best>=150&&second<=50?'advantage':best>=-50&&best<=50&&second<=-100?'equality':
      best< -50&&gap>=5?'defense':'precise';
  }
  return {kind,gap,acceptable:good.length,examined:lines.length,legal};
}
// Signals shared by good moves are a review flag, never proof the v6 cause is wrong.
const motifs={queen:'21.17',pawn:'13.10',square:'13.10',passive:'28.10',shield:'16.5',
  lag:'28.6',castle:'28.8',trade:'28.11',repetition:'21.13',opposition:'19.11'};
export async function inspectGame(g,fens,active=()=>true){
  const a=g.analysis,sides=g.sides.map(()=>({decisions:{},errors:[]}));
  const indexes=g.sides.map(s=>new Map(s.weaknesses.errors.map(e=>[e.ply,e])));
  let start=performance.now();
  for(let i=0;i<g.moves.length;i++){
    if(!active())return null;
    const side=i%2,r=sides[side],fen=fens[i],lines=a.mpv[i];
    if(!lines?.length)continue;
    const legal=new Chess(fen)._moves().length;
    if(legal<2)continue;
    const d=decision(lines,legal),e=indexes[side].get(i);
    const bucket=r.decisions[d.kind]??={positions:0,errors:0};
    bucket.positions++;
    if(e){
      bucket.errors++;
      const detail={ply:i,decision:d,level:e.cause==='unknown'?'D':'A'};
      if(e.cause==='unknown'){
        const m=detail.material=material(e,a,fen);
        if(m.candidate)detail.level=m.strict?'B':'C';
      }else if(Object.hasOwn(motifs,e.cause)){
        const id=motifs[e.cause],tested=[],shared=[];
        const prev=j=>j<0?null:new Chess(fens[j]).move(g.moves[j]);
        const ctx={ply:i,previous:prev(i-1),twoBack:prev(i-2),lines,cls:'mistake'};
        for(const [u,v] of lines){
          if(chance(lines[0][1])-chance(v)>=2)continue;
          tested.push(u);
          if(detectNeutral(fen,u,ctx).some(x=>x.id===id))shared.push(u);
        }
        detail.alternatives={id,tested,shared};
      }
      r.errors.push(detail);
    }
    if(performance.now()-start>20){await new Promise(resolve=>setTimeout(resolve,0));start=performance.now();}
  }
  return active()?{version:7,sides}:null;
}
export function compareVersions(games,target=null){
  const selected=[],levels={A:0,B:0,C:0,D:0},statuses={},decisions={};
  let checked=0,shared=0,covered=0,reverseStrict=0,reverseExtra=0;
  for(const g of games){
    if(g.v7?.version!==7)continue;
    covered++;
    for(const [i,s] of g.sides.entries()){
      if(target&&g.players[i].name!==target)continue;
      const audit=g.v7.sides[i];
      for(const [k,b] of Object.entries(audit.decisions)){
        const x=decisions[k]??={positions:0,errors:0};x.positions+=b.positions;x.errors+=b.errors;
      }
      const row=s.weaknesses;
      if(row.errors.length!==audit.errors.length)exception('Несовпадение ошибок v6 и v7');
      for(const [j,d] of audit.errors.entries()){
        if(d.ply!==row.errors[j].ply)exception('Несовпадение полуходов v6 и v7');
        levels[d.level]++;
        if(d.alternatives){checked++;if(d.alternatives.shared.length)shared++;}
        const m=d.material;
        if(m){
          statuses[m.status]=(statuses[m.status]||0)+1;
          if(m.status==='reverse'){
            if(m.delta<=-2)reverseStrict++;
            else if(row.errors[j].loss>=10)reverseExtra++;
          }
        }
      }
      selected.push({id:g.id,date:g.date,row,audit});
    }
  }
  const versions={};
  for(const key of ['v6','v7-A','v7-B','v7-C']){
    let errors=0,unknown=0,weight=0,unexplained=0,practical=0,practicalUnknown=0;
    const transitions={};
    const entries=selected.map(({id,date,row,audit})=>({id,date,row:{...row,errors:row.errors.map((e,j)=>{
      const m=audit.errors[j].material;
      const use=e.cause==='unknown'&&m?.candidate&&
        (key==='v7-A'?m.strict:key==='v7-B'?true:key==='v7-C'?m.verified:false);
      const cause=use?m.candidate:e.cause;
      errors++;weight+=e.weight;practical+=e.realization.practicalWeight;
      if(cause==='unknown'){unknown++;unexplained+=e.weight;practicalUnknown+=e.realization.practicalWeight;}
      if(!use)return e;
      const k=e.cause+'→'+cause;
      transitions[k]=(transitions[k]||0)+1;
      return {...e,cause,group:cause==='materialLossV7'||cause==='pawnLossV7'?'material':'tactics'};
    })}}));
    const training=scores(entries.map(x=>x.row));
    versions[key]={errors,unknown,weight,unexplained,practical,practicalUnknown,
      unknownRate:errors?unknown/errors:null,weightRate:weight?unexplained/weight:null,
      practicalRate:practical?practicalUnknown/practical:null,transitions,added:levels.D+levels.B+levels.C-unknown,
      lost:0,rates:training.rates,decisions:training.decisions,
      priorities:target?personal(entries).priorities.slice(0,3):null};
  }
  return {covered,total:games.length,levels,statuses,decisions,alternatives:{checked,shared},reverseStrict,reverseExtra,versions};
}
