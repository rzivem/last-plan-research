// STYLE_V8.1. All board indices are 0x88. Geometry is descriptive, not a
// claim that an attack is legal, that a player intended it, or that it wins.
import {Chess} from './vendor/chess.js';
import {position} from './style-position.js?v=7';
import {see,VAL} from './style-v6.js?v=6';

export const components={
  force:'Атака · подвод сил к королю', storm:'Атака · пешечный штурм',
  lines:'Атака · вскрытие линий у короля',
  mobility:'Активность · мобильность фигур', invasion:'Активность · защищённое вторжение',
  release:'Активность · ход малоподвижной фигурой',
  breaks:'Динамика · пешечные подрывы', files:'Динамика · открытие вертикалей',
  tension:'Динамика · новые контакты пешек',
  ground:'Пространство · контроль чужой половины', foothold:'Пространство · пешечный контроль',
  advance:'Пространство · продвижение пешек',
  weak:'Давление · атака слабых целей', bind:'Давление · сохранение атаки на цель',
  restrict:'Давление · ограничение фигур',
  guard:'Защита · снятие атак у короля', cover:'Защита · устранение перевеса атакующих',
  exposure:'Риск · открытость короля', concession:'Риск · уступка по SEE',
  trade:'Упрощение · равноценное взятие', offer:'Упрощение · предложение размена',
  transition:'Упрощение · переход в эндшпиль', gain:'Материал · выигрыш по SEE'
};
export const featureKeys=Object.keys(components);
export const choiceOnly=['exposure','concession','trade','offer','transition','gain'];
const limit=featureKeys.indexOf(choiceOnly[0]);
const other=s=>s==='w'?'b':'w';
const square=i=>'abcdefgh'[i&7]+(8-(i>>4));
const uci=m=>square(m.from)+square(m.to)+(m.promotion||'');
const relative=(i,s)=>s==='w'?7-(i>>4):i>>4;
const nearFile=(a,b)=>Math.abs((a&7)-(b&7))<=1;
const clamp=x=>Math.max(-1,Math.min(1,x));
const win=cp=>100/(1+Math.exp(-.00368208*cp));
const heavy=p=>p.w.heavy+p.b.heavy;
const attack=a=>a.zone+2*a.attackers;
const phaseBin=()=>featureKeys.map(()=>({own:[0,0],choice:[0,0]}));
function add(pair,x){pair[0]+=x;pair[1]++;}
function cp(e){
  if(Number.isFinite(e?.eval))return e.eval;
  return e?.mate?Math.sign(e.mate)*10000:null;
}
// Root scores are mover-relative. Lichess scores follow moves, White POV.
export function quality(g,i,u){
  const root=g.roots?.[i],lines=root?.mpv;
  if(lines?.length){
    const best=win(lines[0][1]),played=lines.find(v=>v[0]===u);
    if(best<=10||best>=90)return 'decided';
    if(played)return best-win(played[1])>5?'loss':'verified';
    if(best-win(lines.at(-1)[1])>5)return 'loss';
  }
  const scores=g.lichess?.evaluations;
  const before=i?cp(scores?.[i-1]):null,after=cp(scores?.[i]);
  if(before!==null&&Math.abs(win(before)-50)>=40)return 'decided';
  if(before===null||after===null)return 'unknown';
  return (win(before)-win(after))*(i%2?-1:1)>5?'loss':'verified';
}
function describe(c){
  const b=position(c);
  for(const s of ['w','b']){
    const a=b[s],op=b[other(s)];
    a.levers=0;a.pieces=[];a.weakSquares=[];
    for(const z of a.units){
      const t=c._board[z].type;
      if(t==='p')a.levers+=op.pawn[z];
      else if(t!=='k')a.pieces.push(z);
      if(t!=='k'&&op.map[z]>a.map[z])a.weakSquares.push(z);
    }
  }
  return b;
}
function countFiles(mask,king){
  let n=0;
  for(let f=0;f<8;f++)if(nearFile(f,king)&&!(mask&(1<<f)))n++;
  return n;
}
function features(c,pre,post,m,context,net){
  const s=m.color,a=pre[s],b=post[s],x=pre[other(s)],y=post[other(s)];
  const pawn=m.piece==='p',piece=!pawn&&m.piece!=='k';
  const push=pawn&&!m.captured,rank=relative(m.to,s);
  const targetFile=nearFile(m.to,x.king),inZone=rank>=4&&targetFile;
  const storm=push&&inZone&&relative(x.king,s)>=6;
  const invade=piece&&relative(m.from,s)<4&&rank>=4&&b.map[m.to]>0&&!y.pawn[m.to];
  const contacts=b.levers-a.levers;
  const offered=net!==null&&piece&&!m.captured&&y.units.some(z=>z!==y.king&&
    VAL[c._board[z].type]===VAL[m.piece]&&c.attackers(square(m.to),other(s)).includes(square(z))&&
    c.attackers(square(z),s).includes(square(m.to)))&&b.map[m.to]>0;
  const weak=x.weakSquares.filter(z=>z!==m.to);
  const atRisk=a.weakSquares.filter(z=>z!==m.from);
  if(a.weakSquares.includes(m.from))atRisk.push(m.to);
  return [
    clamp((attack(b)-attack(a))/5),+storm,
    countFiles(b.files|y.files,x.king)-countFiles(a.files|x.files,x.king),
    clamp((b.reach-a.reach)/12),+invade,
    context.low.size?+(piece&&context.low.has(m.from)&&!m.captured&&b.map[m.to]>=y.map[m.to]):null,
    +(pawn&&(m.captured==='p'||y.pawn[m.to]>0)&&!m.promotion),b.open-a.open,Math.max(0,contacts),
    clamp((b.space-a.space)/6),clamp((b.supported-a.supported)/4),+(push&&rank>=3),
    y.weakSquares.length-weak.length,
    context.goals.length?context.goals.filter(z=>z===m.to||b.map[z]>0).length/context.goals.length:null,
    m.captured?null:clamp((x.reach-y.reach)/12),
    attack(x)>0&&!m.captured?clamp((attack(x)-attack(y))/5):null,
    atRisk.length?atRisk.filter(z=>!b.weakSquares.includes(z)).length/atRisk.length:null,
    clamp((attack(y)-attack(x)+a.shield-b.shield)/5),
    net===null?null:+(net<0),
    net===null?null:+(!!m.captured&&m.captured!=='p'&&piece&&Math.abs(VAL[m.piece]-VAL[m.captured])<=1&&Math.abs(net)<=1),
    net===null&&piece&&!m.captured?null:+offered,+(heavy(pre)>26&&heavy(post)<=26),net===null?null:+(!!m.captured&&net>=1)
  ];
}
function context(pre,s,legal,previous){
  const n=new Map();
  for(const m of legal)if('nbrq'.includes(m.piece))n.set(m.from,(n.get(m.from)||0)+1);
  return {low:new Set([...n].filter(([,v])=>v<=2).map(([z])=>z)),
    goals:previous.filter(z=>pre[other(s)].units.includes(z)&&pre[s].map[z]>0)};
}
function habits(o,m,b,c){
  if(m.piece==='p'&&!m.captured){o.pawns++;if([0,1,6,7].includes(m.to&7))o.flank++;}
  if(m.flags&96)o.castle=true;
  const rank=relative(m.to,m.color);
  if(m.piece==='b'&&rank===1&&[1,6].includes(m.to&7)&&b[m.color].units.some(z=>
    c._board[z].type==='p'&&(z&7)===(m.to&7)&&relative(z,m.color)>1))o.fianchetto=true;
  o.moves++;
}
export function measure81(g,observe,hooks){
  const c=new Chess(),out=[0,1].map(j=>({j,decisions:0,
    opening:{moves:0,pawns:0,flank:0,castle:false,fianchetto:false},
    audit:{forced:0,recapture:0,decided:0,loss:0,unknown:0,verified:0,compared:0},
    phases:[phaseBin(),phaseBin(),phaseBin()]}));
  let pre=describe(c),prev;
  const memory=[[],[]];
  for(const [i,u] of g.moves.entries()){
    const legal=c._moves(),m=legal.find(t=>uci(t)===u);
    if(!m)throw Error('Нелегальный ход V8.1 · '+(i+1));
    const j=i%2,t=out[j],s=m.color,phase=i<20?0:heavy(pre)<=26?2:1,bin=t.phases[phase];
    const recap=x=>!!(x.captured&&prev?.captured&&x.to===prev.to);
    const reason=!g.targets.includes(j)?null:legal.length<2||c.inCheck()||c.isDrawByFiftyMoves()||
      c.isInsufficientMaterial()?'forced':recap(m)?'recapture':quality(g,i,u);
    if(reason)t.audit[reason]++;
    const can=reason==='verified'||reason==='unknown';
    const ctx=can?context(pre,s,legal,memory[j]):null;
    const lines=g.roots?.[i]?.mpv||[];
    const options=can&&lines.length>1?lines.filter(v=>win(lines[0][1])-win(v[1])<=5)
      .map(([move])=>legal.find(x=>uci(x)===move)).filter(x=>x&&!recap(x)):[];
    const contrast=options.length>=2&&options.includes(m);
    const fen=contrast?c.fen():null;
    function evaluate(x,commit){
      const net=contrast?see(fen,uci(x)):null;
      c._makeMove(x);
      const post=describe(c);
      const values=can?features(c,pre,post,x,ctx,net):null;
      if(!commit)c._undoMove();
      return {values,post};
    }
    const others=contrast?options.filter(x=>x!==m).map(x=>evaluate(x,false).values):[];
    if(hooks?.before&&phase&&reason==='verified'){
      hooks.before({c,j,i,m,pre,legal,recap,options:contrast?options:[],ctx,describe,features});
    }
    const {values,post}=evaluate(m,true);
    if(phase&&hooks?.after)hooks.after({i,j,m,reason,phase,pre,post,values});
    if(typeof observe==="function"&&phase>0&&reason==="verified")observe({j,i,phase,pre,legal,values});
    if(i<20)habits(t.opening,m,post,c);
    if(can){
      t.decisions++;
      if(contrast)t.audit.compared++;
      for(let k=0;k<values.length;k++){
        const v=values[k];if(!Number.isFinite(v))continue;
        if(k<limit)add(bin[k].own,v);
        if(!contrast)continue;
        const alt=others.map(q=>q[k]).filter(Number.isFinite);
        if(alt.some(x=>x!==v))add(bin[k].choice,v-alt.reduce((a,b)=>a+b,0)/alt.length);
      }
    }
    memory[j]=post[other(s)].weakSquares;
    pre=post;prev=m;
  }
  return g.targets.map(j=>{
    const t=out[j];
    for(const bin of t.phases)for(const axis of bin)for(const p of Object.values(axis))
      p[0]=p[1]?p[0]/p[1]:null;
    return t;
  });
}

import {analyze8} from './style-v8.js?v=8.1';
export function report81(measured,games){
  const result=analyze8(measured,games,featureKeys);
  result.schema='last-plan.position.v8.1';
  result.detector='STYLE_V8.1';
  result.method={...result.method,choiceOnly,lossLimitPP:5,comparableWindowPP:5,
    beforeWinRange:[10,90],unknown:'descriptive only',contrast:'played minus mean of other comparable moves'};
  const audit={};
  for(const g of result.games)for(const side of g.sides)
    for(const [k,v] of Object.entries(side.audit))audit[k]=(audit[k]||0)+v;
  result.summary.audit=audit;
  return result;
}
// Numeric sparse columns. Phase order and feature order are declared above the games.
export function compact81(report){
  const pack=phase=>{
    const v=[];
    phase.forEach(({own,choice},k)=>{
      if(own[1]||choice[1])v.push(k,own[1],own[1]?+own[0].toFixed(7):null,choice[1],choice[1]?+choice[0].toFixed(7):null);
    });
    return v;
  };
  return {...report,encoding:{phases:'flat tuples per phase, omitted indices have no observations',
    tuple:['axisIndex','ownCount','ownMean','choiceCount','choiceMean'],decimals:7},
    games:report.games.map(g=>({...g,sides:g.sides.map(s=>({...s,phases:s.phases.map(pack)}))}))};
}
export {describe,context,features};
