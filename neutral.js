// Neutral situations, indexed by section and 1-based entry in the Notion list.
// Geometry, played continuations and analysis are distinct sources of evidence.
import { openingLine } from './openings.js?v=3';
import { Chess, SQUARES } from './vendor/chess.js';
import { see, VAL } from './style-v4.js?v=4';

const file = s => s.charCodeAt(0)-97;
const rank = (s,c) => c==='w' ? +s[1] : 9-s[1];
const sq = (x,y) => x>=0 && x<8 && y>=1 && y<=8 ? 'abcdefgh'[x]+y : null;
const step = (s,c,n=1) => sq(file(s),+s[1]+(c==='w'?n:-n));
const dist = (s,t) => Math.max(Math.abs(file(s)-file(t)),Math.abs(s[1]-t[1]));
const shade = s => (file(s)+Number(s[1]))%2;
const center = s => ['d4','e4','d5','e5'].includes(s);
const wing = s => file(s)<3 ? -1 : file(s)>4 ? 1 : 0;
const around = s => SQUARES.filter(t=>dist(s,t)===1);
const opposite = c => c==='w'?'b':'w';
const square = i => sq(i&7,8-(i>>4));
const uci = m => square(m.from)+square(m.to)+(m.promotion||'');
const pieceAt = (c,s,t,color) => {
  const p=c.get(s);return !!p&&p.type===t&&p.color===color;
};
const material = ps => ps.reduce((v,p)=>v+VAL[p.type],0);
const between = (s,t,p) => {
  const x=file(t)-file(s), y=t[1]-s[1], dx=file(p)-file(s), dy=p[1]-s[1];
  return dx*y===dy*x && dx*x+dy*y>0 && dist(s,p)<dist(s,t);
};
function position(c) {
  const pieces=c.board().flat().filter(Boolean);
  const of=(color,types='pnbrqk')=>pieces.filter(p=>p.color===color&&types.includes(p.type));
  const king=color=>of(color,'k')[0].square;
  const pawns=pieces.filter(p=>p.type==='p');
  const passed=p=>p.type==='p' && !pawns.some(q=>q.color!==p.color &&
    Math.abs(file(q.square)-file(p.square))<=1 && rank(q.square,p.color)>rank(p.square,p.color));
  const isolated=p=>p.type==='p' && !pawns.some(q=>q.color===p.color&&Math.abs(file(p.square)-file(q.square))===1);
  const pair=color=>new Set(of(color,'b').map(p=>shade(p.square))).size===2;
  const doubled=color=>of(color,'p').length-new Set(of(color,'p').map(p=>file(p.square))).size;
  const open=s=>!pawns.some(p=>file(p.square)===file(s));
  const total=material(pieces)-pawns.length;
  const end=total<=26 || (total<=32 && !pieces.some(p=>p.type==='q'));
  const locked=pawns.filter(p=>p.color==='w' && step(p.square,'w') && pieceAt(c,step(p.square,'w'),'p','b'));
  const attack=(s,t)=>{
    const p=c.get(s);
    return !!p&&c.attackers(t,p.color).includes(s);
  };
  const shield=color=>of(color,'p').filter(p=>dist(p.square,king(color))===1 && rank(p.square,color)>rank(king(color),color));
  const protectedByPawn=(s,color)=>c.attackers(s,color).some(t=>c.get(t).type==='p');
  const connections=(color,a,b)=>of(color,a).flatMap(p=>of(color,b)
    .filter(q=>q!==p && attack(p.square,q.square)).map(q=>[p.square,q.square]));
  return {c,pieces,of,king,pawns,passed,isolated,pair,doubled,open,end,locked,attack,shield,protectedByPawn,connections};
}

// Legal moves on a hypothetical turn. Never pass out of check or transfer EP rights.
function asTurn(c,color) {
  if(c.turn()===color) return c;
  if(c.inCheck()) return null;
  const f=c.fen().split(' '); f[1]=color; f[3]='-';
  return new Chess(f.join(' '));
}
function mateInOne(c) {
  if(!c) return null;
  for(const m of c._moves()){
    c._makeMove(m);
    try { if(c.isCheckmate()) return uci(m); }
    finally { c._undoMove(); }
  }
  return null;
}
function play(c,u) {
  if(typeof u!=='string'|| !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u)) return null;
  try { return c.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}); }
  catch { return null; }
}
function rays(P,color) {
  const out=[];
  for(const p of P.of(color,'brq')){
    for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++){
      if(!x&&!y || (p.type==='r'&&x*y)) continue;
      if(p.type==='b'&&(!x||!y)) continue;
      let first;
      for(let j=1;j<=7;j++){
        const s=sq(file(p.square)+j*x,+p.square[1]+j*y);
        if(!s) break;
        const q=P.c.get(s);
        if(!q) continue;
        if(q.color===color) break;
        if(!first){ first=s; continue; }
        out.push({source:p.square,front:first,back:s});
        break;
      }
    }
  }
  return out;
}

// A geometric attack on a piece counts as a fork arm only if the capture
// would leave the attacker's king safe, including when the opponent is in check.
function targets(P,from) {
  const p=P.c.get(from);if(!p)return [];
  const side=p.color, enemy=opposite(side);
  if(p.type==='k') return P.of(enemy).filter(p=>P.attack(from,p.square)&&!P.c.isAttacked(p.square,enemy));
  const pins=rays(P,enemy).filter(r=>r.front===from && r.back===P.king(side));
  return P.of(enemy).filter(p=>P.attack(from,p.square) &&
    pins.every(r=>p.square===r.source || between(r.source,r.back,p.square)));
}
function fork(P,from) {
  const hits=targets(P,from);
  return hits.filter(p=>p.type!=='p'||P.passed(p)).length>=2;
}

export function detectNeutral(fen,u,ctx={}) {
  const before=new Chess(fen), after=new Chess(fen), m=play(after,u);
  if(!m || m.lan!==u) return [];
  const B=position(before), A=position(after), us=m.color, them=after.turn();
  const {from,to,piece,captured,promotion}=m, type=promotion||piece;
  const k=A.king(us), king=A.king(them), r=rank(to,us);
  const check=after.inCheck(), mate=after.isCheckmate(), stale=after.isStalemate();
  const legal=after._moves(), options=before._moves();
  const future=new Chess(after.fen()), reply=play(future,ctx.next);
  const R=reply?position(future):null, follow=reply?play(new Chess(reply.after),ctx.follow):null;
  const recapture=reply?.captured && (reply.to===to || (reply.flags.includes('e')&&to===reply.to[0]+reply.from[1]));
  let value;
  const net=()=>value===undefined?(value=see(fen,u)):value;
  const trade=!!(captured && recapture && VAL[captured]===VAL[type] && !promotion && !reply.promotion);
  const open=!B.end && (ctx.ply??((Number(fen.split(' ')[5])-1)*2+(us==='b'?1:0)))<20;
  const forcedMate=follow?.san.endsWith('#') && legal.length===1;
  const roots=new Map(), conflicts=new Set();
  for(const entry of Array.isArray(ctx.lines)?ctx.lines:[]){
    if(!Array.isArray(entry)) continue;
    const [move,cp]=entry;
    if(!Number.isFinite(cp)||!options.some(x=>uci(x)===move))continue;
    if(roots.has(move)&&roots.get(move)!==cp) conflicts.add(move);
    roots.set(move,cp);
  }
  for(const move of conflicts) roots.delete(move);
  const sound=roots.has(u)?[u,roots.get(u)]:null;
  const scores=[...roots.values()];
  const compensation=forcedMate || (sound && scores.length>=2 && sound[1]>=-100 && Math.max(...scores)-sound[1]<=50);
  const error=['mistake','blunder','miss'].includes(ctx.cls);
  const sac=!!(recapture && compensation && !error && !promotion && net()<0 &&
    (forcedMate || follow?.san.endsWith('#') || check || captured || follow?.san.includes('+') ||
      (piece==='p' && (open || center(to)))));
  const quality=sac&&piece==='r'&&['n','b'].includes(captured);
  const prior=ctx.previous, previousCapture=prior?.captured && prior.to!==to;

  const hits=targets(A,to), men=hits.filter(p=>'nbrq'.includes(p.type));
  const has=t=>hits.some(p=>p.type===t), free=p=>!after.isAttacked(p.square,them);
  const weak=hits.filter(p=>p.type==='p'&&(free(p)||A.isolated(p)));
  const passed=hits.some(A.passed), heavy=men.filter(p=>'qr'.includes(p.type));
  const double=hits.filter(p=>p.type!=='p'||A.passed(p)).length>=2, danger=men.some(p=>free(p)||VAL[p.type]>VAL[type]);
  const attacked=before.isAttacked(from,them), safe=!after.isAttacked(to,them);
  const escape=attacked&&safe, tempo=check||danger;
  const rows=new Map();
  function add(ids,when,facts={}) {
    if(!when) return;
    for(const id of ids.split(' ')) if(!rows.has(id)) rows.set(id,{id,key:'neutral:'+id,move:u,color:us,facts});
  }
  const line={reply:reply?.lan,follow:follow?.lan};
  const aim={targets:hits.map(p=>p.square)};
  const offer=sac?{...line,net:net(),rootCp:sound?.[1],forcedMate:!!forcedMate}:{};
  const checkers=after.attackers(king,us);
  const discovered=A.of(us,'rbq').flatMap(p=>p.square===to || !pieceAt(before,p.square,p.type,us)?[]:
    A.of(them).filter(q=>A.attack(p.square,q.square)&&!B.attack(p.square,q.square)&&
      (between(p.square,q.square,from)||m.flags.includes('e')&&between(p.square,q.square,to[0]+from[1])))
      .map(q=>({source:p.square,target:q.square,piece:q.type})));
  if(double&&!mate){
    if(type==='n'){
      add('1.1',has('k')&&has('q'),aim);
      add('1.2',has('k')&&has('r'),aim);
      add('1.3',heavy.length>=2,aim);
      add('1.4',has('q')&&men.some(p=>p.type!=='q'&&free(p)),aim);
      add('1.5',has('k')&&passed,aim);
    }
    add('1.6',type==='p'&&has('k')&&men.length,aim);
    add('1.7',type==='p'&&men.length>=2,aim);
    add('1.8',type==='q'&&has('k')&&men.length,aim);
    add('1.9',type==='q'&&men.filter(free).length>=2,aim);
    const aligned=men.some(a=>men.some(b=>a!==b&&between(a.square,b.square,to)));
    add('1.10',type==='r'&&aligned,aim);
    add('1.11',type==='b'&&aligned,aim);
    add('1.12',type==='k'&&A.end,aim);
    add('1.13 8.1',promotion,aim);
    add('1.14',hits.filter(p=>p.type!=='p'||A.passed(p)||free(p)).length>=3,aim);
    add('1.15',previousCapture&&follow?.captured&&follow.to===prior.to,{...aim,...line});
    add('1.19',!check&&men.length&&passed,aim);
  }
  add('1.21',!check&&weak.length>=2,aim);
  add('1.17 1.22',type==='q'&&!check&&men.length&&weak.some(p=>dist(p.square,king)===1),aim);
  for(const d of discovered){
    add('1.40',d.piece==='k',d);
    add('1.41',d.piece==='q',d);
    add('1.42',d.piece==='r',d);
    add('1.43',sac&&d.piece!=='p',{...d,...offer});
    add('1.47',d.piece!=='p'&&men.some(p=>p.square!==d.target),{...d,...aim});
  }
  add('1.44',checkers.length>=2,{checkers});
  add('1.45',checkers.length>=2&&captured,{checkers});
  add('1.46',checkers.length>=2&&sac,{checkers,...offer});
  const oldRays=rays(B,us);
  for(const ray of rays(A,us)){
    const {front,back,source}=ray, a=after.get(front).type,b=after.get(back).type;
    const pin=b==='k', immobile=!legal.some(x=>square(x.from)===front);
    const existing=oldRays.some(x=>x.front===front&&x.back===back);
    add('1.31',pin&&existing&&after.attackers(front,us).length>before.attackers(front,us).length,ray);
    if(existing||mate) continue;
    add('1.23',pin,ray);
    add('1.24',b==='q'&&a!=='k'&&a!=='q',ray);
    add('1.27',pin&&a==='p'&&immobile&&!check,ray);
    add('1.28',pin&&a==='n',ray);
    add('1.29',pin&&a==='b'&&immobile&&!check,ray);
    add('1.30',pin&&a==='r'&&front[0]===back[0],ray);
    add('1.34',a==='k'&&b!=='p',ray);
    add('1.35',a==='q'&&b==='r',ray);
    add('1.36',a==='r'&&'bn'.includes(b),ray);
    add('1.37',a==='q'&&b==='p'&&!after.isAttacked(back,them),ray);
    add('1.38',b!=='p',ray);
    add('1.39',pin&&source[0]===back[0],ray);
  }
  for(const ray of oldRays){
    add('1.32',captured&&ray.back===king&&before.attackers(to,them).includes(ray.front)&&
      after.attackers(to,them).includes(ray.front)&&!legal.some(x=>square(x.from)===ray.front&&square(x.to)===to)&&!check,ray);
  }
  const pinned=rays(B,them).find(x=>x.back===B.king(us));
  add('10.7 25.19',pinned&&!rays(A,them).some(x=>x.back===k),pinned);
  if(prior && pieceAt(before,prior.to,prior.promotion||prior.piece,them)&&fork(B,prior.to)){
    add('10.8 25.20',captured&&to===prior.to&&net()!==null&&net()>=0,{source:prior.to});
  }

  // An actual continuation confirms deflections, removals and intermediate moves.
  // En passant removes the pawn beside the moving pawn, not at the destination.
  const capturedSquare=m.flags.includes('e')?to[0]+from[1]:to;
  const removal=captured&&follow?.captured&&follow.to!==to&&before.get(follow.to)?.color===them&&
    B.attack(capturedSquare,follow.to)&&!future.isAttacked(follow.to,them)&&see(reply.after,follow.lan)>0;
  add('2.15',removal,line);
  add('2.16 14.31 17.8',removal&&trade,line);
  add('17.7',removal&&trade&&B.isolated({...before.get(follow.to),square:follow.to}),line);
  add('5.10',removal&&sac,offer);
  add('5.5',removal&&quality,offer);
  add('2.1',recapture&&reply.piece==='k'&&follow?.san.endsWith('#'),line);
  add('2.2',recapture&&reply.piece==='q'&&!future.isAttacked(to,them)&&follow?.to===to&&follow.captured==='q',line);
  if(recapture&&follow&&follow.to!==to&&A.attack(reply.from,follow.to)&&!future.isAttacked(follow.to,them)&&
    (follow.san.endsWith('#')||follow.captured&&see(reply.after,follow.lan)>0)){
    add('2.6',true,line);
    add('2.4 2.9',reply.piece==='n',line);
    add('2.5',reply.piece==='p',line);
    add('2.7',reply.piece==='q'&&follow.captured==='r',line);
    add('2.8',reply.piece==='r'&&rank(reply.from,them)===1&&rank(to,them)>1&&rank(follow.to,them)===1,line);
    add('2.10',reply.piece==='b'&&follow.san.endsWith('#'),line);
    add('2.12',sac,offer);
    add('7.3',sac&&piece==='p',offer);
    add('24.15',dist(reply.from,king)<=2&&dist(reply.to,king)>2,line);
    const overload=after.attackers(to,them).length===1&&after.attackers(follow.to,them).length===1&&
      after.get(follow.to)?.color===them&&after.isAttacked(follow.to,us);
    add('2.13',overload,line);
    add('2.14 9.8',overload&&follow.captured&&VAL[follow.captured]+(VAL[captured]||0)>VAL[type],line);
  }
  for(const [x,y] of B.connections(them,'rbq','pnbrq')){
    if(!between(x,y,to)||A.attack(x,y)) continue;
    const link={source:x,target:y};
    add('3.1',true,link);
    add('3.2',['qr','rq'].includes(before.get(x).type+before.get(y).type),link);
    add('3.4',sac,{...link,...offer});
    add('15.10',x[0]!==y[0]&&x[1]!==y[1],link);
  }
  const block=A.of(them,'p').find(p=>A.passed(p)&&step(p.square,them)===to);
  add('3.6',block&&r===1&&type!=='p',{pawn:block?.square});
  add('3.7',block&&r===1&&type!=='p'&&sac,offer);
  add('10.6 19.5 25.18',block&&type!=='p',{pawn:block?.square});
  add('19.2',block&&piece==='k'&&A.end,{pawn:block?.square});
  const delayed=follow?.captured&&options.some(x=>x.captured&&square(x.to)===follow.to&&square(x.from)===follow.from)
    &&reply.to!==follow.to;
  add('4.1',delayed&&check,line);
  add('4.5',delayed&&tempo&&!captured,line);
  add('4.2',check&&follow&&follow.from!==to&&before.isAttacked(follow.from,them)&&
    rank(follow.to,us)<rank(follow.from,us)&&!new Chess(follow.after).isAttacked(follow.to,them),line);
  add('4.6',escape&&tempo&&delayed,line);
  add('4.4',double&&delayed&&previousCapture,line);
  const retreat=escape&&r<rank(from,us)&&tempo;
  add('10.5 20.2',retreat,aim);
  add('10.2 20.3 25.7',(escape||before.inCheck())&&tempo,aim);
  add('18.15 25.8',center(to)&&(escape||before.inCheck())&&tempo,aim);
  add('25.4',escape&&tempo&&wing(from)*wing(to)===-1,aim);
  const zone=around(king), ownZone=around(k);
  const near=(P,c,targets)=>[...new Set(targets.flatMap(s=>P.c.attackers(s,c)))];
  const attackers=near(A,us,zone), oldAttackers=near(B,us,zone);
  const assault=attackers.includes(to)&&attackers.length>=2&&attackers.length>oldAttackers.length;
  const kingAttack=near(B,them,around(B.king(us)));
  const attackerTrade=trade&&kingAttack.includes(to)&&type!=='p';
  add('10.4 14.32 25.3 25.9',attackerTrade,line);
  add('17.12',attackerTrade&&piece==='q'&&kingAttack.length>=2,line);
  add('17.11',trade&&captured==='b'&&B.pair(them)&&!R.pair(them),line);
  const ahead=material(B.of(us))-material(B.of(them));
  add('19.18 26.1',trade&&ahead>0&&type!=='p',{...line,ahead});
  const endTransition=!B.end&&(A.end||trade&&R.end);
  add('26.4',endTransition,trade?line:{});
  const queensOff=trade&&piece==='q'&&captured==='q';
  add('23.11',queensOff&&R.pawns.length&&!R.of(us,'qrbn').length&&!R.of(them,'qrbn').length,line);
  add('17.1',trade&&endTransition&&sound?.[1]>=150&&ahead>0,line);
  add('17.14',trade&&'qr'.includes(piece)&&oldAttackers.length>=3&&!B.shield(them).length,line);
  const declined=options.filter(x=>x.captured&&uci(x)!==u);
  const take=(!captured&&!mate&&!error)&&declined.find(x=>see(fen,uci(x))>0&&
    !mateInOne(new Chess(play(new Chess(fen),uci(x)).after)));
  add('25.14',take,{alternative:take&&uci(take)});
  add('7.16',take&&assault&&check,{alternative:take&&uci(take)});
  const avoids=!captured&&safe&&declined.some(x=>square(x.from)===from&&
    x.captured===piece&&see(fen,uci(x))===0);
  add('14.34 17.3',avoids&&assault&&piece!=='p',aim);
  add('17.13',avoids&&assault&&piece==='q',aim);
  add('17.10',avoids&&piece==='b'&&A.pair(us));
  const against=mateInOne(after);
  add('9.7',captured&&!against&&!error&&captured!=='p'&&!before.isAttacked(to,them)&&net()>0,{target:to});
  add('9.4',ctx.prevClass==='blunder'&&(mate||captured&&net()>0),{previous:prior?.lan});
  if(mate){
    const killer=checkers[0], t=after.get(killer).type;
    const support=after.attackers(killer,us).map(s=>after.get(s).type);
    const enclosed=zone.every(s=>after.get(s)?.color===them);
    const back=rank(king,them)===1&&killer[1]===king[1]&&'rq'.includes(t);
    const proof={king,checkers,support};
    add('6.1',back&&zone.filter(s=>s[1]!==king[1]).some(s=>after.get(s)?.color===them),proof);
    add('6.2','bq'.includes(t)&&killer[0]!==king[0]&&killer[1]!==king[1],proof);
    add('6.3 6.14',t==='n'&&enclosed&&prior?.captured==='q'&&ctx.twoBack?.piece==='q'&&ctx.twoBack.to===prior.to,proof);
    add('6.4',t==='r'&&A.of(us,'r').some(p=>p.square!==killer&&
      ((Math.abs(file(p.square)-file(king))===1&&killer[0]===king[0]&&zone.filter(s=>s[0]===p.square[0]).every(s=>A.attack(p.square,s)))||
       (Math.abs(p.square[1]-king[1])===1&&killer[1]===king[1]&&zone.filter(s=>s[1]===p.square[1]).every(s=>A.attack(p.square,s))))),proof);
    add('6.5',t==='r'&&zone.length===3&&support.includes('n')&&dist(killer,king)===1&&
      zone.some(s=>after.attackers(s,us).some(z=>after.get(z).type==='n'&&after.attackers(killer,us).includes(z))),proof);
    add('6.6',t==='q'&&dist(killer,king)===1&&A.shield(them).length,proof);
    add('6.7',t==='q'&&support.includes('n'),proof);
    add('6.8',t==='q'&&support.includes('b'),proof);
    add('6.9',t==='q'&&support.includes('r'),proof);
    add('6.10',t==='q'&&B.end,proof);
    add('6.15',zone.some(s=>pieceAt(after,s,'p',them)&&!after.isAttacked(s,us)),proof);
  }
  add('7.9 24.6',sac&&piece==='n'&&to[0]==='f'&&r===7,offer);
  add('7.10',recapture&&piece==='q'&&follow?.san.endsWith('#')&&VAL[captured||'k']<9&&(forcedMate||sound?.[1]>90000),line);
  add('7.11',sac&&piece==='q'&&follow&&!follow.san.endsWith('#')&&fork(position(new Chess(follow.after)),follow.to),offer);
  add('7.12',sac&&piece==='r'&&r===8,offer);
  add('7.17',sac&&!captured&&!check,offer);
  add('24.5',sac&&piece==='b'&&to[0]==='h'&&r===7,offer);
  add('24.7',quality&&'gh'.includes(to[0])&&r===5,offer);
  const broke=captured==='p'&&B.shield(them).some(p=>p.square===to);
  add('5.3 16.12',sac&&broke,offer);
  add('7.8',sac&&broke&&piece==='b',offer);
  add('16.6',broke,{king});
  add('16.7',hits.some(p=>A.shield(them).some(q=>q.square===p.square)),aim);
  add('8.2',promotion&&check,{promotion});
  add('8.3',promotion&&mate,{promotion});
  add('8.4',promotion==='n');
  add('8.5',promotion==='r'||promotion==='b',{promotion});
  if(promotion&&promotion!=='q'){
    const queen=new Chess(fen); play(queen,from+to+'q');
    add('8.7 19.7',promotion==='r'&&queen.isStalemate()&&!stale);
    add('19.7',promotion==='b'&&queen.isStalemate()&&!stale);
    add('8.6',promotion==='n'&&mateInOne(queen)&&!mateInOne(after));
  }
  const potential=mateInOne(asTurn(before,them));
  add('10.9 25.21',potential&&!against&&!mate&&!stale,{threat:potential});
  add('22.4',potential,{threat:potential});
  add('16.10 25.16',potential&&!against&&rank(B.king(us),us)===1&&potential[3]===B.king(us)[1]&&
    ['q','r'].includes(before.get(potential.slice(0,2))?.type),{threat:potential});
  const missed=!mate&&mateInOne(before);
  add('28.13',missed&&!forcedMate&&!(sound?.[1]>90000),{alternative:missed});
  const candidate=!check&&!stale&&mateInOne(asTurn(after,us));
  const threat=candidate&&(!missed||!play(new Chess(fen),candidate)?.san.endsWith('#'))&&candidate;
  add('1.18',threat&&danger,{...aim,threat});
  add('18.7',threat,{threat});
  add('24.17',threat&&legal.length&&legal.length<=6&&legal.every(x=>{
    const c=new Chess(after.fen());play(c,uci(x));return mateInOne(c);
  }),{threat});
  add('9.2',recapture&&follow?.san.endsWith('#')&&VAL[type]>(VAL[captured]||0),line);
  add('9.3',reply&&recapture&&future.isStalemate(),line);
  add('10.10 23.35 25.24',stale&&material(A.of(them))<material(A.of(us)),{saved:them});
  add('23.32',after.isInsufficientMaterial()&&!before.isInsufficientMaterial());
  add('28.14',B.end&&error,{classification:ctx.cls});
  add('28.1',ctx.cls==='blunder'&&reply?.captured&&reply.captured!=='p'&&see(m.after,reply.lan)>=3&&
    (reply.to===to||!before.isAttacked(reply.to,them)),line);
  if(error&&reply){
    const forks=fork(R,reply.to), pin=rays(R,them).find(z=>z.back===R.king(us)&&z.source===reply.to);
    add('28.2',forks,line);
    add('28.3',pin,{...line,...pin});
    add('28.12',forks||pin||reply.san.endsWith('#'),line);
  }

  // Opening, central control and changes in pawn structure.
  const home=(s,c)=>rank(s,c)===1?'rnbqkbnr'[file(s)]:null;
  const unmoved=(P,color,types)=>P.of(color,types).filter(p=>home(p.square,color)===p.type&&
    !ctx.history?.some(u=>u.slice(0,2)===p.square));
  const minor=(P,color)=>unmoved(P,color,'nb').length;
  const castle=m.flags.includes('k')||m.flags.includes('q');
  const developed=open&&'bnrq'.includes(piece)&&unmoved(B,us,piece).some(p=>p.square===from);
  const dev=developed&&'bn'.includes(piece);
  const startMinors=B.of(us,'nb').length===4;
  const long=type==='b'&&(file(to)===+to[1]-1||file(to)===8-to[1]);
  const bishopKing=type==='b'&&zone.some(s=>A.attack(to,s));
  const connected=(P,c)=>P.connections(c,'r','r').filter(([s,t])=>s[1]===t[1]);
  const newRooks=connected(A,us).length&&!connected(B,us).length;
  add('11.1',developed);
  add('11.2',dev&&piece==='n'&&unmoved(B,us,'b').length===2);
  add('11.3',dev&&piece==='b'&&unmoved(B,us,'q').length);
  add('11.4',castle&&startMinors&&!minor(A,us)&&newRooks);
  add('11.5',m.flags.includes('q'));
  add('11.6',newRooks,{rooks:connected(A,us)[0]});
  add('11.7',dev&&startMinors&&!minor(A,us));
  add('11.8 11.15 21.12',dev&&tempo,aim);
  add('11.9',dev&&long&&SQUARES.filter(s=>A.attack(to,s)).length>=6);
  add('11.10',dev&&type==='b'&&r===2&&'bg'.includes(to[0])&&pieceAt(after,step(to,us),'p',us));
  add('11.11',dev&&type==='n'&&to[0]==='f'&&r===3&&pieceAt(after,'e'+(us==='w'?5:4),'p',them));
  add('11.12',developed&&type==='q'&&startMinors&&!minor(B,us));
  add('11.14',developed&&type==='r'&&A.open(to));
  if(dev&&startMinors&&B.of(them,'nb').length===4){
    const diff=minor(B,us)-minor(B,them);
    add('11.16',diff===0);
    add('11.17',diff===1);
  }
  add('11.19',piece==='n'&&!captured&&dist(to,king)<=2&&dist(from,king)>2);
  add('11.21',piece==='r'&&!wing(from)&&wing(to)&&from[1]===to[1]);
  add('11.22',piece==='q'&&dist(to,king)<=2&&dist(from,king)>2);
  add('20.6',dev&&block);
  add('20.8',dev&&removal&&trade,line);
  const early=developed&&piece==='q'&&minor(B,us)>=3;
  add('21.17',early);
  add('28.7',early&&error);
  add('28.6',open&&error&&startMinors&&B.of(them,'nb').length===4&&minor(A,us)-minor(A,them)>=2);
  add('21.16',ctx.prevClass==='book'&&ctx.cls&&ctx.cls!=='book'&&ctx.inBook===false);
  const pawn=piece==='p'&&!promotion;
  const central=hits.filter(p=>center(p.square));
  add('12.1',center(to)&&pawn);
  add('12.2',center(to)&&!pawn&&piece!=='k'&&!B.end);
  add('12.3',pawn&&A.of(us,'p').some(p=>center(p.square)&&A.attack(to,p.square)));
  add('12.4',central.length,aim);
  add('12.5',pawn&&central.some(p=>p.type==='p'),aim);
  const fixed=pawn&&pieceAt(after,step(to,us),'p',them);
  add('12.6',fixed&&center(to));
  add('12.7',!pawn&&center(to)&&pieceAt(after,step(to,us),'p',them));
  add('12.8',!pawn&&center(to)&&prior?.to===to&&prior.captured==='p'&&captured);
  const closed=A.locked.filter(p=>'de'.includes(p.square[0])).length===2;
  const storm=pawn&&wing(to)&&r>=4&&wing(to)===wing(king)&&dist(to,king)<dist(from,king);
  const split=ctx.castles?.w&&ctx.castles?.b&&ctx.castles.w!==ctx.castles.b;
  add('12.9',closed&&pawn&&wing(to)&&r>=5&&!captured);
  add('13.34 18.14',storm&&closed);
  add('13.35',storm&&split);
  add('19.15',storm&&split&&A.end);
  add('24.1',storm&&split&&prior?.piece==='p'&&wing(prior.to)===wing(k)&&rank(prior.to,them)>=4);
  add('24.2',storm&&kingAttack.length>=2);
  add('13.36',fixed&&wing(to)&&wing(to)===wing(k)&&r<=3&&prior?.to===step(to,us));
  add('26.7',fixed);
  add('21.8',open&&!captured&&declined.some(x=>x.piece==='p'&&x.captured==='p'&&center(square(x.to))&&
    pieceAt(after,square(x.from),'p',us)&&A.attack(square(x.from),square(x.to))));
  const d5=us==='w'?'d5':'d4';
  add('21.9',open&&options.some(x=>x.captured==='p'&&x.piece==='p'&&square(x.to)===d5),{taken:to===d5&&pawn&&!!captured});
  add('7.1',sac&&pawn&&open,offer);
  add('21.1',sac&&pawn&&open&&!captured&&ahead===0&&follow&&(!follow.captured||follow.to!==to),offer);
  add('21.2',rows.has('21.1'),{...offer,accepted:true});
  add('21.14 21.15',open&&rows.has('9.2'),line);

  const samePawn=(p)=>p.color===us&&p.square===to&&pawn?from:p.square;
  const oldPawn=p=>({...p,square:samePawn(p)});
  const newIso=A.pawns.filter(p=>A.isolated(p)&&!B.isolated(oldPawn(p))).map(p=>p.square);
  const created=A.of(us,'p').filter(p=>A.passed(p)&&!B.passed(oldPawn(p)));
  const passedSquares={pawns:created.map(p=>p.square)};
  const isolated=hits.filter(A.isolated).map(p=>p.square);
  const majority=(P,w)=>P.of(us,'p').filter(p=>wing(p.square)===w).length>P.of(them,'p').filter(p=>wing(p.square)===w).length;
  const fromMajority=created.some(p=>wing(p.square)&&majority(B,wing(p.square)));
  const base=(P,color)=>P.of(color,'p').filter(p=>!P.protectedByPawn(p.square,color)&&
    P.of(color,'p').some(q=>P.attack(p.square,q.square)));
  const baseAttack=base(A,them).find(p=>A.attack(to,p.square));
  const support=A.of(us,'p').filter(p=>A.attack(to,p.square));
  add('13.1',newIso.length,{pawns:newIso});
  add('13.2',fixed&&A.isolated({...after.get(step(to,us)),square:step(to,us)}));
  add('13.3',isolated.length,{targets:isolated});
  add('13.6',A.doubled(us)>B.doubled(us));
  add('13.7',hits.some(p=>p.type==='p'&&A.of(them,'p').filter(q=>q.square[0]===p.square[0]).length>1),aim);
  add('13.9',newIso.some(s=>wing(s)&&after.get(s).color===them),{pawns:newIso});
  add('13.15',A.doubled(us)<B.doubled(us)&&!newIso.some(s=>after.get(s).color===us));
  add('13.17 25.2',!pawn&&support.some(A.isolated),{pawns:support.filter(A.isolated).map(p=>p.square)});
  add('13.18',pawn&&!captured&&B.isolated({type:'p',square:from,color:us}));
  add('13.19 26.8',fromMajority,passedSquares);
  add('13.20',created.some(p=>B.isolated(oldPawn(p))),passedSquares);
  add('13.21',created.length&&A.of(us,'p').filter(A.passed).length===2&&B.of(us,'p').filter(B.passed).length<2,passedSquares);
  add('13.22',support.some(p=>A.of(us,'p').some(q=>A.attack(p.square,q.square))));
  add('13.25',[-1,1].some(w=>majority(A,w)&&!majority(B,w)));
  add('13.29',baseAttack,{target:baseAttack?.square});
  add('5.9',baseAttack&&pawn,{target:baseAttack?.square});
  add('13.30',!pawn&&base(A,us).some(p=>A.attack(to,p.square)));
  add('13.37',fromMajority&&A.end&&pawn&&captured,passedSquares);
  add('19.3',created.length,passedSquares);
  add('19.4',promotion||pawn&&r>=6&&B.passed({type:'p',square:from,color:us})&&A.passed({type:'p',square:to,color:us}));
  add('8.9',created.length&&captured&&tempo,passedSquares);
  add('5.6',created.length&&pawn&&captured&&r>=6,passedSquares);
  add('5.7',pawn&&hits.some(p=>p.type==='p'&&A.of(them,'pnbrq').some(q=>A.attack(p.square,q.square))),aim);
  add('18.4',!captured&&weak.length,aim);
  add('25.11',support.some(p=>after.isAttacked(p.square,them)&&
    after.attackers(p.square,us).length>before.attackers(p.square,us).length));
  const lost=pawn?SQUARES.filter(s=>B.protectedByPawn(s,us)&&!A.protectedByPawn(s,us)&&
    after.isAttacked(s,them)&&!after.isAttacked(s,us)):[];
  add('13.10',lost.length,{squares:lost});
  add('28.4',lost.length&&error,{squares:lost});
  add('28.5',error&&lost.some(s=>pieceAt(after,s,'p',us)),{squares:lost});
  const outpost=type==='n'&&r>=4&&A.protectedByPawn(to,us)&&!A.of(them,'p').some(p=>
    Math.abs(file(p.square)-file(to))===1&&rank(p.square,us)>r);
  add('12.12',outpost&&center(to));
  add('14.3',outpost);
  add('14.4',type==='n'&&r===6);
  add('14.5',long);
  add('14.6',bishopKing);
  add('14.11 15.1',type==='r'&&A.open(to)&&from[0]!==to[0]);
  add('14.12 15.6',type==='r'&&r===7&&from[1]!==to[1]);
  const seventh=P=>P.of(us,'r').filter(p=>rank(p.square,us)===7).length;
  add('14.13 24.27',seventh(A)===2&&seventh(B)<2);
  const rookPawn=(P,c,sign)=>P.of(c,'r').flatMap(p=>P.pawns.filter(q=>P.passed(q)&&p.square[0]===q.square[0]&&
    P.attack(p.square,q.square)&&Math.sign(rank(q.square,q.color)-rank(p.square,q.color))===sign).map(q=>q.square));
  for(const sign of [1,-1]){
    const priorPawns=rookPawn(B,us,sign);
    const ps=rookPawn(A,us,sign).filter(s=>!priorPawns.includes(pawn&&s===to?from:s));
    if(sign===1){
      add('14.14',ps.length,{pawns:ps});
      add('19.12',ps.length&&A.end,{pawns:ps});
    } else add('14.15',ps.length,{pawns:ps});
  }
  add('14.17',type==='q'&&center(to)&&A.end);
  add('14.18',type==='k'&&center(to)&&A.end);
  add('14.20 26.9',type==='k'&&men.length,aim);
  add('14.21',A.connections(us,'q','r').length>B.connections(us,'q','r').length);
  add('14.22',A.connections(us,'b','q').length>B.connections(us,'b','q').length);
  add('14.25',hits.some(p=>after.attackers(p.square,us).length>=2&&
    after.attackers(p.square,us).length>before.attackers(p.square,us).length),aim);
  add('15.2',type==='r'&&!A.of(us,'p').some(p=>p.square[0]===to[0])&&hits.some(p=>p.type==='p'&&p.square[0]===to[0]),aim);
  const stacked=P=>P.connections(us,'r','r').filter(([x,y])=>x[0]===y[0]).length;
  add('15.3',stacked(A)>stacked(B));
  const files=[...'abcdefgh'].filter(f=>!B.open(f)&&A.open(f));
  const diagonal=discovered.find(d=>d.source[0]!==d.target[0]&&d.source[1]!==d.target[1]);
  const opened=files.length||diagonal;
  const lines={files,diagonal};
  add('15.4',files.length,lines);
  add('15.5',type==='r'&&to[0]!==from[0]);
  add('15.7',type==='r'&&r===8&&from[1]!==to[1]);
  add('15.8',type==='b'&&SQUARES.filter(s=>A.attack(to,s)).length>=7);
  add('15.9',diagonal,lines);
  add('15.14',type==='r'&&r===5&&men.length,aim);
  add('5.1',pawn&&opened&&(captured||sac),lines);
  add('5.8',pawn&&opened&&center(to)&&captured,lines);
  add('5.2',pawn&&sac&&files.includes(king[0]),offer);
  add('5.4',!pawn&&sac&&diagonal,offer);
  add('7.2 13.40',pawn&&sac&&opened,offer);
  add('7.4',quality&&files.includes(king[0]),offer);
  add('7.5',quality&&diagonal,offer);
  add('13.31',trade&&pawn&&diagonal,line);
  add('20.1',trade&&opened,{...line,...lines});
  add('20.7',rows.has('2.12')&&opened,offer);
  add('24.3',sac&&files.length&&ctx.castles?.w&&ctx.castles.w===ctx.castles.b,offer);
  add('24.8',files.includes('h'));
  add('24.9',files.includes('g'));
  add('24.10',type==='r'&&to[0]==='h'&&from[0]!=='h');
  const h5=us==='w'?'h5':'h4', g4=us==='w'?'g4':'g5';
  add('24.11',pieceAt(after,h5,'q',us)&&pieceAt(after,g4,'n',us)&&[h5,g4].includes(to));
  add('24.12',type==='n'&&to[0]==='f'&&r===5);
  add('24.13',type==='b'&&rank(to,us)===2+file(to));
  const f7=us==='w'?'f7':'f2';
  add('24.14',after.attackers(f7,us).length>before.attackers(f7,us).length&&after.isAttacked(f7,us),{target:f7});
  add('24.18',assault&&!ctx.castles?.[them]&&home(king,them)==='k'&&open);
  add('24.20',!wing(king)&&files.some(f=>'de'.includes(f)),lines);
  add('24.25',assault&&['q','n'].every(t=>attackers.some(s=>after.get(s).type===t)),{attackers});
  add('24.26',assault&&['q','b'].every(t=>attackers.some(s=>after.get(s).type===t)),{attackers});

  const air=P=>around(P.king(us)).filter(s=>rank(s,us)===2&&!P.c.get(s)&&!P.c.isAttacked(s,them));
  add('16.1 16.11',pawn&&wing(k)&&rank(k,us)===1&&!air(B).length&&air(A).includes(from),{square:from});
  add('16.2',castle&&A.shield(us).length>=2&&near(A,them,ownZone).length<=1);
  add('16.4',pawn&&A.shield(us).length>B.shield(us).length);
  add('16.5',pawn&&A.shield(us).length<B.shield(us).length&&near(A,them,ownZone).length>kingAttack.length);
  add('16.8',piece==='k'&&B.end&&kingAttack.length>=2&&!near(A,them,ownZone).length);
  add('16.9 19.1',type==='k'&&B.end&&(men.length||weak.length||center(to))&&!castle);
  add('25.12',type==='k'&&before.inCheck()&&center(to));
  add('25.13',type==='k'&&before.inCheck()&&wing(to)&&!wing(from));
  add('28.8',castle&&error&&near(A,them,ownZone).length>=3);
  const positionKeys=(P)=>{
    const w=P.of('w','b'), b=P.of('b','b'), ids=new Set();
    const count=(c,t)=>P.of(c,t).length;
    const only=types=>P.pieces.every(p=>types.includes(p.type));
    const both=t=>count('w',t)===1&&count('b',t)===1;
    const pure=only('kp');
    const bishop=w.length===1&&b.length===1;
    const same=bishop&&shade(w[0].square)===shade(b[0].square);
    const mark=(id,yes)=>{if(yes)ids.add(id);};
    const pass=P.pawns.filter(P.passed);
    mark('22.5',P.pieces.length>=8&&P.pieces.every(p=>p.type==='k'||P.c.isAttacked(p.square,p.color)));
    mark('22.9',P.locked.length>=3&&P.locked.filter(p=>'de'.includes(p.square[0])).length===2);
    mark('22.10',!P.end&&['d','e'].every(f=>P.open(f)));
    mark('22.11',bishop&&!same);
    mark('22.12',P.pawns.some(P.isolated));
    mark('22.13',!P.end&&P.pieces.every(p=>pieceAt(P.c,p.square[0]+(9-p.square[1]),p.type,opposite(p.color))));
    mark('22.15',['w','b'].every(c=>P.of(c,'nbrq').some(p=>!P.c.isAttacked(p.square,c)&&P.c.isAttacked(p.square,opposite(c)))));
    const exchange=['w','b'].find(c=>{
      const o=opposite(c);
      return count(c,'r')===count(o,'r')+1&&count(c,'bn')===count(o,'bn')-1&&count(c,'q')===count(o,'q');
    });
    mark('22.3',exchange&&count(exchange,'p')<count(opposite(exchange),'p'));
    if(!P.end) return ids;
    const rooks=only('krp')&&both('r');
    mark('23.2',rooks&&['w','b'].some(c=>rookPawn(P,c,1).some(s=>rookPawn(P,opposite(c),-1).includes(s))));
    mark('23.3',pass.some(p=>'ah'.includes(p.square[0])&&pass.some(q=>q.color!==p.color&&'de'.includes(q.square[0]))));
    mark('23.5',rooks&&pass.some(p=>P.of(opposite(p.color),'r').some(q=>rank(q.square,q.color)===7)));
    mark('23.10',P.pawns.some(p=>rank(p.square,p.color)===7&&dist(p.square,P.king(p.color))===1));
    mark('23.12',same);
    mark('23.13',bishop&&!same);
    mark('23.15',only('knp')&&pass.some(p=>count(opposite(p.color),'n')));
    mark('23.16',P.of('w','n').concat(P.of('b','n')).some(p=>around(p.square).length===3));
    mark('23.23',pass.some(p=>P.protectedByPawn(p.square,p.color)));
    mark('23.24',pass.some(p=>pass.some(q=>p!==q&&p.color===q.color&&p.square[0]===q.square[0])));
    mark('23.26',exchange);
    mark('23.27',!P.pawns.length);
    mark('23.28',only('knbp')&&[count('w','nb'),count('b','nb')].sort().join()==='1,2');
    mark('23.29',only('kqrp')&&['w','b'].some(c=>count(c,'q')===1&&!count(c,'r')&&
      count(opposite(c),'r')===1&&!count(opposite(c),'q')));
    mark('23.30',only('krp')&&P.pieces.length===4&&P.pawns.length===1&&count(opposite(P.pawns[0].color),'r')===1);
    mark('23.31',only('kbp')&&P.pieces.length===4&&P.pawns.some(p=>'ah'.includes(p.square[0])&&
      P.of(p.color,'b').some(q=>shade(q.square)!==shade(p.square[0]+(p.color==='w'?8:1)))));
    mark('26.18',only('kqp')&&both('q'));
    mark('19.21',only('kqp')&&pass.some(p=>rank(p.square,p.color)===7&&P.c.get(step(p.square,p.color))?.type==='q'));
    const a=P.king('w'),z=P.king('b');
    mark('23.17',pure&&dist(a,z)===2&&(a[0]===z[0]||a[1]===z[1])&&
      !P.pawns.some(p=>between(a,z,p.square)));
    return ids;
  };
  const old=positionKeys(B), current=positionKeys(A);
  for(const id of current) add(id,!old.has(id),{transition:true});
  add('19.10',piece==='k'&&rows.has('23.17'));

  if(A.pieces.length===3&&A.pawns.length===1){
    const p=A.pawns[0], goal=p.square[0]+(p.color==='w'?8:1), enemy=A.king(opposite(p.color));
    const steps=Math.min(5,8-rank(p.square,p.color));
    const blocked=A.pieces.some(q=>q.type==='k'&&(q.square===goal||between(p.square,goal,q.square)));
    if(!blocked) add('8.10 23.21',true,{pawn:p.square,goal,inside:dist(enemy,goal)<=steps-(them===p.color?1:0)});
  }
  add('27.10',ctx.flag===them,{flag:them});

  // Evaluate unique defensive choices only with exhaustive evidence.
  const alternatives=options.filter(x=>uci(x)!==u);
  const complete=alternatives.length&&sound&&options.every(x=>roots.has(uci(x)));
  add('10.1',complete&&sound[1]>=-50&&alternatives.every(x=>roots.get(uci(x))<=-200),
    {roots:complete?Object.fromEntries(roots):undefined});
  const losing=complete&&Math.max(...scores)<-90000;
  add('22.8',losing,{mateCp:Math.max(...scores)});
  add('25.23',losing&&before.inCheck(),{mateCp:Math.max(...scores)});
  add('22.7',B.end&&scores.filter(cp=>cp>90000).length>=2&&!before.inCheck(),{mates:scores.filter(cp=>cp>90000).length});
  add('22.6',sound&&scores.length>=3&&Math.max(...scores)>150&&Math.min(...scores)<-150&&
    options.filter(x=>x.captured).length>=3&&tempo,{scores});
  add('17.9',trade&&R.pawns.length&&R.pieces.length===R.pawns.length+2&&sound?.[1]>90000,line);
  add('17.2',trade&&future.isInsufficientMaterial(),line);
  add('19.16',trade&&R.pawns.some(R.passed)&&R.of(us,'q').length===1&&R.of(them,'q').length===1&&
    R.pieces.every(p=>'pqk'.includes(p.type))&&'rbn'.includes(piece),line);
  add('23.34',sac&&pawn&&B.of(us,'p').length===1&&future.isInsufficientMaterial(),offer);
  const onlyMate=B.end&&B.pieces.length<=4&&sound?.[1]>90000;
  add('23.33',onlyMate,{mateCp:sound?.[1]});
  if(recapture&&follow){
    const ambush=follow.san.endsWith('#')&&VAL[type]>(VAL[captured]||0);
    add('9.1',ambush&&legal.length>1&&ctx.nextClass==='blunder',line);
    add('2.3',reply.piece==='r'&&rays(R,us).some(x=>x.front===reply.to&&x.back===R.king(them)),line);
    add('2.11',reply.piece==='p'&&follow.piece==='p'&&follow.to===reply.from&&R.passed({type:'p',color:us,square:follow.from}),line);

    add('7.6',quality&&follow.to===to&&follow.captured&&
      (center(to)||dist(to,king)<=1)&&follow.san.includes('+'),offer);
    add('7.7',quality&&B.end&&follow.piece==='p'&&follow.captured&&
      position(new Chess(follow.after)).passed({type:'p',color:us,square:follow.to})&&
      !B.passed({type:'p',color:us,square:follow.from})&&!follow.promotion,offer);
    add('7.14',sac&&pawn&&follow.san.includes('+')&&!follow.captured&&dist(follow.to,king)<=2,offer);
    add('7.15',sac&&open&&home(follow.from,us)===follow.piece&&'bn'.includes(follow.piece)&&follow.san.includes('+'),offer);
    add('6.11',sac&&broke&&follow.san.endsWith('#'),offer);
  }
  if(reply&&follow){
    add('2.17',captured&&follow.piece==='p'&&follow.to===to&&!follow.captured&&
      B.passed({type:'p',color:us,square:follow.from})&&step(follow.from,us)===to,line);
    const continued=follow.san.includes('+')||follow.san.endsWith('#');
    const F=position(new Chess(follow.after));
    add('1.48',!tempo&&'rbq'.includes(type)&&between(to,king,follow.from)&&
      F.c.attackers(F.king(them),us).includes(to)&&!A.attack(to,king)&&reply.piece!=='k',line);
    add('1.26',rows.has('1.23')&&continued&&follow.captured&&follow.to===rows.get('1.23').facts.front,line);
    add('4.3',previousCapture&&tempo&&delayed&&follow.piece===follow.captured&&
      F.c._moves().some(x=>x.captured&&square(x.to)===follow.to),line);
    add('4.7',previousCapture&&!captured&&!tempo&&threat&&delayed,line);
    add('8.8',pawn&&B.passed({type:'p',color:us,square:from})&&check&&follow.from===to&&follow.promotion,line);
    add('11.20',type==='b'&&follow.san.endsWith('#')&&follow.from!==to&&
      (F.attack(to,follow.to)||F.c.attackers(F.king(them),us).includes(to)),line);
    add('11.18',!captured&&!tempo&&follow.from===to&&piece!=='k'&&piece!=='p'&&
      follow.to!==from&&!follow.captured&&continued,line);
    add('13.33',!pawn&&follow.piece==='p'&&follow.captured==='p'&&
      A.attack(to,follow.to)&&!B.attack(from,follow.to)&&center(follow.to),line);
    add('14.2',piece==='n'&&!captured&&follow.from===to&&rank(follow.to,us)>=5&&
      F.protectedByPawn(follow.to,us)&&!F.c.isAttacked(follow.to,them),line);
    add('15.13',piece==='r'&&A.open(to)&&follow.from===to&&follow.to[0]===to[0]&&rank(follow.to,us)>=7&&r<7,line);
    add('18.13 24.22',!captured&&!check&&piece!=='p'&&follow.from===to&&continued&&dist(follow.to,king)<=2,line);
    add('18.2',check&&continued&&ctx.twoBack?.san.includes('+'),line);
    add('18.16',wing(to)*wing(follow.to)===-1&&danger&&continued,line);
  }
  const defendedZone=zone.filter(s=>!before.get(s)&&!before.isAttacked(s,us)&&after.get(s)?.color===us&&
    after.isAttacked(s,us));
  add('3.5',defendedZone.length&&!mate,{squares:defendedZone});
  const cutOff=zone.filter(s=>!before.get(s)&&!after.get(s)&&!before.isAttacked(s,us)&&after.isAttacked(s,us));
  add('6.13 24.16',cutOff.length>=2&&!check&&!zone.some(s=>!after.get(s)&&!after.isAttacked(s,us))&&!stale,{squares:cutOff});
  add('6.12',rows.has('24.17'),{threat});
  add('24.4',assault&&!opened&&threat,{threat});
  add('24.19',!wing(king)&&assault&&A.shield(them).length<2,{attackers});
  add('11.23',assault&&after.isAttacked(to,us)&&threat,{attackers,threat});
  add('14.23',type==='q'&&threat&&after.attackers(threat.slice(2,4),us).some(s=>after.get(s).type==='n')&&threat.slice(0,2)===to,{threat});
  add('14.24',r===7&&piece==='r'&&after.attackers(to,us).some(s=>after.get(s).type==='b')&&tempo);
  add('14.16',piece==='q'&&safe&&danger&&assault,aim);
  add('18.1',!before.inCheck()&&threat&&checkers.length===0&&legal.length>0&&legal.length<=6&&rows.has('24.17'),{threat});
  add('18.11',before.inCheck()&&check&&ctx.twoBack?.san.includes('+'));
  add('18.9',potential&&!against&&!check&&!captured&&!before.inCheck(),{threat:potential});
  add('20.4',rows.has('18.9')&&(dev||outpost||rows.has('14.11')),{threat:potential});
  const enemyMoves=asTurn(before,them);
  if(enemyMoves&&!check&&!stale&&!before.inCheck()){
    const moves=enemyMoves._moves();
    for(const p of A.of(them,'nbr')){
      const s=p.square;
      const lostMoves=moves.filter(x=>square(x.from)===s&&!before.isAttacked(square(x.to),us));
      const remaining=legal.filter(x=>square(x.from)===s);
      if(lostMoves.length<2||remaining.some(x=>!after.isAttacked(square(x.to),us)))continue;
      if(!lostMoves.some(x=>after.isAttacked(square(x.to),us))) continue;
      const facts={target:s,previous:lostMoves.map(uci),remaining:remaining.map(uci)};
      add('14.26',p.type==='n',facts);
      add('14.27',p.type==='b',facts);
      add('14.28',p.type==='r'&&!remaining.length,facts);
      add('14.37',hits.some(q=>q.square===s)&&follow?.to===s&&follow.captured&&see(reply.after,follow.lan)>0,{...facts,...line});
    }
  }

  // Structural weaknesses require a change: a static isolated pawn on the
  // opposite wing cannot trigger a new weakness on every move.
  const backward=(P,p)=>{
    const s=p.square, c=p.color, stop=step(s,c);
    const adjacent=P.of(c,'p').filter(q=>Math.abs(file(q.square)-file(s))===1);
    return adjacent.length&&adjacent.every(q=>rank(q.square,c)>rank(s,c))&&
      P.protectedByPawn(stop,opposite(c))&&!P.protectedByPawn(stop,c);
  };
  const newBack=A.pawns.filter(p=>backward(A,p)&&!backward(B,oldPawn(p))).map(p=>p.square);
  add('13.4',newBack.length,{pawns:newBack});
  add('13.5',fixed&&B.of(them,'p').some(p=>p.square===step(to,us)&&backward(B,p)));
  const islands=(P,c)=>{
    const files=new Set(P.of(c,'p').map(p=>file(p.square)));
    return [...files].filter(x=>!files.has(x-1)).length;
  };
  add('13.24',islands(A,us)===1&&islands(A,them)===2&&(islands(B,us)>1||islands(B,them)===1));
  const weakWings=(P,c)=>new Set(P.of(c,'p').filter(p=>P.isolated(p)||backward(P,p)).map(p=>wing(p.square)).filter(Boolean));
  const two=weakWings(A,them).size===2&&weakWings(B,them).size<2;
  add('13.13',two,{pawns:[...newBack,...newIso]});
  add('26.3',two&&ahead>0);
  add('25.10',two&&weakWings(B,us).size&&kingAttack.length>=2);
  const twoAttacked=weakWings(A,them).size===2&&[-1,1].every(w=>A.of(them,'p').some(p=>
    wing(p.square)===w&&(A.isolated(p)||backward(A,p))&&after.isAttacked(p.square,us)));
  add('13.14',twoAttacked&&weak.length,aim);
  add('19.8',A.end&&twoAttacked&&weak.length,aim);
  add('13.16',trade&&pawn&&B.isolated({type:'p',color:us,square:from})&&follow?.san.includes('+'),line);
  add('20.5',trade&&newIso.some(s=>pieceAt(future,s,'p',them)&&
    pieceAt(future,step(s,them),'p',us)),line);
  add('13.32',pawn&&pieceAt(after,step(to,them),'r',us)&&from[0]!==to[0]);
  const hole=(P,s,c)=>!P.of(c,'p').some(p=>Math.abs(file(p.square)-file(s))===1&&rank(p.square,c)<rank(s,c));
  const holes=lost.filter(s=>rank(s,us)>=3&&rank(s,us)<=5&&hole(A,s,us)&&!hole(B,s,us));
  add('13.11',holes.length,{squares:holes});
  add('13.12',type!=='k'&&!pawn&&r>=5&&safe&&A.protectedByPawn(to,us)&&hole(A,to,them));
  add('24.24',assault&&zone.some(s=>hole(A,s,them)&&A.attack(to,s)&&after.attackers(s,us).length>=2));
  add('13.26',pawn&&baseAttack&&wing(to)&&majority(B,wing(to))===false&&
    B.of(us,'p').filter(p=>wing(p.square)===wing(to)).length<B.of(them,'p').filter(p=>wing(p.square)===wing(to)).length);
  add('14.19',type==='k'&&A.end&&A.of(them,'p').some(p=>A.isolated(p)&&dist(to,p.square)===1&&dist(from,p.square)>1));
  add('14.7',files.length&&B.of(us,'b').length&&!B.of(us,'n').length&&B.of(them,'n').length&&!B.of(them,'b').length,lines);
  add('14.8',fixed&&closed&&B.of(us,'n').length&&!B.of(us,'b').length&&B.of(them,'b').length&&!B.of(them,'n').length);
  const badBishop=(P,c)=>P.of(c,'b').filter(b=>P.locked.filter(p=>shade(c==='w'?p.square:step(p.square,'w'))===shade(b.square)).length>=3);
  add('14.9',fixed&&badBishop(A,them).length>badBishop(B,them).length);
  add('14.36',trade&&captured==='b'&&badBishop(B,them).some(p=>p.square===to),line);
  add('17.5',trade&&piece==='b'&&badBishop(B,us).some(p=>p.square===from),line);
  add('14.35',avoids&&piece==='b'&&badBishop(B,them).some(p=>B.attack(from,p.square)));
  const invasion=type==='r'&&r>=7&&rank(from,us)<7&&safe;
  add('15.11',invasion&&to[0]===from[0]&&A.open(to));
  add('15.12',invasion&&after.isAttacked(to,us)&&tempo);
  add('12.13',r===2&&type!=='p'&&after.isAttacked(to,us)&&after.attackers(to,them).some(s=>after.get(s).type==='r')&&A.open(to));
  add('1.20',!check&&men.length&&type==='q'&&zone.some(s=>!after.get(s)&&rank(s,us)>=7&&
    A.attack(to,s)&&!after.isAttacked(s,them)&&after.attackers(s,us).some(x=>after.get(x).type==='r')),aim);
  add('1.25',rows.has('1.23')&&A.open(king)&&rows.get('1.23').facts.front[0]===king[0]&&
    after.get(rows.get('1.23').facts.source).type==='r',rows.get('1.23')?.facts);
  add('1.33',rows.has('1.24')&&reply?.from===rows.get('1.24').facts.front&&
    follow?.captured==='q'&&follow.from===rows.get('1.24').facts.source&&follow.to===rows.get('1.24').facts.back,line);
  add('1.16',double&&check&&legal.length>0&&legal.length<=4&&legal.every(x=>{
    const c=new Chess(m.after);play(c,uci(x));return mateInOne(c);
  }),aim);
  const interceptors=after.attackers(to,them);
  add('3.3',threat&&!captured&&interceptors.some(s=>after.get(s).type==='b')&&
    interceptors.some(s=>after.get(s).type==='r')&&legal.filter(x=>square(x.to)===to).length>=2&&
    legal.filter(x=>square(x.to)===to).every(x=>{const c=new Chess(m.after);play(c,uci(x));return mateInOne(c);}),
    {interceptors,threat});
  add('7.13',sac&&!pawn&&opened&&follow?.san.includes('+'),offer);
  add('9.5',prior?.piece==='p'&&mate&&before.get(prior.to)&&
    new Chess(prior.before).isAttacked(to,them)&&!before.isAttacked(to,them));
  add('9.6',open&&mate&&minor(B,them)>=3&&minor(B,us)<=1);
  add('11.24',dev&&discovered.length,discovered[0]);
  add('16.13',hits.some(p=>p.type==='b'&&rank(p.square,them)===2&&'bg'.includes(p.square[0])&&dist(p.square,king)===1),aim);
  add('16.3',!castle&&piece==='k'&&options.some(x=>x.piece==='k'&&dist(square(x.from),square(x.to))===2));
  add('17.4',trade&&ahead>0&&sound?.[1]>=150&&legal.length===1,line);
  add('17.15',trade&&ahead>0&&type!=='p'&&R.end&&sound?.[1]>=200,line);
  add('21.13',open&&piece==='n'&&!captured&&ctx.twoBack?.piece==='n'&&ctx.twoBack.to===from&&
    !attacked&&minor(B,us)>=3&&!tempo);
  add('21.11',open&&pawn&&to===d5&&pieceAt(after,step(to,us),'p',them)&&
    pieceAt(after,us==='w'?'c7':'c2','p',them));
  const extraQueen=B.of(us,'q').length>B.of(them,'q').length&&ahead>=8;
  add('22.14',extraQueen&&kingAttack.length>=3&&potential,{threat:potential});
  add('23.18',A.end&&created.some(p=>wing(p.square)&&A.of(them,'p').length&&
    A.of(them,'p').every(q=>Math.abs(file(q.square)-file(p.square))>=3)),passedSquares);
  add('23.20',A.end&&created.some(p=>dist(p.square,king)>=5)&&captured&&pawn,passedSquares);
  add('23.14',current.has('23.31')&&!old.has('23.31'));
  add('23.4',A.pieces.every(p=>'krp'.includes(p.type))&&['w','b'].every(c=>A.of(c,'r').length===2&&
    new Set(A.of(c,'r').map(p=>wing(p.square)).filter(Boolean)).size===2)&&piece==='r'&&wing(to)!==wing(from));
  add('19.6',type==='r'&&A.end&&A.of(us,'p').some(p=>A.passed(p)&&
    (file(king)-file(to))*(file(p.square)-file(to))<0&&file(from)!==file(to)&&
    [king,p.square].every(s=>to[1]===s[1]||A.attack(to,to[0]+s[1]))));
  add('19.9',rows.has('19.6')&&A.pawns.length===1);
  const giveBack=sac&&ahead>0&&material(R.of(us))===material(R.of(them))&&sound?.[1]>=-50;
  add('25.15',giveBack,offer);
  add('10.3 25.5',giveBack&&potential&&!against,offer);
  add('25.6',potential&&!against&&!tempo&&!captured&&r<rank(from,us),{threat:potential});
  add('26.16',old.has('22.3')&&trade&&sound?.[1]>90000&&ahead>0,line);
  add('26.17',ahead===2&&B.pieces.length===B.pawns.length+2&&created.length&&sound?.[1]>90000,passedSquares);
  add('28.9',error&&captured&&net()>0&&reply?.san.endsWith('#'),line);


  // Choices involving a declined move require a legal scored alternative.
  const comparable=alternatives.filter(x=>sound&&roots.has(uci(x))&&
    Math.abs(sound[1]-roots.get(uci(x)))<=50&&Math.abs(sound[1])<90000);
  const queenExit=dev&&minor(B,us)>=3&&comparable.find(x=>x.piece==='q'&&!x.captured);
  add('11.13',queenExit,{alternative:queenExit&&uci(queenExit)});
  const chain=base(B,us).find(p=>pieceAt(after,p.square,'p',us)&&B.of(us,'p').some(q=>
    B.attack(p.square,q.square)&&pieceAt(after,q.square,'p',us)&&
    comparable.some(x=>x.captured&&[p.square,q.square].includes(square(x.from)))));
  add('13.23',chain,{base:chain?.square});
  const pawnTrade=comparable.find(x=>x.piece==='p'&&x.captured==='p'&&see(fen,uci(x))===0);
  add('26.2',ahead>=3&&material(B.of(us,'nbrq'))-material(B.of(them,'nbrq'))>=3&&
    pawnTrade&&!captured&&piece!=='p'&&!reply?.captured,{alternative:pawnTrade&&uci(pawnTrade)});
  const cover=comparable.find(x=>x.piece==='p'&&B.shield(us).some(p=>p.square===square(x.from))&&
    dist(square(x.to),k)>1);
  add('26.14',ahead>0&&cover&&piece!=='k'&&piece!=='p'&&A.shield(us).length===B.shield(us).length,
    {alternative:cover&&uci(cover)});
  add('19.19',old.has('23.26')&&B.of(us,'r').length>B.of(them,'r').length&&avoids&&
    comparable.some(x=>x.captured===piece&&square(x.from)===from)&&piece!=='p');
  const profitable=comparable.find(x=>x.captured&&see(fen,uci(x))>0);
  add('26.12',profitable&&!captured&&ahead>0&&(outpost||rows.has('14.11')||rows.has('19.3')),
    {alternative:profitable&&uci(profitable)});
  const otherTrade=trade&&error&&sound&&alternatives.find(x=>x.captured===x.piece&&x.captured!==piece&&
    roots.get(uci(x))>=sound[1]+150&&see(fen,uci(x))===0);
  add('28.11',otherTrade,{alternative:otherTrade&&uci(otherTrade),...line});
  const e5=us==='w'?'e5':'e4',c6=us==='w'?'c6':'c3';
  const captureC6=open&&pieceAt(before,e5,'p',us)&&options.find(x=>x.captured&&square(x.to)===c6);
  add('21.10',captureC6&&(to===c6||pieceAt(after,e5,'p',us)),{capture:captureC6&&uci(captureC6),taken:to===c6});
  const flank=wing(to);
  if(pawn&&flank&&follow?.piece==='p'&&follow.from===to&&majority(B,flank)===false){
    const F=position(new Chess(follow.after));
    add('13.27',F.of(us,'p').filter(p=>wing(p.square)===flank).length<F.of(them,'p').filter(p=>wing(p.square)===flank).length&&
      base(F,them).some(p=>F.attack(follow.to,p.square)),line);
  }
  add('13.38',created.length&&rows.get('23.21')?.facts.inside===false,passedSquares);
  add('19.11',piece==='k'&&B.pawns.length&&alternatives.some(x=>{
    if(x.piece!=='k'||x.captured||!B.end||B.pieces.length!==B.pawns.length+2)return false;
    const dest=square(x.to);
    return dist(dest,king)===2&&(dest[0]===king[0]||dest[1]===king[1])&&!B.pawns.some(p=>between(king,dest,p.square));
  })&&!current.has('23.17')&&error&&reply?.piece==='k'&&positionKeys(R).has('23.17'),line);
  const oneRookEach=A.of(us,'r').length===1&&A.of(them,'r').length===1&&A.pieces.every(p=>'krp'.includes(p.type));
  if(oneRookEach&&piece==='r'){
    const enemyRook=A.of(them,'r')[0].square;
    add('23.1',r>=6&&rank(enemyRook,them)===1&&hits.some(p=>p.type==='p')&&
      A.of(them,'p').some(p=>A.attack(enemyRook,p.square))&&!after.isAttacked(to,them),aim);
    if(A.pawns.length===1&&A.pawns[0].color===them&&r===3&&rank(from,us)!==3){
      const p=A.pawns[0].square, goal=p[0]+(us==='w'?1:8);
      const barrier=rank(p,us)>=4&&rank(king,us)>=4&&rank(king,us)<=5&&
        dist(k,goal)<=1&&rank(k,us)<=2&&A.attack(to,p[0]+to[1])&&A.attack(to,king[0]+to[1]);
      add('23.6',barrier,{pawn:p,goal});
      add('19.13 23.8',barrier&&rank(p,us)===4&&file(k)===file(p)&&!check&&
        dist(king,p)<=1&&!after.isAttacked(to,them),{pawn:p,goal});
    }
    const p=A.pawns[0]?.square;
    if(A.pawns.length===1&&A.pawns[0].color===us&&rank(p,us)===7&&r===4&&rank(from,us)!==4){
      add('19.14 23.7',k===step(p,us)&&!['a','h'].includes(p[0])&&Math.abs(file(king)-file(p))>=2&&
        Math.abs(file(to)-file(p))===1&&after.isAttacked(to,them)===false&&
        A.attack(to,p[0]+to[1]),{pawn:p,king:k});
    }
  }
  if(ctx.repetition){
    add('23.9',check&&current.has('26.18')&&ctx.repetition.checks,ctx.repetition);
    add('24.28',check&&ctx.repetition.checks&&missed,ctx.repetition);
  }
  add('4.8',before.inCheck()&&prior?.san.includes('+')&&ctx.twoBack?.captured&&check&&!captured&&
    delayed&&follow.to===prior.to,line);
  add('14.10',pawn&&B.of(us,'b').length===1&&A.of(us,'p').length>=4&&
    B.of(us,'p').some(p=>shade(p.square)===shade(B.of(us,'b')[0].square))&&
    A.of(us,'p').every(p=>shade(p.square)!==shade(A.of(us,'b')[0].square))&&diagonal&&
    diagonal.source===A.of(us,'b')[0].square,lines);
  add('14.30',attackerTrade&&kingAttack.length===1&&B.of(them,'nbrq').filter(p=>
    B.of(us,'pnbrq').some(q=>B.attack(p.square,q.square))).every(p=>p.square===to),line);
  add('17.6',attackerTrade&&before.attackers(B.king(us),them).includes(to)&&
    B.of(us,'nbrq').some(p=>B.attack(to,p.square)),line);
  add('18.8',captured&&before.attackers(to,us).length>=3&&net()>0&&prior&&ctx.twoBack&&
    new Chess(ctx.twoBack.before).attackers(to,us).length<before.attackers(to,us).length,{target:to});
  add('28.10',error&&!tempo&&!captured&&r<rank(from,us)&&!attacked&&
    reply?.san.includes('+')&&near(R,them,ownZone).length>kingAttack.length,line);

  return [...rows.values()];
}

// A review owns its own memo. No new fields on g, no engine jobs, no
// dependence on the order in which the user navigates the replay.
export function neutralReview(g,a,inBook,catalog) {
  const openings=openingLine(g,catalog,a.fens);
  const cache=new Map(), moves=g.moves;
  function previous(i) {
    if(i<0) return null;
    return play(new Chess(a.fens[i]),moves[i]);
  }
  const at=i=>{
    if(!Number.isInteger(i)||i<0||i>=moves.length) return [];
    if(cache.has(i)) return cache.get(i);
    const history=moves.slice(0,i), castles={};
    for(let j=0;j<i;j++){
      if(!['e1c1','e1g1','e8c8','e8g8'].includes(history[j])) continue;
      const m=previous(j);
      if(m?.piece==='k') castles[m.color]=m.to[0];
    }
    const last=i===moves.length-1, me=g.color==='white'?'w':'b';
    const flag=last&&moves[i].length&&['white','black'].includes(g.color)&&a.fens[i+1].split(' ')[1]===opposite(me)&&g.result==='w'&&g.text==='У соперника кончилось время. Ты выиграл.'?opposite(me):null;
    let repetition;
    if(last&&g.result==='d'){
      const key=fen=>fen.split(' ').slice(0,4).join(' ');
      const final=key(a.fens[i+1]);
      const repeats=a.fens.map((fen,j)=>key(fen)===final?j:-1).filter(j=>j>=0);
      if(repeats.length>=3){
        const start=repeats.at(-3);
        let checks=true;
        for(let j=i;j>=start;j-=2)if(!new Chess(a.fens[j+1]).inCheck()) checks=false;
        repetition={repeats,checks};
      }
    }
    const events=detectNeutral(a.fens[i],moves[i],{
      ply:i,history,castles,flag,repetition,previous:previous(i-1),twoBack:previous(i-2),
      next:moves[i+1],follow:moves[i+2],lines:a.mpv?.[i],cls:a.cls?.[i],
      prevClass:a.cls?.[i-1],nextClass:a.cls?.[i+1],inBook:inBook?.(a.fens[i+1])
    });
    cache.set(i,events);
    return events;
  };
  // Keep named positions separate from the ranked list of tactical motifs.
  at.openingAt=i=>openings[i] ?? null;
  return at;
}
