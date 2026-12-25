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
  return captures(board,square).some(m=>see(board.fen(),m.lan)>0);
}
function onTurn(board,side){
  if(board.turn()===side)return new Chess(board.fen());
  if(board.inCheck())return null;
  const parts=board.fen().split(' ');parts[1]=side;parts[3]='-';
  return new Chess(parts.join(' '));
}

// Immediate mobility is a geometric observation, not proof of forced loss.
function pressure(m){
  if(!m||m.captured||check(m)||m.piece==='k')return null;
  const board=new Chess(m.after),before=new Chess(m.before);
  const v=see(m.before,m.lan);
  if(v===null||v<0)return null;
  const targets=board.board().flat().filter(p=>p&&p.color===board.turn()&&
    VAL[p.type]>VAL[m.piece]&&board.attackers(p.square,m.color).includes(m.to)&&
    !before.attackers(p.square,m.color).includes(m.from));
  for(const p of targets.sort((a,b)=>VAL[b.type]-VAL[a.type])){
    const attack=onTurn(board,m.color);
    if(!attack||!profitable(attack,p.square))continue;
    const exits=board.moves({square:p.square,verbose:true});
    const safe=[];
    for(const exit of exits){
      const net=see(board.fen(),exit.lan);
      if(net===null||net>=0)safe.push(exit.lan);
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
       !captures(c,attack.to).some(t=>t.from===queen.square&&see(c.fen(),t.lan)>0))return null;
  }
  return {square:attack.to,check:first.lan,defenses:replies.length};
}

export function researchCause({fen,move,top,answer,previous,optimal,chosen,cp,value,loss,bestLine,replyLine}){
  const hit=(cause,source,facts)=>({cause,source,facts});
  if(cp>90000&&value<90000&&cp<99900)
    return hit('missedForcedMate','best',{mateIn:(100000-cp)/100});
  if(cp> -90000&&value< -90000&&value> -99900&&answer)
    return hit('allowedForcedMate','reply',{mateIn:(100000+value)/100});
  const best=variation(fen,bestLine,top.lan);
  const reply=answer?variation(chosen.fen(),replyLine,answer.lan):null;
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
    if(threat&&!threatSurvives(optimal,answer,threat))
      return hit(threat.safe.length?'allowedRestriction':'allowedTrap','reply',threat);
    const opportunity=cp>=150?pressure(top):null;
    if(opportunity&&pressure(move)?.square!==opportunity.square)
      return hit(opportunity.safe.length?'missedRestriction':'missedTrap','best',opportunity);
  }
  if(answer?.captured&&answer.to!==move.to&&!move.captured&&
     see(chosen.fen(),answer.lan)>0&&!optimal.inCheck()&&!profitable(optimal,answer.to)){
    const c=new Chess(fen);
    if(c.attackers(answer.to,move.color).includes(move.from)&&
       !chosen.attackers(answer.to,move.color).includes(move.to)&&
       !c.inCheck()&&!profitable(onTurn(c,answer.color),answer.to))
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
