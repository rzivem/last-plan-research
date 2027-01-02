// STYLE_V6 — deterministic, engine-free analysis of *observed choices*.
// The app's vendored chess.js supplies legality. Raw moves avoid constructing SAN/FEN
// for every node of the bounded exchange trees. This adapter is tested against the public API.
import { preference } from './style-choice.js?v=6';
import { Chess } from './vendor/chess.js';
export const STYLE_V = 6;
export const AXES = ['aggr', 'risk', 'press', 'simpl', 'greed', 'stub'];
export const VAL = { p:1, n:3, b:3, r:5, q:9, k:0 };
const other = c => c === 'w' ? 'b' : 'w';
const point = s => [s.charCodeAt(0)-97, +s[1]-1];
const dist = (a,b) => Math.max(Math.abs(point(a)[0]-point(b)[0]),Math.abs(point(a)[1]-point(b)[1]));
const algebraic = n => 'abcdefgh'[n&7]+(8-(n>>4));

const raw = c => c._moves();
const uci = m => algebraic(m.from)+algebraic(m.to)+(m.promotion||'');
const gain = m => (VAL[m.captured]||0)+(m.promotion ? VAL[m.promotion]-1 : 0);

const wpc = cp => 100/(1+Math.exp(-.00368208*Math.max(-1000,Math.min(1000,cp))));
const capSquare = m => m.captured === 'p' && (m.flags & 8) ? m.to+(m.color==='w'?16:-16) : m.to;
function withMove(c,m,f) { c._makeMove(m); try { return f(); } finally { c._undoMove(); } }
export function legalUcis(fen) { return raw(new Chess(fen)).map(uci).sort(); }

// Minimax on one exchange square, with optional refusal to recapture. A side in
// check may stop only if a legal non-recapture evasion exists. Budget exhaustion
// returns unknown, never a false zero. Special moves are handled by chess.js.
function exchange(c, target, budget, depth=0, legal=null) {
  if (--budget.left < 0) return null;
  if (!legal) legal=raw(c);
  const hits=legal.filter(m=>m.captured && capSquare(m)===target);
  if (!hits.length) return 0;
  if (depth>=7) return null;
  let best=(!c.inCheck() || legal.some(m=>!hits.includes(m))) ? 0 : -Infinity;
  for (const m of hits) {
    const next=withMove(c,m,()=>exchange(c,m.to,budget,depth+1));
    if (next===null) return null;
    best=Math.max(best,gain(m)-next);
  }
  return best;
}
export function exchangeAfter(c,m,legal=null) {
  const reply=exchange(c,m.to,{left:96},0,legal);
  return reply===null ? null : gain(m)-reply;
}
export function see(fen,u) {
  const c=new Chess(fen), m=raw(c).find(x=>uci(x)===u);
  return m ? withMove(c,m,()=>exchangeAfter(c,m)) : null;
}
// Number of legal replies that do not immediately lose material on their arrival
// square. Re-evaluate the *resulting board*, including discovered attacks/EP.
export function safeMoves(c) {
  let n=0;
  for (const m of raw(c)) {
    const v=withMove(c,m,()=>{
      // King destinations are already legal. Pawn doubles can be captured EP,
      // even though the destination is not geometrically attacked.
      if(m.piece==='k') return gain(m);
      if(!(m.flags&4) && !c.isAttacked(algebraic(m.to),c.turn())) return gain(m);
      return exchangeAfter(c,m);
    });
    if(v===null) return null;
    if(v>=0) n++;
  }
  return n;
}
const board = c => c.board().flat().filter(Boolean);
const own = (b,side) => b.filter(p=>p.color===side);
const mat = a => a.reduce((n,p)=>n+VAL[p.type],0);
const nonPawn = a => a.reduce((n,p)=>n+('nbrq'.includes(p.type)?VAL[p.type]:0),0);
const coord = (file,rank) => 'abcdefgh'[file]+(rank+1);
// A narrow backward-pawn proxy: adjacent pawns have advanced beyond
// support, the free advance square is controlled by a hostile pawn.
function backward(c,b,side){
  const enemy=other(side), pawns=own(b,enemy).filter(p=>p.type==='p'),dir=enemy==='w'?1:-1;
  return pawns.filter(p=>{
    const [x,y]=point(p.square),ahead=coord(x,y+dir);
    const adjacent=pawns.filter(q=>Math.abs(point(q.square)[0]-x)===1);
    return adjacent.length&&adjacent.every(q=>(point(q.square)[1]-y)*dir>0)&&!c.get(ahead)&&
      c.attackers(ahead,side).some(s=>c.get(s).type==='p');
  }).map(p=>p.square);
}
const homeRank = side => side==='w'?0:7;
function zone(k) {
  const [f,r]=point(k), z=[];
  for(let x=Math.max(0,f-1);x<=Math.min(7,f+1);x++)
    for(let y=Math.max(0,r-1);y<=Math.min(7,r+1);y++) z.push(coord(x,y));
  return z;
}
function kingAttack(c,side,king) {
  const z=zone(king), attackers=new Set(), lines=new Set(); let count=0;
  for(const s of z) for(const a of c.attackers(s,side)) {
    const p=c.get(a);
    if(p.type==='k') continue;
    attackers.add(a); count++;
    if('brq'.includes(p.type)) lines.add(a+':'+s);
  }
  return {count, attackers:[...attackers], lines:[...lines]};
}
function pawnWeaknesses(c,b,side) {
  const pawns=own(b,other(side)).filter(p=>p.type==='p');
  const files=new Set(pawns.map(p=>point(p.square)[0]));
  const targets={};
  for(const p of pawns) {
    const f=point(p.square)[0];
    if(files.has(f-1)||files.has(f+1)) continue;
    const att=c.attackers(p.square,side).filter(s=>c.get(s).type!=='k');
    if(att.length) targets[p.square]=att.length;
  }
  return targets;
}
// Position memory is independent of engine coverage. Track the same enemy
// unit only while it stays on its square. Never infer a decision from a gap.
function positionMemory(c,post,side,to) {
  const targets={},pieces={},newTargets=[],counts={},defense={};
  for(const p of post.enemy){
    if(p.type==='k')continue;
    pieces[p.square]=p.type;
    const attackers=c.attackers(p.square,side).filter(s=>c.get(s).type!=='k');
    counts[p.square]=attackers.length;
    defense[p.square]=c.attackers(p.square,p.color).length;
    if(attackers.length){
      targets[p.square]=p.type;
      if(attackers.includes(to))newTargets.push(p.square);
    }
  }
  return {targets,pieces,newTargets,counts,defense,passed:post.passed.some(p=>p.square===to)?to:null};
}
// A counterfactual exchange branch, never the realised opponent response.
function complexity(b){
  return b.nonPawn + .5*(b.attack.count+b.danger.count) +
    b.attack.attackers.length+b.danger.attackers.length + b.structure+b.enemyStructure;
}
function readiness(b){
  return b.attack.count + 2*b.attack.attackers.length + b.attack.lines.length
    - b.defenders - b.enemyShield;
}
function snapshot(c,side) {
  const b=board(c), us=own(b,side), them=own(b,other(side));
  const k=us.find(p=>p.type==='k').square, ek=them.find(p=>p.type==='k').square;
  const home=homeRank(side), ehome=homeRank(other(side));
  const attack=kingAttack(c,side,ek), danger=kingAttack(c,other(side),k);
  // Actual geometry, not an assertion that the player never moved these pieces.
  const unDev=(ps,r)=>ps.filter(p=>('nb'.includes(p.type))&&point(p.square)[1]===r&&[1,2,5,6].includes(point(p.square)[0])).length;
  const centered=(s,r)=>point(s)[1]===r && [3,4].includes(point(s)[0]);
  const centerOpen=[3,4].some(f=>!b.some(p=>p.type==='p'&&point(p.square)[0]===f));
  const locked=b.filter(p=>p.color===side&&p.type==='p').some(p=>{
    const [f,r]=point(p.square); return [2,3,4,5].includes(f)&&c.get(coord(f,r+(side==='w'?1:-1)))?.type==='p'
      && c.get(coord(f,r+(side==='w'?1:-1)))?.color!==side;
  });
  const structure=ps=>{
    const files=ps.filter(p=>p.type==='p').map(p=>point(p.square)[0]);
    return files.length-new Set(files).size+files.filter(f=>!files.includes(f-1)&&!files.includes(f+1)).length;
  };
  const shield=us.filter(p=>p.type==='p'&&Math.abs(point(p.square)[0]-point(k)[0])<=1
    && point(p.square)[1]-point(k)[1]===(side==='w'?1:-1)).length;
  const rooks=us.filter(p=>p.type==='r');
  const doubled=rooks.some((p,i)=>rooks.slice(i+1).some(q=>p.square[0]===q.square[0]&&c.attackers(p.square,side).includes(q.square)));
  const passed=us.filter(p=>p.type==='p'&&!them.some(q=>q.type==='p'&&Math.abs(point(q.square)[0]-point(p.square)[0])<=1&&
    (side==='w'?point(q.square)[1]>point(p.square)[1]:point(q.square)[1]<point(p.square)[1])));
  const defenders=new Set(zone(ek).flatMap(s=>c.attackers(s,other(side))).filter(s=>s!==ek));
  const space=color=>{
    let n=0;
    for(let x=0;x<8;x++)for(let r=4;r<8;r++)
      if(c.isAttacked(coord(x,color==='w'?r:7-r),color))n++;
    return n;
  };
  return { k,ek,attack,danger,enemyShield:them.filter(p=>p.type==='p'&&dist(p.square,ek)===1).length,defenders:defenders.size,structure:structure(us),enemyStructure:structure(them),
    space:space(side)-space(other(side)),unDev:unDev(us,home),enemyUnDev:unDev(them,ehome),centerOpen,locked,shield,doubled,passed,
    centered:centered(k,home),enemyCentered:centered(ek,ehome),material:mat(us)-mat(them),
    nonPawn:nonPawn(us)+nonPawn(them), queen:us.some(p=>p.type==='q'), enemyQueen:them.some(p=>p.type==='q'),
    targets:pawnWeaknesses(c,b,side), pieces:us, enemy:them };
}
const endgame = s => s.nonPawn<=26||(!s.queen&&!s.enemyQueen&&s.nonPawn<=32);
function threatened(c,legal) {
  // Captures of currently en-prise pieces; only positive local net exchanges.
  const out={};
  for(const m of legal) {
    if(!m.captured || VAL[m.captured]<3) continue;
    const v=withMove(c,m,()=>exchangeAfter(c,m));
    if(v!==null && v>=2) {
      const s=algebraic(capSquare(m)); out[s]=Math.max(out[s]||0,v);
    }
  }
  return out;
}
function nullTurnThreats(c) {
  // For a counterfactual "if the opponent moved now", do not fabricate an
  // en-passant right or evaluate illegal null turns from check.
  if(c.inCheck()) return null;
  const f=c.fen().split(' ');f[1]=other(c.turn());f[3]='-';
  try {const x=new Chess(f.join(' '));return threatened(x,raw(x));}catch{return null;}
}
function candidate(c,m,before,previous,ctx) {
  const from=algebraic(m.from), to=algebraic(m.to), ownColor=m.color;
  return withMove(c,m,()=>{
    const post=snapshot(c,ownColor), replies=raw(c), check=c.inCheck();
    const net=exchangeAfter(c,m,replies);
    const diagonal=post.attack.lines.some(line=>!before.attack.lines.includes(line)&&line[0]!==line[3]&&line[1]!==line[4]);
    const passedLost=before.passed.some(p=>ctx.protected.includes(p.square)&&post.passed.some(q=>q.square===p.square)&&!c.isAttacked(p.square,ownColor));
    const hold=ctx.prev&&ctx.attacked&&c.get(ctx.prev.to)?.color===ownColor&&c.isAttacked(ctx.prev.to,other(ownColor));
    const newAttack=post.attack.count-before.attack.count;
    const newDanger=post.danger.count-before.danger.count;
    const prepared=readiness(post)-readiness(before)>=3&&post.attack.attackers.length>=2;
    const attack=(prepared&&newAttack>=1)||(check&&newAttack>=1);
    const storm=![3,4].includes(point(post.ek)[0])&&m.piece==='p'&&!m.captured&&!m.promotion&&dist(to,post.ek)<dist(from,before.ek)
      &&Math.abs(point(to)[0]-point(post.ek)[0])<=1&&dist(to,post.ek)<=4;
    const openLines=post.attack.lines.length>before.attack.lines.length;
    const repliesTo=replies.filter(r=>r.captured&&capSquare(r)===m.to);
    const forcing=check&&replies.length===1;
    // Match the material evaluation to the actual legal reply used for phase evidence.
    const takeback=net!==null&&m.captured&&repliesTo.find(r=>withMove(c,r,()=>exchangeAfter(c,r)===gain(m)-net));
    const pair=(reply,retake)=>{
      const state=snapshot(c,ownColor);
      return {end:endgame(state),draw:c.isInsufficientMaterial(),last:!state.nonPawn,
        reply:uci(reply),retake:retake&&uci(retake),danger:state.danger.count,
        reduction:complexity(before)-complexity(state)};
    };
    let afterPair=takeback?withMove(c,takeback,()=>pair(takeback)):null;
    const recapture=!!(m.captured&&previous?.captured&&capSquare(m)===previous.to);
    const direct=!!m.captured&&'nbrq'.includes(m.piece)&&'nbrq'.includes(m.captured)
      &&Math.abs(VAL[m.piece]-VAL[m.captured])<=1&&!!takeback
      &&net!==null&&Math.abs(net)<=1;
    // A quiet offer requires a new, mutual legal exchange with a safe retake.
    const offer=!m.captured && 'nbrq'.includes(m.piece) && net===0 &&
      repliesTo.some(r=>r.piece===m.piece && !ctx.oldAttackers.includes(algebraic(r.from)) &&
        c.attackers(algebraic(r.from),ownColor).includes(to) &&
        withMove(c,r,()=>raw(c).some(t=>t.captured&&t.to===r.to&&
          withMove(c,t,()=>{
            if(exchangeAfter(c,t)!==VAL[r.piece])return false;
            afterPair=pair(r,t);return true;
          }))));
    const trade=direct||offer;
    const simplifies=trade&&afterPair.reduction>=4&&afterPair.danger<=before.danger.count+1;
    const queenTrade=trade&&m.piece==='q';
    const newHangs=ctx.hangs===null?[]:Object.entries(threatened(c,replies)).filter(([s,v])=>{
      // Compare the moved piece with itself on its original square.
      const was=ctx.hangs[s===to?from:s]||0;
      return v>=2&&v>was;
    }).map(([s])=>s);
    // Reject the typical hanging queen / one-check blunder. Require activity
    // surviving every locally profitable acceptance, in addition to the root score.
    const compensation=()=>repliesTo.every(r=>withMove(c,r,()=>{
      const replyNet=exchangeAfter(c,r);
      if(replyNet===null)return false;
      if(replyNet-gain(m)<2)return true;
      const king=board(c).find(p=>p.color===other(ownColor)&&p.type==='k').square;
      const residual=kingAttack(c,ownColor,king);
      return residual.attackers.length>=2&&residual.count>=3&&raw(c).some(t=>withMove(c,t,()=>c.inCheck()));
    }));
    const sacrifice=net!==null&&net<=-2&&repliesTo.length>0&&newHangs.includes(to)
      && (newAttack>=2||check) && !m.promotion && compensation();
    const risk=sacrifice||(!newHangs.length&&net!==null&&net>=-1&&
      (newDanger>=2&&post.danger.attackers.length>=2||
       post.shield<before.shield&&newDanger>=1&&m.piece!=='k'));
    const shelter=m.piece==='k'&&before.danger.attackers.length>=2&&newDanger<=-2&&dist(to,post.ek)>=2;
    const target=Object.keys(post.targets).sort((a,b)=>post.targets[b]-post.targets[a]||a.localeCompare(b))
      .find(s=>(post.targets[s]||0)>(before.targets[s]||0))||null;
    const quiet=!m.captured&&!check&&!m.promotion;
    const press=quiet&&(target||post.doubled&&!before.doubled);
    const mob=quiet&&ctx.mobility?safeMoves(c):null;
    const around=target&&post.pieces.filter(p=>p.type!=='k'&&dist(p.square,target)===1).length;
    const invasion=quiet&&zone(post.ek).find(s=>!c.get(s)&&c.attackers(s,ownColor).length>=2&&c.attackers(s,ownColor).includes(to));
    const bothWings=post.enemy.filter(p=>p.type!=='k'&&c.attackers(p.square,ownColor).includes(to)).map(p=>point(p.square)[0]);
    const returnMaterial=net!==null&&net<0&&net>=-before.material&&repliesTo.length>0;
    return {...positionMemory(c,post,ownColor,to),forcing,around,invasion,returnMaterial,afterPair,bothWings,diagonal,passedLost,hold,enemyHangs:!!newHangs.length&&!check&&Object.keys(nullTurnThreats(c)||{}).length>0,m,u:uci(m),from,to,post,check,net,newAttack,newDanger,attack,storm,openLines,recapture,trade,offer,queenTrade,
      simplifies,prepared,newHangs,sacrifice,risk,shelter,target,quiet,press,mob,
      material:!!m.captured&&net!==null&&net>=1&&!recapture&&!newHangs.length,
      development:post.unDev<before.unDev&&'nb'.includes(m.piece),
      pieceRetreat:dist(to,post.ek)>dist(from,before.ek),

      phaseEnd:!endgame(before)&&(endgame(post)||!!afterPair?.end), prev:previous };
  });
}

// A/B detection uses explicit facts; catalog C entries never enter the metric.
// Each event has a Notion ID, semantic axis signs and an episode key. A/B weight
// belongs to the event, not to the number of matching keys.
const A=1, B=.30;
function detect(f, all, b, beforeW, history, i) {
  const events=[];
  const groups={aggr:'attack:king',risk:'risk:king',press:'pressure:'+(f.target||f.focus||'mobility'),
    simpl:'exchange:'+i,greed:'material:'+(f.trade&&history.at(-1)?.material?i-2:i),stub:'persistence:'+(f.focus||'king')};
  const add=(id,w,axes,fact,episode={})=>{
    if(!fact)return;
    events.push({id,tier:w===A?'A':'B',w,axes,fact,episodes:Object.fromEntries(Object.keys(axes).map(k=>[k,episode[k]||groups[k]]))});
  };
  const alt=pred=>all.some(x=>x.u!==f.u&&x.loss<=5&&pred(x));
  const noAttack=alt(x=>!x.attack&&!x.storm), hasAttack=alt(x=>x.attack||x.storm);
  const hasTrade=alt(x=>x.trade&&!x.recapture), hasKeep=alt(x=>!x.trade&&!x.recapture&&!x.check);
  const hasMaterial=alt(x=>x.material), noMaterial=alt(x=>!x.material);
  const attack=f.attack||f.storm, noTrade=!f.trade&&!f.recapture, q=f.quiet;
  const trade=f.trade&&!f.recapture, material=f.material;
  const lost=beforeW<35, ahead=beforeW>65, equal=beforeW>=35&&beforeW<=65;
  const minDev=b.unDev>=2, lag=b.unDev>b.enemyUnDev, open=b.centerOpen;
  const kingOpen=b.centered&&open, risk=f.risk||f.sacrifice;
  const defend=f.shelter||f.newDanger<=-2;
  const attackFact=f.attack?'Усилено воздействие на поля вокруг короля соперника':'Пешка продвинута к королю соперника';
  const tradeFact=f.offer?'Предложен размен с безопасным ответным взятием':'Взятие фигуры допускает равноценное легальное ответное взятие';
  const materialFact='Взятие даёт не менее пешки в локальной последовательности разменов';
  const recent=history.at(-1), older=history.at(-2);
  const pressing=f.press||f.squeeze, focus=f.focus, persistent=focus&&recent?.focus===focus&&older?.focus===focus
    && f.post.targets[focus]>= (b.targets[focus]||0);
  if(f.m.piece==='q'&&f.attack&&dist(f.to,b.ek)<=2&&dist(f.from,b.ek)>2&&hasMaterial&&!material)
    add('1.11',B,{aggr:1},'Ферзь приблизился к королю вместо доступного выигрыша материала.');
  if(f.attack&&f.post.attack.attackers.length===2&&f.post.defenders===3&&noAttack)
    add('1.15',B,{aggr:1},'На зону короля воздействуют две фигуры против трёх защитников.');
  if(f.attack&&b.material===0&&b.space>=4&&noAttack)
    add('1.20',B,{aggr:1},'Усилено воздействие на короля при равном материале и большем числе контролируемых полей на чужой половине.');
  if(q&&!attack&&open&&f.newAttack<0&&f.pieceRetreat&&hasAttack)
    add('1.27',B,{aggr:-1},'При открытом центре фигура отошла от короля соперника, уменьшив воздействие на его зону.');
  if(f.check&&f.post.structure>b.structure&&alt(x=>x.post.structure<=b.structure))
    add('2.14',B,{risk:1},'Шах сопровождается увеличением числа изолированных или сдвоенных пешек.');
  if(f.bothWings.some(x=>x<=2)&&f.bothWings.some(x=>x>=5)&&nonPawn(b.pieces)<=14&&risk)
    add('2.15',B,{risk:1},'Одна фигура атакует цели на разных флангах при новой уязвимости.');
  if(f.returnMaterial&&defend&&alt(x=>x.net>=0)&&!f.sacrifice)
    add('2.17',B,{risk:-1},'Допустима отдача части перевеса с уменьшением угроз королю.');
  if(q&&alt(x=>x.forcing)&&!risk) add('2.21',B,{risk:-1},'Вместо шаха с единственным ответом выбран тихий ход.');
  if(q&&f.target&&f.post.targets[f.target]>=2)
    add('3.1',B,{press:1},'На изолированную пешку '+f.target+' направлены несколько фигур.');
  if(q&&f.around>=2&&dist(f.to,f.target)===1&&dist(f.from,f.target)>1)
    add('3.4',B,{press:1},'Ещё одна фигура заняла поле рядом с изолированной пешкой '+f.target+'.');
  if(q&&f.backward)
    add('3.12',B,{press:1},'Усилено воздействие на отсталую пешку '+f.backward+'.',{press:'pressure:'+f.backward});
  if(q&&f.squeeze&&focus&&f.cutOff)
    add('3.13',B,{press:1},'При ограничении мобильности у соперника стало меньше фигур с ходом в окрестность пешки '+focus+'.');
  if(q&&f.invasion&&f.invasionNew)
    add('3.14',B,{press:1},'Усилен контроль свободного поля '+f.invasion+' у короля.');
  if(trade&&f.afterPair?.draw&&hasKeep) {
    add('4.9',A,{simpl:1},'После возможного ответного взятия материала для мата недостаточно.');
    if(lost)add('4.6',B,{simpl:1},'В худшей позиции возможен размен до недостаточного для мата материала.');
  }
  if(trade&&f.afterPair?.last&&b.material===2&&hasKeep)
    add('4.10',B,{simpl:1},'При перевесе в две пешки возможен размен последних фигур.');
  if(material&&b.passed.some(p=>p.square===f.from)&&alt(x=>x.from===f.from&&x.m.promotion&&!x.m.captured))
    add('5.12',B,{greed:1},'Проходная взяла материал при доступном продвижении с превращением.');
  if(f.returnMaterial&&defend&&alt(x=>x.net>=0))
    add('5.14',B,{greed:-1},'Открыта возможность вернуть часть перевеса при уменьшении угроз королю.');
  if(f.attack&&older?.attack&&recent?.attack&&b.attack.count<recent.attackCount&&recent.rebuffed)
    add('6.8',B,{stub:1},'Воздействие на короля повторно восстановлено после ослабления.');
  if(material&&recent?.focus===f.to&&older?.focus===f.to&&b.targets[f.to])
    add('6.10',B,{stub:1},'После двух ходов давления взята та же изолированная пешка.');
  if(persistent&&b.targets[focus]&&f.defendersLost&&q)
    add('8.3',B,{press:1,stub:1},'При продолжающемся давлении у пешки '+focus+' не осталось защитников.');
  if(trade&&recent?.trade&&b.danger.count>=4&&hasKeep)
    add('10.2',B,{simpl:1,stub:1},'Снова предложен размен при воздействии на своего короля.');
  if(trade&&recent?.offer&&f.phaseEnd&&hasKeep&&recent.offerDeclined)
    add('10.3',B,{simpl:1,stub:1},'После отклонённого размена предложен переход в эндшпиль.');
  if(recent?.focus&&f.attack&&recent.enemyShield>b.enemyShield&&noAttack)
    add('11.4',B,{aggr:1,press:1},'После давления на пешку усилена атака при ослаблении прикрытия чужого короля.');
  if(trade&&recent?.material&&recent.accepted===false&&hasKeep&&f.m.captured&&b.material>0&&!alt(x=>x.material))
    add('13.2',B,{greed:1,simpl:1},'После выигрыша материала взята фигура с возможностью равноценного ответного взятия.');
  if(trade&&recent?.material&&hasKeep&&alt(x=>x.material))
    add('13.3',B,{greed:-1,simpl:1},'После выигрыша материала выбран размен вместо нового материального выигрыша.');
  if(trade&&recent?.material&&ahead&&hasKeep&&!alt(x=>x.material))
    add('13.4',B,{greed:1,simpl:1},'После взятия при перевесе предложен размен.');
  if(material&&recent?.sacrifice&&f.net>recent.cost&&recent.accepted)
    add('14.4',A,{aggr:1,greed:1},'После принятого предложения материала в атаке последовало более выгодное взятие.');
  if(trade&&f.removedDefender&&f.defendersLost)
    add('15.2',B,{press:1,simpl:1},'Размен оставил изолированную пешку без защиты.');
  if(recent?.material&&b.material>0&&f.post.material>=b.material&&b.danger.count>=4&&alt(x=>x.returnMaterial)&&f.net>=0)
    add('17.1',B,{stub:1,greed:1},'После взятия перевес сохранён при воздействии на своего короля и возможности вернуть материал.');
  if(trade&&f.phaseEnd&&hasKeep&&b.structure>b.enemyStructure)
    add('19.4',B,{simpl:1,risk:1},'При большем числе пешечных слабостей предложен переход в эндшпиль.');
  if(material&&f.m.captured==='p'&&focus&&f.defended&&b.targets[focus]&&noMaterial)
    add('20.2',B,{press:1,greed:1},'Взята пешка при сохранении давления на другую защищённую пешку.');
  if(trade&&f.m.piece==='b'&&f.m.captured==='b'&&f.openLines&&f.defensiveBishop&&f.diagonal)
    add('1.14',B,{aggr:1},'Размен слонов открыл диагональ к зоне короля.');
  if(f.passedLost&&f.attack&&noAttack) add('2.6',B,{risk:1,aggr:1},'Усилено воздействие на короля, проходная осталась без защиты.');
  if(trade&&!f.offer&&b.danger.attackers.includes(f.to)&&hasKeep) add('4.4',B,{simpl:1},'Взята фигура, воздействовавшая на зону своего короля, с возможным ответным взятием.');
  if(noTrade&&hasTrade&&focus&&alt(x=>x.trade&&!x.post.targets[focus])) add('4.13',B,{simpl:-1},'Сохранено воздействие на слабость при доступном размене.');
  if(f.attack&&recent?.attack&&older?.attack&&recent.to===f.from&&older.to===recent.from&&
    dist(f.to,b.ek)<dist(f.from,b.ek)&&recent.closer&&older.closer)
    add('6.6',B,{stub:1},'Одна фигура три своих хода подряд приближалась к королю соперника.');
  if(f.attack&&recent?.attack&&older?.attack&&!recent.check&&f.check)
    add('11.3',B,{aggr:1,press:1},'После последовательного усиления воздействия на короля дан шах.');
  if(f.attack&&recent?.sacrifice&&b.material<0&&noAttack&&risk)
    add('12.2',B,{risk:1,stub:1},'Атака продолжается при материальном дефиците после предложения материала.');
  if(recent?.material&&f.from!==recent.to&&f.hold&&alt(x=>x.from===recent.to)&&!trade)
    add('17.4',B,{stub:1,greed:1},'Фигура осталась на атакованном поле предыдущего взятия при возможности отойти.');
  if(recent?.attack&&f.replaced&&f.attack&&noAttack)
    add('18.3',B,{aggr:1,stub:1},'После взятия атакующей фигуры новая фигура усилила воздействие на короля.');
  if(f.storm&&older?.storm&&!recent?.storm&&noAttack) add('18.4',B,{aggr:1,stub:1},'После паузы возобновлено пешечное продвижение к королю.');
  if(f.squeeze&&risk&&q&&!trade&&f.newDanger>=2) add('16.4',B,{risk:1,press:1},'Безопасная мобильность ограничена при росте угроз своему королю.');
  if(q&&f.post.locked&&!b.locked&&alt(x=>!x.post.locked&&x.risk)&&!risk)
    add('2.22',B,{risk:-1},'Создана запертая пешечная пара вместо варианта с новой уязвимостью.');
  if(f.resist&&noTrade&&hasTrade) add('6.7',B,{stub:1},'В тяжёлой позиции продолжена игра с сохранением фигур при доступном размене.');


  if(f.attack&&noAttack&&minDev) add('1.1',B,{aggr:1},attackFact+'; не менее двух лёгких фигур ещё на исходных полях.');
  if(f.sacrifice&&f.openLines&&noAttack) add('1.2',A,{aggr:1},'Предложен материал и открыто воздействие дальнобойных фигур на зону короля.');
  if(f.storm&&minDev&&noAttack) add('1.3',B,{aggr:1},'Пешка продвинута к королю соперника при лёгких фигурах на исходных полях.');
  if(f.attack&&noTrade&&alt(x=>x.trade&&b.attack.attackers.includes(x.from))) add('1.5',B,{aggr:1,simpl:-1},'Сохранено воздействие на короля при доступном равноценном размене.');
  if(f.openLines&&b.locked&&attack&&noAttack) add('1.6',B,{aggr:1},'Усилено воздействие по линиям на короля при запертой центральной пешечной паре.');
  if(attack&&b.centered&&noAttack) add('1.7',B,{aggr:1},attackFact+' при собственном короле на центральном исходном ряду.');
  if(f.storm&&open&&noAttack) add('1.8',B,{aggr:1},'Пешка продвинута к королю соперника при открытой центральной вертикали.');
  if(f.sacrifice&&f.m.piece==='r'&&f.m.captured&&'nb'.includes(f.m.captured)&&dist(f.to,b.ek)<=2)
    add('1.9',A,{aggr:1,risk:1},'Ладья взяла лёгкую фигуру около короля и допускает материально выгодный ответ.');
  if(f.m.piece==='n'&&attack&&f.newHangs.includes(f.to)&&['f','g'].includes(f.to[0])&&+f.to[1]===(f.m.color==='w'?5:4)&&noAttack)
    add('1.12',B,{aggr:1,risk:1},'Конь на атакующем поле создаёт воздействие на короля и доступен выгодному ответному взятию.');
  if(f.storm&&f.from[0]==='h'&&+f.to[1]===(f.m.color==='w'?5:4)&&minDev&&noAttack) add('1.13',B,{aggr:1},'Продвинута крайняя пешка к королю при фигурах на исходных полях.');
  if(!material&&hasMaterial&&f.attack) add('1.17',A,{aggr:1,greed:-1},'Ход усиливает воздействие на короля вместо доступного выигрыша материала.');
  if(f.sacrifice&&recent?.sacrifice&&recent?.offerDeclined) add('1.18',A,{aggr:1},'Снова предложен материал в атаке после непринятого предложения.');
  if(attack&&b.material>=3&&noAttack) add('1.19',B,{aggr:1},attackFact+' при материальном перевесе.');
  if(f.pieceRetreat&&f.wasThreatened&&!attack&&f.newAttack<0&&alt(x=>x.attack&&x.from===f.from)) add('1.22',B,{aggr:-1},'Фигура отведена с атакованного поля при доступном атакующем ходе.');
  if(trade&&b.attack.attackers.includes(f.from)&&hasKeep&&f.newAttack<0)
    add('1.24',A,{aggr:-1,simpl:1},'Предложен размен фигуры, воздействовавшей на зону короля, при альтернативе её сохранения.');
  if(q&&!attack&&recent?.attack&&b.attack.count<recent.attackCount&&hasAttack)
    add('1.25',B,{aggr:-1,stub:-1},'После снижения воздействия на короля выбран ход без его восстановления.');
  if(q&&!attack&&!f.development&&pressing&&hasAttack) add('1.28',B,{aggr:-1,press:1},'Вместо усиления воздействия на короля выбран тихий ход с давлением.');

  if(f.newHangs.length&&alt(x=>!x.risk)&&f.enemyHangs&&f.attack)
    add('2.2',B,{risk:1},'Появилась новая материальная уязвимость при атакованной слабости соперника.');
  if(kingOpen&&risk&&!defend&&alt(x=>x.shelter||!x.risk)) add('2.3',B,{risk:1},'Собственный король остаётся в центре при открытой вертикали и новой уязвимости.');
  if(attack&&f.post.shield<b.shield&&alt(x=>x.post.shield>=b.shield)) add('2.4',B,{risk:1,aggr:1},'Усиление атаки сопровождается сокращением пешечного прикрытия своего короля.');
  if(attack&&lag&&risk&&noAttack) add('2.5',B,{risk:1,aggr:1},attackFact+' при отставании по лёгким фигурам на исходных полях.');
  if(lost&&noTrade&&hasTrade&&risk) add('2.7',B,{risk:1,simpl:-1},'В худшей позиции сохранены фигуры и новая уязвимость вместо доступного размена.');
  if(lost&&attack&&alt(x=>x.shelter||x.newDanger<=-2)&&!defend) add('2.8',B,{risk:1},'В худшей позиции усилено воздействие на чужого короля вместо снижения угроз своему.');
  if(ahead&&risk&&alt(x=>!x.risk)) add('2.10',B,{risk:1},'При перевесе возникла новая уязвимость, которой можно было избежать.');
  if(f.m.piece==='k'&&b.enemyQueen&&f.newDanger>=2&&alt(x=>x.newDanger<=0))
    add('2.13',B,{risk:1},'Король вышел на поле с увеличенным воздействием противника при наличии ферзя.');
  if(f.sacrifice&&alt(x=>!x.sacrifice&&x.net!==null&&x.net>=0)) add('5.18',B,{greed:-1,risk:1},'Предложена потеря материала с проверяемым усилением атаки; есть допустимая альтернатива.');
  if(trade&&hasKeep&&alt(x=>x.risk)&&!risk) add('2.16',B,{risk:-1,simpl:1},'Предложен равноценный размен вместо варианта с новой уязвимостью.');
  if(f.sacrifice===false&&f.net!==null&&f.net>=0&&alt(x=>x.sacrifice))
    add('2.19',A,{risk:-1},'Выбран ход без предложения материала при допустимой атакующей жертве.');
  if(f.shelter&&alt(x=>x.newDanger>=0&&!x.shelter)) add('2.18',B,{risk:-1},'Король укрыт рокировкой или перемещением из зоны повышенного воздействия.');
  if(!risk&&equal&&alt(x=>x.risk)) add('2.20',B,{risk:-1},'В равной позиции выбран вариант без новой материальной или королевской уязвимости.');
  if(f.queenTrade&&hasKeep&&!risk&&f.afterPair.danger<=b.danger.count-2&&alt(x=>x.risk)) add('2.23',A,{risk:-1,simpl:1},'Предложен взаимный размен ферзей при доступной альтернативе.');

  if(q&&f.target&&alt(x=>!x.post.targets[f.target]||x.post.targets[f.target]<f.post.targets[f.target]))
    add('3.2',B,{press:1},'Тихим ходом усилена атака на изолированную пешку '+f.target+'.');
  if(q&&f.m.piece==='r'&&point(f.to)[1]===(f.m.color==='w'?6:1)&&point(f.from)[1]!==point(f.to)[1]
    &&f.net!==null&&f.net>=0) add('3.3',A,{press:1},'Ладья заняла седьмой для себя ряд без немедленного взятия.');
  if(q&&f.post.doubled&&!b.doubled) add('3.6',A,{press:1},'Ладьи удвоены на одной вертикали и непосредственно защищают друг друга.');
  if(q&&f.post.pieces.some(p=>p.type==='q'&&f.post.attack.attackers.includes(p.square))&&f.post.attack.attackers.length>=2&&f.newAttack>=2&&!f.sacrifice)
    add('3.7',B,{press:1},'Без взятия усилено воздействие нескольких фигур на окрестность короля.');
  if(q&&f.squeeze&&(f.focus||f.newTargets.length||f.post.doubled)) add('3.8',B,{press:1},'После тихого хода у соперника меньше материально безопасных легальных ходов, чем после допустимой альтернативы.');
  if(q&&Object.keys(f.post.targets).length>=2&&f.target)
    add('3.9',B,{press:1},'Усилено воздействие на одну из как минимум двух атакованных изолированных пешек.');
  if(q&&f.squeeze&&b.locked) add('3.15',B,{press:1},'Тихим ходом ограничены безопасные ответы при запертой центральной пешечной паре.');
  const released=Object.keys(b.targets).find(s=>!f.post.targets[s]&&!f.m.captured&&alt(x=>x.post.targets[s]));
  if(released&&recent?.trade&&q) add('3.17',B,{press:-1},'После предложения размена снято давление на '+released+'.',{press:'pressure:'+released});
  if(released&&q) add('3.18',B,{press:-1},'Снято воздействие на изолированную пешку '+released+' при доступном сохранении давления.',{press:'pressure:'+released});
  if(trade&&Object.keys(b.targets).length&&hasKeep&&Object.keys(f.post.targets).length<Object.keys(b.targets).length)
    add('3.20',B,{press:-1,simpl:1},'Предложен размен с потерей воздействия на изолированную пешку.');

  if(trade&&hasKeep) add('4.1',A,{simpl:1},tradeFact+'.');
  if(trade&&f.phaseEnd&&equal&&hasKeep) add('4.2',B,{simpl:1},'Предложен размен с переходом через материальную границу эндшпиля при равной оценке.');
  if(f.queenTrade&&hasKeep) add('4.3',A,{simpl:1},'Предложен взаимный размен ферзей при допустимом сохранении фигур.');
  if(trade&&ahead&&hasKeep) add('4.5',A,{simpl:1},tradeFact+' при перевесе по оценке.');
  if(trade&&'nb'.includes(f.m.piece)&&b.attack.count>=3&&hasKeep)
    add('4.8',A,{simpl:1},'Предложен размен лёгких фигур при собственном воздействии на зону короля.');
  if(noTrade&&equal&&hasTrade) add('4.11',A,{simpl:-1},'Фигуры сохранены при доступном равноценном размене и равной оценке.');
  if(noTrade&&f.attack&&hasTrade) add('4.12',B,{simpl:-1},'Усилено воздействие на короля вместо доступного равноценного размена.');
  if(noTrade&&ahead&&hasTrade) add('4.14',A,{simpl:-1},'При перевесе сохранены фигуры вместо доступного равноценного размена.');
  if(noTrade&&lost&&hasTrade) add('4.15',A,{simpl:-1},'В худшей позиции сохранены фигуры вместо доступного равноценного размена.');
  if(noTrade&&b.queen&&b.enemyQueen&&attack&&alt(x=>x.queenTrade))
    add('4.16',A,{simpl:-1},'Ферзи сохранены при усилении атаки и доступном их размене.');

  if(material&&f.m.captured==='p'&&alt(x=>x.development)) add('5.1',B,{greed:1},materialFact+' вместо вывода лёгкой фигуры.');
  if(material&&dist(f.to,b.k)>=5&&dist(f.to,b.k)>dist(f.from,b.k)&&noMaterial)
    add('5.2',B,{greed:1},materialFact+' ходом фигуры дальше от своего короля.');
  if(material&&b.centered&&open&&noMaterial) add('5.3',B,{greed:1},materialFact+' при открытой центральной вертикали и своём короле в центре.');
  if(material&&b.centered&&noMaterial) add('5.4',B,{greed:1},materialFact+' при короле на центральном исходном ряду.');
  if(material&&['a','h'].includes(f.to[0])&&open&&noMaterial) add('5.5',B,{greed:1},materialFact+' на крайней вертикали при открытом центре.');
  if(material&&lag&&noMaterial) add('5.6',B,{greed:1},materialFact+' при большем количестве лёгких фигур на исходных полях, чем у соперника.');
  if(material&&alt(x=>x.trade&&b.danger.attackers.includes(x.to))) add('5.7',A,{greed:1},materialFact+' вместо доступного размена атакующей фигуры.');
  if(material&&b.danger.count>=4&&noMaterial&&alt(x=>x.newDanger<=-2))
    add('5.9',B,{greed:1},materialFact+' при воздействии на своего короля вместо его снижения.');
  if(material&&!attack&&hasAttack) add('5.10',B,{greed:1},materialFact+' вместо доступного усиления воздействия на чужого короля.');
  if(!material&&hasMaterial&&f.check) add('5.13',B,{greed:-1},'Вместо доступного материального выигрыша сыгран шах.');
  if(!material&&hasMaterial&&f.attack) add('5.15',A,{greed:-1},'Усилено воздействие на короля вместо доступного выигрыша материала.');
  if(!material&&hasMaterial&&f.development) add('5.16',A,{greed:-1},'Лёгкая фигура выведена с исходного поля вместо доступного выигрыша материала.');

  if(persistent&&q&&alt(x=>!x.post.targets[focus]||x.post.targets[focus]<f.post.targets[focus]))
    add('6.3',B,{stub:1,press:1},'Третий собственный ход подряд сохраняет воздействие на изолированную пешку '+focus+'.');
  if(lost&&noTrade&&hasTrade&&recent?.noTrade) add('6.4',B,{stub:1,simpl:-1},'При худшей оценке снова сохранены фигуры при доступном размене.');
  if(recent?.attack&&b.attack.count<recent.attackCount&&attack&&noAttack)
    add('6.2',B,{stub:1,aggr:1},'После уменьшения воздействия на короля оно снова усилено.');
  if(released&&recent?.focus===released&&older?.focus===released)
    add('6.13',B,{stub:-1,press:-1},'После нескольких ходов давление на '+released+' прекращено при альтернативе его сохранения.',{stub:'persistence:'+released,press:'pressure:'+released});
  if(q&&!attack&&recent?.attack&&b.attack.count<recent.attackCount&&hasAttack)
    add('6.12',B,{stub:-1,aggr:-1},'После уменьшения воздействия на короля оно не восстановлено при доступном атакующем ходе.');
  if(attack&&lag&&risk&&noAttack) add('7.2',B,{aggr:1,risk:1},attackFact+' при отставании по развитию и новой уязвимости.');
  if(attack&&kingOpen&&risk&&noAttack) add('7.3',B,{aggr:1,risk:1},attackFact+' при открытом центре и риске своему королю.');
  if(f.sacrifice&&f.m.piece==='r'&&'nb'.includes(f.m.captured||' ')&&Math.abs(b.material)<=1)
    add('7.4',A,{aggr:1,risk:1},'Предложено качество при близком материальном равенстве с усилением воздействия на короля.');
  if(f.storm&&open&&risk&&noAttack) add('7.5',B,{aggr:1,risk:1},'Пешечный штурм при открытой центральной вертикали и новой уязвимости.');
  if(persistent&&q) add('8.1',B,{press:1,stub:1},'Третий собственный ход подряд сохраняет воздействие на изолированную пешку '+focus+'.');
  if(f.squeeze&&recent?.squeeze&&q) add('8.2',B,{press:1,stub:1},'Повторно тихим ходом ограничены безопасные ответы соперника.');
  if(persistent&&q&&f.target===focus) add('8.4',B,{press:1,stub:1},'После двух ходов давления добавлено воздействие на ту же пешку '+focus+'.');
  if(material&&kingOpen&&risk&&noMaterial) add('9.1',B,{greed:1,risk:1},materialFact+' при короле в центре и новой уязвимости.');
  if(material&&f.m.captured==='p'&&dist(f.to,b.k)>=5&&risk&&noMaterial) add('9.2',B,{greed:1,risk:1},materialFact+' вдали от своего короля с новой уязвимостью.');
  if(material&&risk&&b.danger.count>=4&&noMaterial) add('9.3',B,{greed:1,risk:1},materialFact+' при воздействии на своего короля и новой уязвимости.');
  if(material&&risk&&lag&&noMaterial) add('9.4',B,{greed:1,risk:1},materialFact+' при отставании по развитию и новой уязвимости.');
  if(material&&risk&&b.centered&&noMaterial) add('9.5',B,{greed:1,risk:1},materialFact+' при короле в центре и новой уязвимости.');
  if(f.offer&&recent?.offer&&hasKeep) add('10.1',B,{simpl:1,stub:1},'Повторно предложен равноценный размен.');
  if(q&&f.attack&&recent?.attack&&noAttack) add('11.1',B,{aggr:1,press:1},'Тихим ходом повторно усилено воздействие на окрестность короля.');
  if(q&&f.attack&&f.post.attack.attackers.length>b.attack.attackers.length) add('11.2',B,{aggr:1,press:1},'К воздействию на окрестность короля добавлена фигура без взятия.');
  if(q&&f.risk&&recent?.risk&&pressing&&alt(x=>!x.risk)) add('12.1',B,{risk:1,stub:1},'Повторно сохранено давление при появлении новой материальной или королевской уязвимости.');
  if(f.sacrifice&&recent?.sacrifice&&recent.offerDeclined) add('12.3',B,{risk:1,stub:1},'После непринятого предложения материала снова предложен материал с усилением атаки.');

  if(trade&&recent?.material&&hasKeep&&!alt(x=>x.material)) add('13.1',B,{greed:1,simpl:1},'После собственного материального выигрыша предложен равноценный размен.');
  if(material&&f.attack&&noMaterial) add('14.1',B,{aggr:1,greed:1},materialFact+' одновременно с усилением воздействия на короля.');
  if(material&&f.check&&noMaterial) add('14.2',A,{aggr:1,greed:1},materialFact+' с шахом.');
  if(material&&b.attack.attackers.length>=2&&attack&&noMaterial) add('14.3',B,{aggr:1,greed:1},materialFact+' в позиции с воздействием нескольких фигур на зону короля.');
  if(trade&&f.target&&f.removedDefender) add('15.1',B,{press:1,simpl:1},'Предложен равноценный размен и усилено воздействие на изолированную пешку '+f.target+'.');
  if(trade&&f.afterPair?.last&&Object.keys(f.post.targets).length&&hasKeep) add('15.3',B,{press:1,simpl:1},'Предложен размен последних фигур при давлении на изолированную пешку.');
  if(pressing&&risk&&alt(x=>!x.risk)) add('16.1',B,{risk:1,press:1},'Давление усилено одновременно с возникновением собственной уязвимости.');
  if(pressing&&f.newHangs.includes(f.to)) add('16.2',B,{risk:1,press:1},'Давление усилено фигурой, доступной материально выгодному ответному взятию.');
  if(f.squeeze&&f.newHangs.length) add('16.3',B,{risk:1,press:1},'Безопасная мобильность соперника ограничена при появлении материальной уязвимости.');
  if(recent?.attack&&b.attack.count<recent.attackCount&&attack&&noAttack)
    add('18.1',B,{aggr:1,stub:1},'После уменьшения воздействия на короля оно снова усилено.');

  if(trade&&lost&&hasKeep&&risk) add('19.1',B,{simpl:1,risk:1},'Предложен равноценный размен в худшей позиции с новой уязвимостью.');
  if(trade&&f.phaseEnd&&equal&&hasKeep&&f.newDanger<0&&!risk) add('19.3',B,{simpl:1,risk:-1},'Предложен переход в маломатериальную позицию при равной оценке.');
  if(material&&f.target&&noMaterial) add('20.1',B,{press:1,greed:1},materialFact+' и усилено воздействие на изолированную пешку '+f.target+'.');
  if(material&&focus&&b.targets[focus]&&f.post.targets[focus]>=b.targets[focus]&&noMaterial)
    add('20.3',B,{press:1,greed:1},materialFact+' с сохранением воздействия на изолированную пешку '+focus+'.');

  // Context flags may describe an ordinary position without a voluntary choice;
  // the aggregator requires a contrasting admissible alternative per axis.
  if(q&&f.development&&f.post.attack.attackers.includes(f.to)&&f.newAttack>0&&noAttack)
    add('V5.deploy',B,{aggr:1},'Развита фигура с усилением воздействия на зону короля.');
  if(q&&f.post.shield<b.shield&&f.newDanger>0&&attack&&alt(x=>x.post.shield>=b.shield&&!x.risk))
    add('V5.shield',B,{risk:1},'Атака усилена с ослаблением прикрытия своего короля.');
  if(q&&f.mob!==null&&alt(x=>x.squeeze&&x.mob!==null&&f.mob-x.mob>=Math.max(4,.2*f.mob)&&x.focus&&b.targets[x.focus]&&!f.post.targets[x.focus]))
    add('V5.release',B,{press:-1},'Снято давление при доступном ограничении мобильности с сохранением цели.');
  // A local gain is evidence of preference only if a competing objective exists.
  const goal=x=>!x.material&&(x.development||x.attack||x.shelter||x.target||x.storm||x.invasion);
  if(material&&recent?.to===f.from&&alt(x=>x.development&&!x.material))
    add('V6.tempo',B,{greed:1},'Повторный ход той же фигуры со взятием вместо развития.');
  if(!material&&hasMaterial&&f.invasion&&q)
    add('V6.entry',B,{greed:-1},'При доступном взятии усилен контроль поля у короля.');
  if(q&&f.prepared&&noAttack&&f.newAttack>0)
    add('V6.ready',B,{aggr:1},'Атака усилена при участии нескольких фигур.');
  const cost=x=>x.material&&(x.newDanger>0||x.post.shield<b.shield||x.loss>=2);
  if(material&&noMaterial&&(cost(f)||alt(goal)))
    add('V5.priority',B,{greed:1},materialFact+' при наличии альтернативной цели или издержек.');
  if(!material&&alt(cost)&&goal(f))
    add('V5.decline',B,{greed:-1},'При доступном взятии с издержками выбран ход с другой целью.');
  if(material&&!cost(f)&&!alt(goal)){
    for(const e of events){delete e.axes.greed;delete e.episodes.greed;}
  }
  return events.filter(e=>Object.keys(e.axes).length);
}

// Only compare legal moves scored at the same root. An absent line is unknown.
// A recapture cannot supply the artificial "other" half of a fork.
export function inspect(c, played, lines, opts={}) {
  const {history=[], previous, i=0, probs=[],finished=false}=opts;
  if(c.inCheck()||!Array.isArray(lines)||lines.length<2)return null;
  const legal=raw(c), moves=new Map(legal.map(m=>[uci(m),m])), scores=new Map();
  lines.forEach((row,j)=>{
    if(!Array.isArray(row))return;
    const [u,cp]=row;
    if(moves.has(u)&&Number.isFinite(cp)&&!scores.has(u))scores.set(u,{m:moves.get(u),p:probs?.[j],win:wpc(cp)});
  });
  const best=Math.max(...Array.from(scores.values(),x=>x.win));
  if(!scores.has(played)||best>=90||best<=10)return null;
  const ok=[...scores.values()].filter(x=>best-x.win<=5 && !(x.m.captured&&previous?.captured&&capSquare(x.m)===previous.to));
  if(ok.length<2||!ok.some(x=>uci(x.m)===played))return null;
  const side=c.turn(), enemy=other(side), b=snapshot(c,side), prev=history.at(-1);
  const ctx={backward:backward(c,board(c),side),prev,attacked:prev&&c.isAttacked(prev.to,enemy),hangs:nullTurnThreats(c),
    protected:b.passed.filter(p=>c.isAttacked(p.square,side)).map(p=>p.square),mobility:true};
  const options=ok.map(({m,p,win})=>{
    const from=algebraic(m.from);
    ctx.oldAttackers=c.attackers(from,enemy);
    const f=candidate(c,m,b,previous,ctx);
    f.backward=ctx.backward.find(s=>withMove(c,m,()=>c.attackers(s,side).length)>c.attackers(s,side).length);
    f.invasionNew=f.invasion&&c.attackers(f.invasion,side).length<2;
    f.p=p;f.loss=best-win;f.wasThreatened=!!ctx.hangs?.[from];
    f.focus=f.target||(prev?.focus&&f.post.targets[prev.focus]?prev.focus:Object.keys(f.post.targets).sort()[0]);
    f.defended=f.focus&&c.isAttacked(f.focus,enemy);
    f.defendersLost=f.defended&&withMove(c,m,()=>!c.isAttacked(f.focus,enemy));
    f.removedDefender=f.target&&c.attackers(f.target,enemy).includes(f.to)&&!!m.captured;
    f.defensiveBishop=zone(b.ek).some(s=>c.attackers(s,enemy).includes(f.to));
    f.replaced=previous?.captured&&prev?.attackers.includes(algebraic(previous.to))&&f.post.attack.attackers.includes(f.to);
    f.resist=finished&&best<=15&&prev?.low&&history.at(-2)?.low;
    return f;
  });
  if(options.some(f=>f.net===null))return null;
  for(let j=options.length-1;j>=0;j--)
    if(options[j].net<=-2&&!options[j].sacrifice)options.splice(j,1);
  if(options.length<2||!options.some(x=>x.u===played))return null;
  const maxMob=Math.max(...options.filter(f=>f.mob!==null).map(f=>f.mob));
  for(const f of options) {
    f.squeeze=f.mob!==null&&maxMob-f.mob>=Math.max(3,.15*maxMob);
    if(f.squeeze&&f.focus){
      const reach=x=>withMove(c,x.m,()=>new Set(raw(c).filter(t=>t.piece!=='p'&&dist(algebraic(t.to),f.focus)<=1).map(t=>t.from)).size);
      const n=reach(f);
      f.cutOff=options.some(x=>x.quiet&&x.post.targets[f.focus]&&reach(x)>n);
    }
  }
  for(const f of options){
    f.events=detect(f,options,b,best,history,i);
    // Keep other axes of a mixed signal. A choice must meet the same test
    // whether it is played or is only the alternative.
    const add=(id,k,sign,fact)=>f.events.push({id,tier:'B',w:B,axes:{[k]:sign},fact,episodes:{[k]:k+':king'}});
    const risky=options.some(x=>x.risk),safe=options.some(x=>!x.risk&&!x.newHangs.length&&x.net>=0);
    const reduction=options.some(x=>x.simplifies),keep=options.some(x=>!x.trade);
    for(const e of f.events){
      if(!risky||!safe||e.axes.risk!==(f.risk?1:-1)||(!f.risk&&(f.newHangs.length||f.net<0))){
        delete e.axes.risk;delete e.episodes.risk;
      }
      if(!reduction||!keep||e.axes.simpl!==(f.simplifies?1:-1)||f.trade&&!f.simplifies){
        delete e.axes.simpl;delete e.episodes.simpl;
      }
      if(['3.3','3.6'].includes(e.id))e.episodes.press='pressure:rooks';
    }
    f.events=f.events.filter(e=>Object.keys(e.axes).length);
    if(risky&&safe&&!f.events.some(e=>e.axes.risk)){
      if(f.risk)add('V6.exposure','risk',1,'Новая уязвимость при безопасном продолжении.');
      else if(!f.newHangs.length&&f.net>=0)add('V6.safe','risk',-1,'Выбрана альтернатива без дополнительной уязвимости.');
    }
    if(reduction&&keep&&!f.events.some(e=>e.axes.simpl)){
      if(f.simplifies)add('V6.reduce','simpl',1,'Доступная последовательность размена снижает сложность.');
      else if(!f.trade)add('V6.keep','simpl',-1,'Сохранены фигуры при доступном упрощении.');
    }
    const positions=opts.positions||[];
    const last=positions.at(-1), prior=positions.at(-2);
    const persist=(id,sign,key,fact)=>f.events.push({id,tier:'B',w:B,axes:{stub:sign},fact,episodes:{stub:'goal:'+key}});
    if(last?.passed===f.from&&f.m.piece==='p'&&!f.m.captured&&b.passed.some(p=>p.square===f.from)&&
        options.some(x=>x.from!==f.from))
      persist('V5.advance',1,'pawn:'+f.from[0],'Продолжено продвижение той же проходной.');
    if(last&&prior&&f.quiet){
      for(const [sq,type] of Object.entries(prior.targets)){
        if(c.get(sq)?.color!==enemy||c.get(sq)?.type!==type||last.pieces[sq]!==type)continue;
        const keeps=x=>x.targets[sq]===type;
        if(!options.some(keeps)||!options.some(x=>!keeps(x)&&x.quiet))continue;
        if(keeps(f)&&!last.targets[sq])persist('V5.restore',1,sq,'Восстановлено воздействие на '+sq);
        if(keeps(f)&&last.targets[sq]&&f.counts[sq]>last.counts[sq]&&f.newTargets.includes(sq))persist('V5.reinforce',1,sq,'Перемещённая фигура атакует прежнюю цель '+sq);
        // A static ray alone does not establish a plan. The player must
        // move an attacker away from a contested square with a real choice.
        const attackers=c.attackers(sq,side).filter(a=>c.get(a).type!=='k');
        const confirmed=prior.counts[sq]>=2||last.counts[sq]>=2||
          last.counts[sq]>last.defense[sq]||last.defense[sq]>prior.defense[sq];
        if(!keeps(f)&&last.targets[sq]&&confirmed&&attackers.includes(f.from)&&
           !f.wasThreatened&&options.some(x=>keeps(x)&&x.quiet&&!x.newHangs.length))persist('V5.switch',-1,sq,'Прекращено длительное воздействие на '+sq);
      }
    }
  }
  const f=options.find(x=>x.u===played);
  const next={ahead:best>65,end:f.phaseEnd,centered:f.post.centered,hold:f.hold,balance:f.post.material,cost:-f.net,enemyShield:f.post.enemyShield,rebuffed:prev&&b.attack.count<prev.attackCount,to:f.to,attack:f.attack,attackCount:f.post.attack.count,attackers:f.post.attack.attackers,
    offer:f.offer,storm:f.storm,check:f.check,risk:f.risk,material:f.material,trade:f.trade,
    noTrade:!f.trade&&options.some(x=>x.trade),sacrifice:f.sacrifice,squeeze:f.squeeze,
    closer:dist(f.to,b.ek)<dist(f.from,b.ek),focus:f.focus,low:best<=15};
  return {options,played:f,next};
}

// Collapse redundant keys before comparing candidates. In a conflict the
// strongest reliability wins. Equal contradictory evidence is indeterminate.
function signal(events,k) {
  const a=events.filter(e=>e.axes[k]).sort((x,y)=>y.w-x.w);
  if(!a.length)return {v:0};
  const e=a[0];
  if(a.some(x=>x.w===e.w&&x.axes[k]!==e.axes[k]))return null;
  return {v:e.axes[k]*e.w,e};
}
// Conditional choice model fitted on 560 rapid games. Hold out every fifth
// game, both players together. Input order is the legal filtered MultiPV.
export const reference={
  id:'rapid-600-1299-v6',loss:-.166647,rank:-.110206,capture:1.406234,
  check:.760877,development:.524727,
  tendency:{aggr:-.050907,risk:.099736,press:.387251,simpl:-.061902,greed:.291065,stub:.295678}
};
export function expectation(features,k){
  const b=reference;
  const weights=features.map(([loss,rank,capture,check,development,x])=>
    Math.exp(loss*b.loss+rank*b.rank+capture*b.capture+check*b.check+development*b.development+x*b.tendency[k]));
  const total=sum(weights),prob=weights.map(w=>w/total);
  const mean=sum(features.map((f,j)=>prob[j]*f[5]));
  const variance=sum(features.map((f,j)=>prob[j]*(f[5]-mean)**2));
  return {mean,variance,prob};
}
export function observations(fork,i,episodes=new Map()) {
  const {options,played}=fork, rows=[];
  for(const k of AXES){
    if(k==='simpl'&&options.every(x=>x.trade))continue;
    if(k==='greed'&&options.every(x=>x.material))continue;
    if(k==='risk'&&options.every(x=>x.sacrifice))continue;
    const signals=options.map(x=>signal(x.events,k));
    if(signals.includes(null))continue;
    const values=signals.map(s=>Math.sign(s.v)), lo=Math.min(...values), hi=Math.max(...values);
    if(lo===hi||lo*hi>0)continue;
    // If every candidate contains the same event, it isn't a choice even
    // when other contextual signals have a larger weight.
    if(options[0].events.some(e=>e.axes[k]&&options.every(x=>x.events.some(y=>y.id===e.id&&y.axes[k]===e.axes[k]))))continue;
    const index=options.indexOf(played), mine=signals[index];
    const confidence=Math.min(...signals.filter(s=>s.v).map(s=>Math.abs(s.v)));
    const offer=k==='simpl'&&options.some(x=>x.simplifies&&x.offer);
    const reliability=offer?Math.min(B,confidence):confidence,span=hi-lo;
    const features=options.map((x,j)=>[x.loss,j,+!!x.m.captured,+x.check,+x.development,values[j]]);
    const {mean,variance,prob}=expectation(features,k);

    // Key the opportunity independently of the played move. Only the first
    // decision of a continuous episode contributes to a given axis.
    const names=[...new Set(signals.filter(x=>x.e).map(x=>x.e.episodes[k]))];
    const continuation=(k==='press'||k==='stub')&&names.some(n=>i-(episodes.get(k+n)??-100)<=6);
    const seen=names.some(n=>i-(episodes.get(k+n)??-100)<=2);
    for(const n of names)episodes.set(k+n,i);
    if(seen)continue;
    const w=reliability*(continuation ? .5 : 1);
    const mass=options.reduce((n,x)=>n+x.p,0);
    const maia=options.every(x=>Number.isFinite(x.p)&&x.p>=0&&x.p<=1)&&mass>.02?
      (values.reduce((s,v,j)=>s+v*options[j].p,0)/mass-mean)/span:null;
    rows.push({i,k,w,features,index,mean,variance,reliability,prob,d:(values[index]-mean)/span,maia,sign:Math.sign(mine.v),id:mine.e?.id||null,
      episode:names.join('|')+'@'+i,plus:Math.max(0,...signals.map(s=>s.v)),minus:Math.max(0,...signals.map(s=>-s.v)),hit:Math.abs(mine.v),choices:options.map((x,j)=>[x.u,values[j],signals[j].e?.id||null])});
  }
  return rows;
}

// The outcome is known for the realised line only. Never compare that hindsight
// to an unplayed alternative or feed it back into the score.
function outcomeNotes(c,trace,side,S){
  const mate=c.isCheckmate()&&c.turn()!==side;
  const own=trace.filter(x=>x.side===side&&x.f);
  const note=(x,id,axes,fact)=>{
    if(!S.marks[x.i]?.some(([k,d])=>axes[k]===d))return;
    S.events[x.i].unshift({id,axes,fact,w:0,tier:'C',outcome:true,proof:{ply:x.i,end:trace.length}});
  };
  if(mate){
    const offers=own.filter(x=>x.f.sacrifice&&x.accepted);
    if(offers.length>=2)note(offers.at(-1),'18.2',{aggr:1,stub:1},'В этой партии были приняты два предложения материала в атаке. Партия закончилась матом.');
    const trades=own.filter(x=>x.f.trade&&x.accepted&&x.f.ahead);
    if(trades.length>=2&&trades.at(-1).f.end&&endgame(snapshot(c,side)))
      note(trades.at(-1),'10.5',{simpl:1,stub:1},'После нескольких разменов при перевесе партия завершилась матом в эндшпиле.');
    const attacks=own.filter(x=>x.f.attack&&x.f.centered);
    const x=attacks.at(-1);
    if(x&&trace.length-x.i<=7&&!trace.slice(x.i+1).some(y=>y.side===side&&y.piece==='k'))
      note(x,'12.5',{risk:1,stub:1},'До мата собственный король оставался на центральном поле исходного ряда.');
  }
  for(const x of own){
    if(!x.f.material||x.capture!=='p'||x.f.balance!==1||trace.length-x.i<7)continue;
    const tail=trace.slice(x.i+1);
    if(tail.every(y=>y.balance>=1)&&tail.find(y=>y.side===side)?.f?.hold)
      note(x,'17.2',{stub:1,greed:1},'После взятия пешки материальный перевес сохранился до конца партии.');
  }
}

const empty=()=>({rows:[],events:{},marks:{}});
function signature(g){
  const a=g.analysis;
  const s=JSON.stringify([g.moves,g.color,g.source,g.result,g.resultRaw,g.termination,g.text,a.mpv,a.mp]);
  let h=0;
  for(let i=0;i<s.length;i++)h=(Math.imul(h,31)+s.charCodeAt(i))|0;
  return s.length+':'+h;
}
export function cached(g){
  if(!(g.analysis?.v>=3&&Array.isArray(g.analysis.mpv)&&Array.isArray(g.moves)))return null;
  return g.sc?.v===STYLE_V&&Array.isArray(g.sc.me?.rows)&&g.sc.key===signature(g)?g.sc:null;
}
// One pass for both colours. Gaps interrupt longitudinal evidence.
export function* scan(g){
  if(!(g.analysis?.v>=3&&Array.isArray(g.analysis.mpv)&&Array.isArray(g.moves)))return null;
  const a=g.analysis, me=g.color==='white'?'w':'b', human=['pgn','chesscom'].includes(g.source);
  const sc={v:STYLE_V,key:signature(g),me:empty(),ctl:human?empty():null};
  const positions={w:[],b:[]};
  const c=new Chess(), histories={w:[],b:[]}, episodes={w:new Map(),b:new Map()};
  let previous,balance=0;const trace=[];
  const finished=g.resultRaw!=='*'&&['w','l','d'].includes(g.result)&&
    /checkmate|stalemate|on time|timeout|мат\.|пат\.|время вышло|кончилось время/i.test([g.termination,g.text].join(' '));
  for(let i=0;i<g.moves.length;i++){
    const u=g.moves[i], side=c.turn(), S=side===me?sc.me:sc.ctl, history=histories[side];
    const m=raw(c).find(x=>uci(x)===u);
    if(!m)return null;
    balance+=(side===me?1:-1)*gain(m);
    if(previous&&m.captured&&capSquare(m)===previous.to)trace.at(-1).accepted=true;
    const entry={side,i,balance,piece:m.piece,capture:m.captured};
    trace.push(entry);
    if(S){
      // A continuing target remains one episode even when an intermediate
      // ply has no new pressure key.
      const last=history.at(-1);
      if(last)last.accepted=!!previous?.captured&&algebraic(capSquare(previous))===last.to;
      if(last)last.offerDeclined=!!previous&&!previous.captured&&!!c.get(last.to);
      const fork=inspect(c,u,a.mpv[i],{i,positions:positions[side],history,previous,finished,probs:a.mp?.[i]});
      if(fork){
        if(side===me)entry.f=fork.next;
        const active=episodes[side];
        if(last?.focus && fork.next.focus===last.focus){
          const key='presspressure:'+last.focus;
          if(active.get(key)===i-2)active.set(key,i);
        }
        const rows=observations(fork,i,active);
        for(const row of rows){
          if(i<20)row.opening=c.fen().split(' ').slice(0,4).join(' ');
          if(row.k==='simpl')row.branches=fork.options.map(x=>x.trade?{offer:x.offer,...x.afterPair}:null);
        }
        S.rows.push(...rows);
        const hits=rows.filter(x=>x.sign&&Math.sign(x.d)===x.sign);
        if(hits.length&&side===me){
          S.marks[i]=hits.map(r=>[r.k,r.sign]);
          S.events[i]=fork.played.events.filter(e=>hits.some(r=>r.sign===e.axes[r.k])).map(e=>({
            ...e,proof:{uci:u,net:fork.played.net,attackDelta:fork.played.newAttack,
              mobility:fork.played.mob,target:fork.played.focus||null,loss:fork.played.loss}
          }));
        }
        history.push(fork.next);if(history.length>4)history.shift();
      }else history.length=0;
    }
    if(i>0){
      const prevSide=side===me?sc.ctl:sc.me;
      for(const row of prevSide?.rows||[])if(row.i===i-1&&row.branches?.[row.index])
        row.followed=!!m.captured&&capSquare(m)===previous.to;
    }
    c._makeMove(m);previous=m;
    if(S){
      const mem=positions[side];
      mem.push(positionMemory(c,snapshot(c,side),side,algebraic(m.to)));
      if(mem.length>2)mem.shift();
    }
    yield i;
  }
  if(finished||c.isCheckmate())outcomeNotes(c,trace,me,sc.me);
  g.sc=sc;
  return sc;
}
export function gameStyleCounts(g){
  const hit=cached(g);if(hit)return hit;
  const it=scan(g);let r;
  do{r=it.next();}while(!r.done);
  return r.value;
}
export async function prepare(games,active=()=>true,persist=()=>{}){
  let start=performance.now();
  for(const g of games){
    if(!active())return false;
    if(cached(g))continue;
    const it=scan(g);
    for(const i of it){
      if(performance.now()-start>14){
        await new Promise(resolve=>setTimeout(resolve,0));
        if(!active())return false;
        start=performance.now();
      }
    }
    if(cached(g))persist(g);
  }
  return true;
}

const round=x=>Math.round(x*10)/10;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
function cluster(rows,field='d'){
  const r=rows.filter(x=>Number.isFinite(x[field]));
  const w=sum(r.map(x=>x.w));
  return {w,s:sum(r.map(x=>x.w*x[field])),n:r.length};
}
// Paired comparisons on the same games. Deterministic game bootstrap, no
// independent-ply assumption. Quantile is relative to observed game scores.
function compare(pairs){
  if(pairs.length<12)return null;
  let seed=41;
  const pick=()=>pairs[Math.floor(((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)*pairs.length)];
  const diffs=[];
  for(let b=0;b<400;b++){
    let left=0,right=0;
    for(let n=0;n<pairs.length;n++){
      const [a,c]=pick();left+=a.s/a.w;right+=c.s/c.w;
    }
    diffs.push((left-right)/pairs.length);
  }
  diffs.sort((a,b)=>a-b);
  const mean=sum(pairs.map(([a])=>a.s/a.w))/pairs.length;
  const rank=sum(pairs.map(([,c])=>c.s/c.w<mean?1:c.s/c.w===mean?.5:0))/pairs.length;
  const ci=[diffs[9],diffs[390]];
  return {games:pairs.length,ci,zone:rank<.25?'нижняя четверть':rank>.75?'верхняя четверть':'середина',
    direction:ci[0]>0?1:ci[1]<0?-1:0};
}
export function playerTraits(games,comparisons=true){
  const unique=new Map();
  for(const g of games){
    const sc=cached(g);
    if(sc?.me.rows.length)unique.set(JSON.stringify([g.date,g.color,g.moves]),sc);
  }
  const data=[...unique.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,sc])=>sc);
  return aggregateStyle(data,comparisons);
}
export function aggregateStyle(data,comparisons=false){
  const out={_used:data.length,_cnt:{},_detail:{},_compare:{}};
  for(const k of AXES){
    const groups=[],opp=[],maia=[],rows=[];
    for(const sc of data){
      const r=sc.me.rows.filter(x=>x.k===k);if(!r.length)continue;
      for(const row of r)rows.push(row.opening&&sc.me.player?{...row,opening:sc.me.player+'|'+row.opening}:row);
      const a=cluster(r);groups.push(a);
      if(!comparisons)continue;
      const c=cluster(sc.ctl?.rows.filter(x=>x.k===k)||[]);
      if(c.w)opp.push([a,c]);
      const m=cluster(r,'maia');
      if(m.w)maia.push([cluster(r.filter(x=>x.maia!==null)),m]);
    }
    const fit=preference(rows),w=fit.weight,d=(fit.score-5)/5;
    out._cnt[k]=rows.length;
    out._detail[k]={games:groups.length,w,d,theta:fit.theta,information:fit.information,plus:sum(rows.map(r=>r.plus)),minus:sum(rows.map(r=>r.minus)),
      hitPlus:sum(rows.map(r=>r.sign>0?r.hit:0)),hitMinus:sum(rows.map(r=>r.sign<0?r.hit:0))};
    out[k]=groups.length>=3&&fit.information>=1?round(fit.score):null;
    if(comparisons)out._compare[k]={opp:compare(opp),maia:compare(maia)};
  }
  return out;
}
export function commentInfo(sc,i,prior){
  const events=sc?.me.events?.[i]||[];
  const rows=sc?.me.rows.filter(r=>r.i===i&&r.sign)||[];
  for(const e of events.slice().sort((a,b)=>Number(!!b.outcome)-Number(!!a.outcome)||b.w-a.w)){
    const eligible=rows.filter(r=>(r.id===e.id||e.outcome&&e.axes[r.k]===r.sign)&&Number.isFinite(prior?.[r.k])&&Math.abs(prior[r.k]-5)>1);
    if(!eligible.length)continue;
    const kinds=eligible.map(r=>Math.sign(prior[r.k]-5)===r.sign);
    if(kinds.some(v=>v!==kinds[0]))continue;
    return {kind:kinds[0]?'characteristic':'anomaly',fact:e.fact,id:e.id,
      axes:eligible.map(r=>({k:r.k,sign:r.sign,prior:prior[r.k]}))};
  }
  return null;
}
export function comment(sc,i,prior){
  const c=commentInfo(sc,i,prior);
  return c?(c.kind==='characteristic'?'Характерный ход. ':'Необычный ход для твоего профиля. ')+c.fact:'';
}
