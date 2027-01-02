import {known, nonLosing, profitableSee, losing} from './see-result.js';
// Research-only evidence. Never splice played continuations into engine lines.
import {Chess} from './vendor/chess.js';
import {see,VAL} from './style-v4.js?v=4';

const play=(board,u)=>board.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
const check=m=>m?.san.includes('+');
const gain=m=>(VAL[m.captured]||0)+(m.promotion?VAL[m.promotion]-1:0);
const legal=(board,u)=>{try{return play(board,u);}catch{return null;}};

export function variation(fen,line,root){
  if(!Array.isArray(line)||!root||line[0]!==root)return null;
  const c=new Chess(fen),moves=[];
  let balance=0;
  for(const u of line.slice(0,7)){
    if(typeof u!=='string'||!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u))return null;
    const m=legal(c,u);
    if(!m||m.lan!==u)return null;
    balance+=(moves.length%2?-1:1)*gain(m);
    moves.push(m);
  }
  // Reject transitory material swings at the horizon, including captures
  // on other squares than the last move and unresolved checks.
  let settled=moves.length>=4&&!c.inCheck()&&!c.isDraw();
  if(settled){
    for(const m of c.moves({verbose:true})){
      if(!m.captured&&!m.promotion)continue;
      const v=see(c.fen(),m.lan);
      if(v===null||v>0){settled=false;break;}
    }
  }
  return {moves,balance,settled};
}

function captures(board,square){
  return board.moves({verbose:true}).filter(m=>m.captured&&m.to===square);
}
function profitable(board,square){
  let result=false;
  for(const m of captures(board,square)){
    const net=see(board.fen(),m.lan);
    if(profitableSee(net))return true;
    if(!known(net))result=null;
  }
  return result;
}
function onTurn(board,side){
  if(board.turn()===side)return new Chess(board.fen());
  if(board.inCheck())return null;
  const parts=board.fen().split(' ');parts[1]=side;parts[3]='-';
  return new Chess(parts.join(' '));
}

// Immediate mobility is a geometric observation, not proof of forced loss.
const unknownPressure=Symbol('unknown pressure');
function pressure(m){
  if(!m||m.captured||check(m)||m.piece==='k')return null;
  const board=new Chess(m.after),before=new Chess(m.before);
  const v=see(m.before,m.lan);
  if(!known(v))return unknownPressure;
  if(v<0)return null;
  const targets=board.board().flat().filter(p=>p&&p.color===board.turn()&&
    VAL[p.type]>VAL[m.piece]&&board.attackers(p.square,m.color).includes(m.to)&&
    !before.attackers(p.square,m.color).includes(m.from));
  for(const p of targets.sort((a,b)=>VAL[b.type]-VAL[a.type])){
    const attack=onTurn(board,m.color);
    if(!attack)continue;
    const gainPossible=profitable(attack,p.square);
    if(gainPossible===null)return unknownPressure;
    if(!gainPossible)continue;
    const exits=board.moves({square:p.square,verbose:true});
    const safe=[];
    for(const exit of exits){
      const net=see(board.fen(),exit.lan);
      if(!known(net))return unknownPressure;
      if(nonLosing(net))safe.push(exit.lan);
    }
    if(!safe.length||p.type==='q'&&safe.length<=2&&exits.length>=4)
      return {square:p.square,piece:p.type,exits:exits.length,safe};
  }
  return null;
}
function threatSurvives(optimal,answer,target){
  const copy=new Chess(optimal.fen());
  if(copy.get(target.square)?.type!==target.piece)return false;
  const m=legal(copy,answer.lan);
  return !!m&&copy.attackers(target.square,m.color).includes(m.to)&&
    !!pressure(m);
}

// The previous capturing piece could be taken back immediately. Instead a
// different check intervenes. Only classify when the comparison is concrete.
function between(previous,first,pv){
  if(!previous?.captured||!check(first)||first.to===previous.to)return false;
  const c=new Chess(first.before);
  if(!captures(c,previous.to).length)return false;
  return !!first.captured||!!(pv?.moves[2]?.captured&&pv.moves[2].to===previous.to);
}

// A countercheck gains time to take the attacker. Verify the capture
// remains profitable against every legal response, not just the game reply.
function counterCheck(attack,first){
  if(!attack||!check(first)||!first.captured||first.to===attack.to)return null;
  const before=new Chess(first.before),after=new Chess(first.after);
  const queen=before.board().flat().find(p=>p?.type==='q'&&p.color===first.color);
  if(!queen||first.from===queen.square||!before.attackers(queen.square,attack.color).includes(attack.to))return null;
  const replies=after.moves({verbose:true});
  if(!replies.length||replies.length>12)return null;
  for(const m of replies){
    const c=new Chess(m.after);
    if(!c.get(attack.to)||c.get(attack.to).color!==attack.color||
       !captures(c,attack.to).some(t=>t.from===queen.square&&profitableSee(see(c.fen(),t.lan))))return null;
  }
  return {square:attack.to,check:first.lan,defenses:replies.length};
}

export function researchCause({phase,own,enemy,bestIds,fen,move,top,answer,previous,optimal,chosen,cp,value,loss,bestLine,replyLine}){
  const hit=(cause,source,facts)=>({cause,source,facts});
  if(cp>90000&&value<90000&&cp<99900)
    return hit('missedForcedMate','best',{mateIn:(100000-cp)/100});
  if(cp> -90000&&value< -90000&&value> -99900&&answer)
    return hit('allowedForcedMate','reply',{mateIn:(100000+value)/100});
  const best=variation(fen,bestLine,top.lan);
  const reply=answer?variation(chosen.fen(),replyLine,answer.lan):null;
  if(loss>=5&&value<=-100&&answer){
    const alt=legal(new Chess(optimal.fen()),answer.lan);
    const lines=matingRecaptures(answer);
    if(Array.isArray(lines)&&matingRecaptures(alt)===null)return hit('unsafeRecapture','reply',{lines});
    if(enemy.has('18.7')&&nonLosing(see(answer.before,answer.lan))){
      const threat=threatAfter(answer);
      if(threat&&!threatAfter(alt))return hit('allowedMateThreat','reply',{first:answer.lan,threat});
    }
    if(own.has('28.12')&&nonLosing(see(answer.before,answer.lan))&&!check(answer)){
      const targets=exposedTarget(answer);
      if(targets.length&&exposedTarget(alt,true).length===0){
        const facts={attack:answer.lan,targets};
        if(own.has('28.2'))return hit('fork','reply',facts);
        if(own.has('28.3')&&enemy.has('1.31'))return hit('pin','reply',facts);
      }
    }
    if(reply?.settled&&reply.balance-gain(move)>=2){
      const ms=reply.moves, facts={line:ms.map(m=>m.lan),net:reply.balance-gain(move)};
      const other=new Chess(optimal.fen());
      const target=check(ms[0])&&check(ms[2])?4:2;
      const mayStillWin=ms.slice(0,target+1).every((m,i)=>{
        const next=legal(other,m.lan);
        return next&&next.captured===m.captured&&check(next)===check(m)&&
          (i!==target||potentialGain(see(next.before,next.lan),true));
      });
      if(!mayStillWin&&check(ms[0])&&check(ms[2])&&ms[4]?.captured&&profitableSee(see(ms[4].before,ms[4].lan)))
        return hit('checkSequence','reply',facts);
      if(!mayStillWin&&ms[0].captured&&ms[1].captured&&ms[1].to===ms[0].to&&ms[2].captured&&
         ms[2].to!==ms[0].to&&profitableSee(see(ms[2].before,ms[2].lan)))
        return hit('intermediateCapture','reply',facts);
    }
  }
  if(loss>=5&&cp>=100&&bestIds.has('18.7')&&!own.has('18.7')&&nonLosing(see(fen,top.lan))){
    const threat=threatAfter(top);
    if(threat&&!threatAfter(move))return hit('missedMateThreat','best',{first:top.lan,threat});
  }
  if(loss>=5&&phase==='end'){
    const ending=endgame(move,top,answer,optimal,own,enemy,bestIds,cp,value);
    if(ending)return ending;
  }
  if(loss>=4&&between(previous,top,best)&&!check(move)){
    const takeBack=move.captured&&move.to===previous.to;
    if(takeBack||best?.moves[2]?.to===previous.to)
      return hit(takeBack?'earlyRecapture':'missedIntermezzo','best',{square:previous.to,check:top.lan});
  }
  if(loss>=4&&between(move,answer,reply)){
    const same=new Chess(optimal.fen()),alt=legal(same,answer.lan);
    if(!alt||!check(alt))return hit('allowedIntermezzo','reply',{square:move.to,check:answer.lan});
  }
  if(loss>=5){
    const counter=counterCheck(move,answer);
    if(counter)return hit('allowedIntermezzo','reply',counter);
    const missed=counterCheck(previous,top);
    if(missed&&move.piece==='q'&&!check(move))return hit('missedIntermezzo','best',missed);
  }
  if(loss>=10){
    const threat=value<=-150?pressure(answer):null;
    if(threat&&threat!==unknownPressure&&!threatSurvives(optimal,answer,threat))
      return hit(threat.safe.length?'allowedRestriction':'allowedTrap','reply',threat);
    const opportunity=cp>=150?pressure(top):null;
    const actual=opportunity&&opportunity!==unknownPressure?pressure(move):unknownPressure;
    if(actual!==unknownPressure&&actual?.square!==opportunity.square)
      return hit(opportunity.safe.length?'missedRestriction':'missedTrap','best',opportunity);
  }
  if(answer?.captured&&answer.to!==move.to&&!move.captured&&
     profitableSee(see(chosen.fen(),answer.lan))&&!optimal.inCheck()&&profitable(optimal,answer.to)===false){
    const c=new Chess(fen);
    if(c.attackers(answer.to,move.color).includes(move.from)&&
       !chosen.attackers(answer.to,move.color).includes(move.to)&&
       !c.inCheck()&&profitable(onTurn(c,answer.color),answer.to)===false)
      return hit('removedGuard','played',{defender:move.from,target:answer.to});
    if(answer.captured==='p'&&loss>=4&&value<=-50&&!move.promotion&&
       !c.inCheck()&&optimal.get(answer.to)?.type==='p'&&
       (!reply||reply.balance>=1&&reply.settled))
      return hit('lostPawn','reply',{square:answer.to});
  }
  if(loss<5||!best?.settled||!reply?.settled)return null;
  const better=best.balance,actual=gain(move)-reply.balance;
  const facts={better,actual,plies:[best.moves.length,reply.moves.length]};
  if(better-actual<2)return null;
  if(actual<=-2&&value<=-120&&reply.moves.slice(2).some((m,i)=>i%2===0&&m.captured))
    return hit('lostSequence','reply',facts);
  if(better>=2&&cp>=120&&best.moves.slice(2).some((m,i)=>i%2===0&&m.captured))
    return hit('missedSequence','best',facts);
  return null;
}

function mate(board){
  return board?.moves({verbose:true}).find(m=>m.san.endsWith('#'))?.lan;
}
function threatAfter(m){
  if(!m)return null;
  return mate(onTurn(new Chess(m.after),m.color));
}
function matingRecaptures(first){
  if(!first?.captured)return null;
  const net=see(first.before,first.lan);
  if(!known(net))return undefined; // Only null rules the tactic out.
  if(!losing(net))return null;
  const replies=captures(new Chess(first.after),first.to);
  if(!replies.length)return null;
  const lines=replies.map(r=>[first.lan,r.lan,mate(new Chess(r.after))]);
  return lines.every(l=>l[2])?lines:null;
}

function endgame(move,top,answer,optimal,own,enemy,bestIds,cp,value){
  const hit=(cause,source,facts)=>({cause,source,facts});
  const alt=answer&&legal(new Chess(optimal.fen()),answer.lan);
  if(answer&&enemy.has('19.4')&&!alt&&value<=-100&&nonLosing(see(answer.before,answer.lan)))
    return hit('passedAdvance','reply',{advance:answer.lan});
  if(bestIds.has('19.4')&&!own.has('19.4')&&cp>=100&&nonLosing(see(top.before,top.lan)))
    return hit('missedAdvance','best',{advance:top.lan});
  if(answer?.piece!=='k'||answer.captured||alt||value> -100||!enemy.has('19.1'))return null;
  const before=new Chess(answer.before),after=new Chess(answer.after);
  const men=after.board().flat().filter(Boolean);
  if(men.some(p=>!['p','k'].includes(p.type)))return null;
  const pawn=men.find(p=>p.type==='p'&&p.color===move.color&&
    !before.isAttacked(p.square,answer.color)&&after.attackers(p.square,answer.color).includes(answer.to)&&
    !after.isAttacked(p.square,move.color)&&optimal.get(p.square)?.color===move.color);
  if(pawn)return hit('kingEntry','reply',{entry:answer.lan,target:pawn.square});
}

// A neutral fork or pin alone may be harmless. Require a new profitable
// target for the attacking piece, with the same reply tested after defense.
function potentialGain(net,includeUnknown){
  return known(net)?profitableSee(net):includeUnknown;
}
function exposedTarget(first,includeUnknown=false){
  if(!first||check(first)||first.piece==='k')return [];
  const c=onTurn(new Chess(first.after),first.color);
  if(!c)return [];
  return c.moves({square:first.to,verbose:true}).filter(m=>m.captured&&
    VAL[m.captured]>=3&&potentialGain(see(c.fen(),m.lan),includeUnknown)).map(m=>m.to);
}
