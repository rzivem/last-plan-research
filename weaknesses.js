import {known,nonLosing} from './see-result.js';
// Engine-free weakness analysis. No DOM, persistence, or writes to the game.
// cp and after in assessPosition both use the player's perspective.
// All ply indexes are zero-based, as in neutralReview. Only actual replies
// may be used as history, never as continuations of hypothetical moves.
import {Chess} from './vendor/chess.js';
import {detectNeutral} from './neutral.js?v=5';
import {see,VAL} from './style-v4.js?v=4';
import {openingLine,phaseOf} from './openings.js?v=3';

import {researchCause,variation} from './research-tactics.js?v=2';
export const WEAKNESS_VERSION=7;
export const GROUPS={
  awareness:'Тактическая внимательность',tactics:'Реализация тактики',
  opening:'Дебют и развитие',king:'Безопасность короля',pawns:'Пешечная структура',
  activity:'Активность фигур',material:'Материал и размены',ending:'Эндшпиль',
  theory:'Дебютный репертуар',unknown:'Причина не установлена'
};
// The new 28.15–17 codes are local to this report, not neutral comment IDs.
export const CAUSES={
  ignoredThreat:['awareness','Игнорирование удара по фигуре','28.15'],
  hanging:['awareness','Зевок фигуры','28.1'],
  fork:['awareness','Допущенная вилка','28.2'],
  pin:['awareness','Допущенная связка','28.3'],
  skewer:['awareness','Сквозной удар'],discovery:['awareness','Вскрытое нападение'],
  missedMate:['tactics','Упущенный мат в один','28.13'],
  missedFork:['tactics','Упущенная вилка'],missedPin:['tactics','Упущенная связка'],
  missedSkewer:['tactics','Упущенный сквозной удар'],missedDiscovery:['tactics','Упущенное вскрытое нападение'],
  missedMaterial:['tactics','Упущенный выигрыш материала','28.16'],
  lag:['opening','Отставание в развитии','28.6'],queen:['opening','Ранний выход ферзя','28.7'],
  repetition:['opening','Повторный ход конём','21.13'],
  allowedMate:['king','Допущенный мат в один'],castle:['king','Рокировка под атаку','28.8'],
  shield:['king','Ослабление прикрытия короля','16.5'],
  pawn:['pawns','Ослабление пешки','28.5'],square:['pawns','Ослабление поля','28.4'],
  passive:['activity','Пассивное отступление','28.10'],invasion:['activity','Вторжение ладьи'],
  outpost:['activity','Допущенный форпост коня','14.3'],
  trade:['material','Невыгодный выбор размена','28.11'],
  greedy:['material','Взятие с пропуском мата','28.9'],
  gambit:['theory','Теоретический гамбит','28.40'],
  bookOffer:['theory','Предложение материала в теории','28.41'],
  giveaway:['material','Убыточная отдача материала','28.17'],
  opposition:['ending','Потеря оппозиции','19.11'],stalemate:['ending','Пат в выигранной позиции'],
  endError:['ending','Другая ошибка в эндшпиле','28.14'],
  allowedTrap:['awareness','Нападение без безопасного отхода фигуры','28.18'],
  missedTrap:['tactics','Упущенная ловушка фигуры','28.19'],
  allowedIntermezzo:['awareness','Допущенный промежуточный шах','28.20'],
  missedIntermezzo:['tactics','Упущенный промежуточный шах','28.21'],
  earlyRecapture:['tactics','Ответное взятие вместо промежуточного шаха','28.22'],
  lostSequence:['awareness','Потеря материала в варианте движка','28.23'],
  missedSequence:['tactics','Упущенный выигрыш в варианте движка','28.24'],
  removedGuard:['awareness','Снятие защиты','28.25'],
  lostPawn:['material','Потеря пешки','28.26'],
  allowedRestriction:['awareness','Допущенное нападение на стеснённого ферзя','28.27'],
  missedRestriction:['tactics','Упущенное нападение на стеснённого ферзя','28.28'],
  allowedForcedMate:['king','Допущенный форсированный мат','28.30'],
  missedForcedMate:['tactics','Упущенный форсированный мат','28.31'],
  unsafeRecapture:['king','Ответное взятие допускает мат','28.32'],
  allowedMateThreat:['king','Допущенная угроза мата','28.33'],
  missedMateThreat:['tactics','Упущенная угроза мата','28.34'],
  checkSequence:['awareness','Потеря материала после серии шахов','28.35'],
  intermediateCapture:['awareness','Промежуточное взятие с выигрышем материала','28.36'],
  passedAdvance:['ending','Допущенное продвижение проходной','28.37'],
  missedAdvance:['ending','Упущенное продвижение проходной','28.38'],
  kingEntry:['ending','Вторжение короля к пешке','28.39'],
  pawnLine:['material','Потеря пешки в варианте движка','28.42'],
  missedPawnLine:['tactics','Упущенный выигрыш пешки в варианте','28.43'],
  unknown:['unknown','Причина не установлена']
};
export const chance=x=>100/(1+Math.exp(-.00368208*Math.max(-1000,Math.min(1000,x))));
export const weightOf=loss=>Number.isFinite(loss)&&loss>=2?(loss/10)**1.3:0;
const score=x=>Number.isFinite(x)&&Math.abs(x)<=100000;
const uci=u=>typeof u==='string'&&/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u);
const play=(c,u)=>c.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
const events=(fen,u,ctx)=>new Set(detectNeutral(fen,u,ctx).map(e=>e.id));
const has=(ids,...keys)=>keys.some(k=>ids.has(k));
function tactic(ids){
  if(has(ids,'1.1','1.2','1.3','1.4','1.5','1.6','1.7','1.8','1.9','1.10','1.11','1.12','1.13','1.14','1.15'))return 'fork';
  if(has(ids,'1.23','1.24'))return 'pin';
  if(has(ids,'1.34','1.35','1.36','1.37'))return 'skewer';
  if(has(ids,'1.40','1.41','1.42','1.44','1.47'))return 'discovery';
}
// Count pre-existing direct threats independently of the player's choice.
// A hypothetical pass is undefined in check. SEE includes legal recaptures.
function threats(c,side=c.turn(),unresolved=new Set()){
  const risk=new Set();
  const parts=c.fen().split(' ');
  if(c.turn()===side){
    if(c.inCheck())return risk;
    parts[1]=side==='w'?'b':'w';parts[3]='-';
  }
  const fen=parts.join(' '),enemy=new Chess(fen);
  for(const m of enemy._moves()){
    if(!m.captured||m.captured==='p')continue;
    const sq=n=>'abcdefgh'[n&7]+(8-(n>>4));
    const net=see(fen,sq(m.from)+sq(m.to)+(m.promotion||''));
    if(!known(net))unresolved.add(sq(m.to));
    else if(net>=3)risk.add(sq(m.to));
  }
  return risk;
}
// A measured defensive opportunity is present before the decision and
// removable by the best move. A newly created fork still receives weight,
// but does not inflate this conditional rate's numerator or denominator.
function priorForks(c,optimal,ply){
  if(c.inCheck())return [];
  const parts=c.fen().split(' ');parts[1]=c.turn()==='w'?'b':'w';parts[3]='-';
  const fen=parts.join(' '),enemy=new Chess(fen),result=[];
  const sq=n=>'abcdefgh'[n&7]+(8-(n>>4));
  const targets=enemy.board().flat().filter(p=>p&&p.color===c.turn()&&p.type!=='p');
  for(const m of enemy._moves()){
    if(!['n','p'].includes(m.piece)||m.promotion)continue;
    const dest=sq(m.to);
    enemy._makeMove(m);
    const double=targets.filter(t=>t.square!==dest&&enemy.attackers(t.square,parts[1]).includes(dest)).length>=2;
    enemy._undoMove();
    if(!double)continue;
    const u=sq(m.from)+dest;
    if(!nonLosing(see(fen,u))||tactic(events(fen,u,{ply:ply+1}))!=='fork')continue;
    if(sameThreat(optimal,u,'fork',ply,fen)===false)result.push(u);
  }
  return result;
}
function sameThreat(optimal,u,kind,ply,actual){
  try{play(new Chess(optimal.fen()),u);}catch{return false;}
  const net=see(actual,u),alt=see(optimal.fen(),u);
  if(!known(net)||!known(alt))return null;
  if(net>=0&&(alt<0||net-alt>=3))return false;
  return tactic(events(optimal.fen(),u,{ply:ply+1}))===kind;
}
const missed={fork:'missedFork',pin:'missedPin',skewer:'missedSkewer',discovery:'missedDiscovery'};
export function assessPosition({fen,played,best,reply,cp,after,lines,ply=0,previous,twoBack,opening=null,bestLine,replyLine}){
  if(!score(cp)||!score(after)||!uci(played)||!uci(best)||!Array.isArray(lines)||
    lines[0]?.[0]!==best||lines[0]?.[1]!==cp)return null;
  const c=new Chess(fen), legal=c._moves();
  if(legal.length<2)return null;
  const chosen=new Chess(fen), optimal=new Chess(fen);
  const move=play(chosen,played), top=play(optimal,best);
  const terminal=chosen.isCheckmate()||chosen.isDraw();
  const answer=reply&&!terminal?play(new Chess(chosen.fen()),reply):null;
  const same=lines.find(x=>x[0]===played);
  const value=terminal?(chosen.isCheckmate()?100000:0):same?same[1]:after;
  if(!score(value))return null;
  const loss=Math.max(0,chance(cp)-chance(value)),weight=weightOf(loss);
  const phase=phaseOf(fen,ply), risk=threats(c), opportunities=new Set();
  const bestGain=top.captured?see(fen,best):0;
  const bestMate=top.san.endsWith('#');
  const ctx={ply,previous,twoBack,lines};
  const bestIds=events(fen,best,ctx), attack=tactic(bestIds);
  const unresolved=new Set();
  const remaining=risk.size?threats(optimal,c.turn(),unresolved):risk;
  const preventable=new Set([...risk].filter(x=>!remaining.has(x)&&!unresolved.has(x)));
  if(preventable.size)opportunities.add('ignoredThreat');
  const forks=priorForks(c,optimal,ply);
  if(forks.length)opportunities.add('fork');
  if(bestMate)opportunities.add('missedMate');
  if(!bestMate&&bestGain>0)opportunities.add('missedMaterial');
  if(!bestMate&&attack)opportunities.add(missed[attack]);
  if(bestIds.has('18.7')&&cp>=100&&nonLosing(see(fen,best)))opportunities.add('missedMateThreat');
  if(phase==='end'&&bestIds.has('19.4')&&cp>=100&&nonLosing(see(fen,best)))opportunities.add('missedAdvance');
  if(phase==='open'&&bestIds.has('11.1')&&!bestIds.has('21.17')&&legal.some(m=>m.piece==='q'))
    opportunities.add('queen');
  if(cp>90000&&cp<99900)opportunities.add('missedForcedMate');
  const base={ply,phase,opening,played,best,reply:answer?.lan??null,loss,weight,
    scoreSource:terminal?'terminal':same?'sameSearch':'nextPosition',
    opportunities:[...opportunities]};
  if(!weight)return base;
  // The neutral detector normally gates 28.* on coarse grades. Re-evaluate
  // geometry for inaccuracies too, without changing any stored move grade.
  const own=events(fen,played,{...ctx,cls:loss>=20?'blunder':'mistake',next:answer?.lan});
  const enemy=answer?events(chosen.fen(),answer.lan,{ply:ply+1,previous:move,twoBack:previous}):new Set();
  const counter=tactic(enemy);
  const evidence={played:[...own],best:[...bestIds],reply:[...enemy]};
  const result=(cause,source)=>{
    const split=cause==='hanging'&&phase==='open'&&own.has('28.7')&&answer?.to===move.to&&
      move.piece==='q'&&top.piece!=='q'&&bestIds.has('11.1')&&
      !lines.some(([u,v])=>u.startsWith(move.from)&&chance(cp)-chance(v)<2);
    const allocations=[{cause,group:CAUSES[cause][0],fraction:split?0.8:1}];
    if(split)allocations.push({cause:'queen',group:'opening',fraction:0.2});
    const measured=opportunities.has(cause)&&(cause!=='fork'||forks.includes(reply));
    return {...base,cause,group:CAUSES[cause][0],source,evidence,allocations,measured};
  };
  // One primary attribution per decision. Stage and coincident motifs stay
  // available in evidence and never receive a second copy of the loss.
  if(bestMate&&!move.san.endsWith('#'))return result('missedMate','best');
  if(chosen.isStalemate()&&cp>0)return result('stalemate','played');
  if(answer?.san.endsWith('#'))return result(own.has('28.9')?'greedy':'allowedMate','reply');
  const explain=()=>researchCause({phase,own,enemy,bestIds,fen,move,top,answer,previous,optimal,chosen,cp,value,loss,bestLine,replyLine});
  const attributed=x=>({...result(x.cause,x.source),detail:x.facts});
  if(cp>90000||value< -90000){
    const x=explain();
    if(x&&x.cause.endsWith('ForcedMate'))return attributed(x);
  }
  const gain=answer?.captured?see(chosen.fen(),answer.lan):0;
  const gave=see(fen,played);
  const won=move.captured?gave:0;
  // Compare the entire local exchange, not just the value of the recapture.
  const recapture=answer?.captured&&(answer.to===move.to||
    answer.flags.includes('e')&&answer.to[0]+answer.from[1]===move.to);
  const localLoss=recapture&&gain>0&&gave!==null&&gave<0;
  let compensated=false;
  if(localLoss){
    // openingLine carries the last match forward. Only this exact ply is evidence.
    if(phase==='open'&&opening?.ply===ply+1){
      const gambit=/gambit/i.test(opening.name)&&move.piece==='p';
      return attributed({cause:gambit?'gambit':'bookOffer',source:'played',
        facts:{name:opening.name,net:gave,reply:answer.lan}});
    }
    const pv=variation(chosen.fen(),replyLine,answer.lan);
    const taken=(VAL[move.captured]||0)+(move.promotion?VAL[move.promotion]-1:0);
    compensated=!!(pv?.settled&&pv.balance<=taken)||
      (same&&value>=-100&&cp-value<=50);
    if(compensated)base.materialContext={net:gave,compensated:true};
  }
  if(recapture&&move.captured&&gave===0)base.materialContext={net:0,equalExchange:true};
  if(answer?.captured&&answer.captured!=='p'&&gain>=3&&preventable.has(answer.to)&&!recapture)return result('ignoredThreat','reply');
  if(answer?.captured&&answer.captured!=='p'&&gain>=3&&
     (recapture?localLoss&&!compensated:own.has('28.1')&&known(won)&&won<=0))
    return result(move.captured&&recapture?'giveaway':'hanging','reply');
  if(bestGain>=3&&won!==null&&won<bestGain&&best!==played)return result('missedMaterial','best');
  if(counter&&answer&&(counter!=='fork'||nonLosing(see(chosen.fen(),answer.lan)))&&sameThreat(optimal,answer.lan,counter,ply,chosen.fen())===false)return result(counter,'reply');
  if(bestGain>0&&won!==null&&won<bestGain&&best!==played)return result('missedMaterial','best');
  if(attack&&tactic(own)!==attack)return result(missed[attack],'best');
  for(const [id,cause] of [['19.11','opposition'],['28.11','trade'],['28.8','castle'],['16.5','shield'],
    ['28.5','pawn'],['28.4','square'],['28.10','passive'],['28.7','queen'],['21.13','repetition'],['28.6','lag']]){
    if(!own.has(id))continue;
    const alt={'28.7':'21.17','28.4':'13.10','28.5':'13.10'}[id]||id;
    if(bestIds.has(alt))continue;
    if(cause==='lag'&&!bestIds.has('11.1'))continue;
    if(cause==='castle'&&top.flags.match(/[kq]/))continue;
    return result(cause,'played');
  }
  if(answer&&has(enemy,'14.12','14.13','15.6')&&answer.piece==='r')return result('invasion','reply');
  if(answer&&enemy.has('14.3'))return result('outpost','reply');
  if(localLoss&&!compensated)return result('giveaway','reply');
  const extra=explain();
  if(extra)return attributed(extra);
  const fallback=lineEvidence({fen,played,best,reply,cp,value,loss,lines,bestLine,replyLine});
  if(fallback?.cause)return attributed(fallback);
  return {...result('unknown','context'),...fallback};
}

function validate(c,a,i){
  const cp=a.whiteCp[i],best=a.best[i],lines=a.mpv[i];
  if(!score(cp)||!Array.isArray(lines))return false;
  if(!best&&!lines.length){
    const p=new Chess(c.fen());
    return p.isCheckmate()?cp===(p.turn()==='w'?-100000:100000):p.isDraw()&&cp===0;
  }
  if(!uci(best)||lines[0]?.[0]!==best||lines[0]?.[1]!==cp*(i%2?-1:1))return false;
  const seen=new Set();
  for(const x of lines){
    if(!Array.isArray(x)||!uci(x[0])||!score(x[1])||seen.has(x[0]))return false;
    const u=x[0],dest=(8-Number(u[3]))*16+u.charCodeAt(2)-97;
    if(!c._moves({square:u.slice(0,2)}).some(m=>m.to===dest&&m.promotion===u[4]))return false;
    seen.add(u);
  }
  return true;
}
// null = unsupported/incomplete analysis or cancellation, never a clean game.
export async function scanWeaknesses(g,{catalog=null,active=()=>true}={}){
  const a=g?.analysis,n=g?.moves?.length;
  if(!active()||!Array.isArray(g?.moves)||!n||!['white','black'].includes(g.color)||!(a?.v>=3)||
    ![a.whiteCp,a.best,a.mpv].every(x=>Array.isArray(x)&&x.length===n+1))return null;
  const c=new Chess(),history=[],fens=[];
  let start=performance.now();
  const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  for(let i=0;i<=n;i++){
    if(!active()||!validate(c,a,i))return null;
    fens.push(c.fen());
    if(i<n){
      if(!uci(g.moves[i]))return null;
      try{const m=play(c,g.moves[i]);if(m.lan!==g.moves[i])return null;history.push(m);}catch{return null;}
    }
    if(performance.now()-start>12){await pause();start=performance.now();}
  }
  const line=openingLine(g,catalog,fens), errors=[],counts={};
  const sign=g.color==='white'?1:-1;
  let decisions=0;
  for(let i=sign===1?0:1;i<n;i+=2){
    if(!active())return null;
    if(!a.best[i])continue;
    let r;try{r=assessPosition({fen:fens[i],played:g.moves[i],best:a.best[i],reply:a.best[i+1],
      cp:sign*a.whiteCp[i],after:sign*a.whiteCp[i+1],lines:a.mpv[i],ply:i,
      bestLine:a.pv?.[i],replyLine:a.pv?.[i+1],previous:history[i-1],twoBack:history[i-2],opening:line[i]??null});}
    catch(e){throw Error(`Партия ${g.id} · ход ${Math.floor(i/2)+1} ${g.color==='white'?'белых':'чёрных'} · слабости: ${e.message}`,{cause:e});}
    if(r){
      decisions++;
      for(const k of r.opportunities)counts[k]=(counts[k]||0)+1;
      if(r.weight){
        r.position=fens[i].split(' ').slice(0,4).join(' ');
        const u=r.source==='best'?r.best:r.reply;
        const board=r.source==='best'?cAt(i):cAt(i+1);
        function cAt(index){return new Chess(fens[index]);}
        if(u)r.action=[u,board.get(u.slice(0,2))?.type,board.get(u.slice(2,4))?.type||'-'].join('/');
        errors.push(r);
      }
    }
    if(performance.now()-start>12){await pause();start=performance.now();}
  }
  return active()?{version:WEAKNESS_VERSION,gameId:g.id??null,color:g.color,decisions,counts,errors}:null;
}
export function summarizeWeaknesses(results){
  const row=()=>({errors:0,games:0,weight:0,lossSum:0,measuredErrors:0,opportunityGames:0});
  const groups=Object.fromEntries(Object.keys(GROUPS).map(k=>[k,row()]));
  const causes=Object.fromEntries(Object.keys(CAUSES).map(k=>[k,row()]));
  const report={version:WEAKNESS_VERSION,analyzedGames:0,legacyGames:0,skipped:0,decisions:0,errors:0,totalWeight:0,groups,causes};
  report.unresolvedByPhase=Object.fromEntries(['open','mid','end'].map(k=>[k,{errors:0,weight:0,unresolved:0,unresolvedWeight:0}]));
  report.episodes=0;report.recurring=[];
  for(const r of results){
    if(!r||![1,2,3,4,5,6,WEAKNESS_VERSION].includes(r.version)){report.skipped++;continue;}
    if(r.version<WEAKNESS_VERSION)report.legacyGames++;
    report.analyzedGames++;report.decisions+=r.decisions;
    for(const [k,n] of Object.entries(r.counts)){
      causes[k].opportunities=(causes[k].opportunities||0)+n;
      if(n)causes[k].opportunityGames++;
    }
    const seen=new Set();
    let last=null;
    for(const e of r.errors){
      const phase=report.unresolvedByPhase[e.phase];
      if(phase){
        phase.errors++;phase.weight+=e.weight;
        if(e.cause==='unknown'||e.cause==='endError'){phase.unresolved++;phase.unresolvedWeight+=e.weight;}
      }
      // Only chain adjacent decisions with the same concrete attack and
      // target. No statistical discount is applied to the original losses.
      const key=e.detail?.square&&['allowedTrap','missedTrap','allowedRestriction','missedRestriction'].includes(e.cause)
        ?[e.cause,e.source==='best'?e.best:e.reply,e.detail.square].join('/') :
        e.action&&['missedMaterial','missedMate','missedFork','missedPin','missedDiscovery','missedSkewer','fork','ignoredThreat','pin','discovery','invasion'].includes(e.cause)
        ?[e.cause,e.source,e.action].join('/') : null;
      if(key&&last?.key===key&&last.plies.at(-1)+2===e.ply){
        last.plies.push(e.ply);last.weight+=e.weight;
        if(last.plies.length===2)report.recurring.push(last);
      }else{
        report.episodes++;
        last=key?{key,gameId:r.gameId,color:r.color,plies:[e.ply],weight:e.weight}:null;
      }
      report.errors++;report.totalWeight+=e.weight;
      if(e.measured)causes[e.cause].measuredErrors++;
      for(const part of e.allocations)for(const x of part.cause==='endError'?[groups.unknown,causes.unknown]:[groups[part.group],causes[part.cause]]){
        if(!seen.has(x)){x.games++;seen.add(x);}
        x.weight+=e.weight*part.fraction;x.lossSum+=e.loss;x.errors++;
      }
    }
  }
  for(const x of [...Object.values(groups),...Object.values(causes)]){
    x.meanLoss=x.errors?x.lossSum/x.errors:null;
    x.sharePercent=report.totalWeight?100*x.weight/report.totalWeight:0;
    x.ratePercent=x.opportunities?100*x.measuredErrors/x.opportunities:null;
    x.weightPer100Decisions=report.decisions?100*x.weight/report.decisions:null;
  }
  return report;
}

// Keep one entry per input game, including null for unusable data. Consumers
// can open a position by gameId and ply+1 without copying the board history.
export async function analyzeWeaknesses(games,options={}){
  const {active=()=>true,onProgress=()=>{}}=options;
  const results=[];
  for(const g of games){
    if(!active())return null;
    const item=await scanWeaknesses(g,options);
    if(!active())return null;
    results.push(item);
    onProgress(results.length,games.length);
  }
  return active()?{results,summary:summarizeWeaknesses(results)}:null;
}

// A large gap is useful for review, but cannot establish a tactical cause.
export function lineEvidence({fen,played,best,reply,cp,value,loss,lines,bestLine,replyLine}){
  if(loss<5||!reply||best===played)return null;
  if(bestLine&&replyLine){
    const c=new Chess(fen),m=play(c,played);
    const good=variation(fen,bestLine,best),bad=variation(c.fen(),replyLine,reply);
    if(good?.settled&&bad?.settled&&!m.promotion){
      const net=(VAL[m.captured]||0)-bad.balance;
      const clean=v=>v.moves.every(x=>!x.promotion&&(!x.captured||x.captured==='p'));
      if(clean(good)&&clean(bad)&&(!m.captured||m.captured==='p')){
        const facts={better:good.balance,actual:net,bestLine,replyLine};
        if(net===-1&&good.balance===0&&value<=-80&&bad.moves.some((x,i)=>!(i%2)&&x.captured))
          return {cause:'pawnLine',source:'reply',facts};
        if(good.balance===1&&net===0&&cp>=80&&good.moves.some((x,i)=>!(i%2)&&x.captured))
          return {cause:'missedPawnLine',source:'best',facts};
      }
    }
  }
  if(lines?.length>=3&&lines[0][0]===best){
    const second=Math.max(...lines.slice(1).map(x=>x[1]));
    if(cp>=-50&&cp<=80&&second<=-150&&value<=-150)return {critical:'defense'};
    if(cp>=180&&second<=50&&value<=50)return {critical:'advantage'};
  }
  return null;
}
