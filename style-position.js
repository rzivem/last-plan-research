// V7 research. No worker, network or engine dependency. The 0x88 board and
// raw legal moves come from the same pinned chess.js adapter as STYLE_V6.
import {Chess} from './vendor/chess.js';
import {see,VAL} from './style-v6.js?v=6';

export const labels={aggr:'Агрессия',risk:'Риск',press:'Давление',activity:'Активность',
  dynamic:'Динамичность',simpl:'Упрощение',material:'Материализм',
  stub:'Упорство',space:'Пространство',prevent:'Профилактика'};
export const keys=Object.keys(labels);
const dirs={n:[-33,-31,-18,-14,14,18,31,33],b:[-17,-15,15,17],r:[-16,-1,1,16],
  k:[-17,-16,-15,-1,1,15,16,17],w:[-17,-15],black:[15,17]};
dirs.q=dirs.k;
const square=s=>'abcdefgh'[s&7]+(8-(s>>4));
const uci=m=>square(m.from)+square(m.to)+(m.promotion||'');
const other=s=>s==='w'?'b':'w';
const count=x=>x.toString(2).split('1').length-1;
const chance=cp=>100/(1+Math.exp(-.00368208*Math.max(-1000,Math.min(1000,cp))));
const side=()=>({map:new Uint8Array(128),pawn:new Uint8Array(128),units:[],king:0,
  reach:0,advanced:0,shield:0,zone:0,attackers:0,pressure:0,targets:0,loose:0,space:0,
  supported:0,contacts:0,center:0,heavy:0,files:0,active:0,open:0,material:0});

// Geometric control includes pinned pieces. It is never treated as proof
// of a legal capture, which is checked separately by the exchange tree.
export function position(c){
  const board=c._board,b={w:side(),b:side()};
  for(let i=0;i<120;i++){
    const p=board[i];if(!p)continue;
    const a=b[p.color];a.units.push(i);
    if(p.type==='k')a.king=i;
    else if(p.type==='p')a.files|=1<<(i&7);
    else a.heavy+=VAL[p.type];
    a.material+=VAL[p.type];
  }
  for(const s of ['w','b']){
    const a=b[s],op=b[other(s)];
    a.open=8-count(a.files|op.files);
    for(const i of a.units){
      const t=board[i].type,pawn=t==='p',ray='brq'.includes(t);
      const rank=s==='w'?7-(i>>4):i>>4;
      if(pawn){
        a.advanced+=Math.max(0,rank-2);
        if(Math.abs((i&7)-(a.king&7))<=1&&(i>>4)-(a.king>>4)===(s==='w'?-1:1))a.shield++;
      }
      let reach=0,near=false;
      for(const d of dirs[pawn?(s==='w'?'w':'black'):t]){
        for(let j=i+d;!(j&136);j+=d){
          const q=board[j];a.map[j]++;
          if(pawn)a.pawn[j]++;
          if(t!=='k'&&Math.abs((j&7)-(op.king&7))<=1&&Math.abs((j>>4)-(op.king>>4))<=1){
            near=true;a.zone++;
          }
          if(!pawn&&t!=='k'&&q?.color!==s)reach++;
          if(q||!ray)break;
        }
      }
      if(near)a.attackers++;
      a.reach+=reach;
      if(reach>=4)a.active++;
    }
  }
  for(const s of ['w','b']){
    const a=b[s],op=b[other(s)];
    for(const i of op.units){
      if(i===op.king||!a.map[i])continue;
      a.contacts++;
      if(a.map[i]>=op.map[i])a.pressure++;
      if(a.map[i]>op.map[i])op.loose++;
      if(a.map[i]>=2||a.map[i]>op.map[i])a.targets++;
    }
    for(let i=0;i<120;i++){
      if(i&136)continue;
      const r=s==='w'?7-(i>>4):i>>4;
      if(r>=4&&a.map[i]>op.map[i])a.space++;
      if(r>=3&&a.pawn[i]&&!op.pawn[i])a.supported++;
      if(r>=3&&r<=4&&(i&7)>=2&&(i&7)<=5&&a.map[i])a.center++;
    }
  }
  return b;
}
const attack=a=>a.zone+2*a.attackers;
const activity=a=>a.reach+2*a.active;
const pressure=a=>a.pressure+a.targets;
const territory=a=>a.supported+a.advanced+.25*a.space;
const danger=(a,o)=>attack(o)-a.shield;
const clamp=x=>Math.max(-1,Math.min(1,x));
function features(pre,post,m,last,net,recap){
  const s=m.color,a=pre[s],b=post[s],x=pre[other(s)],y=post[other(s)];
  const lostShield=b.shield<a.shield;
  const exposure=danger(b,y)-danger(a,x);
  const queen=m.captured==='q';
  const trade=m.captured&&'nbrq'.includes(m.captured)&&Math.abs(VAL[m.piece]-VAL[m.captured])<=1&&net!==null&&Math.abs(net)<=1;
  let kept=0,available=0;
  if(last)for(const i of x.units){
    if(i===x.king||!last[i]||!a.map[i]||m.to===i)continue;
    available++;if(b.map[i])kept++;
  }
  const centerBreak=m.piece==='p'&&(m.to&7)>=2&&(m.to&7)<=5&&
    (x.pawn[m.to]||m.captured||b.open>a.open);
  return [
    clamp((attack(b)-attack(a))/4),
    net===null||net<0?null:clamp(exposure/4+(lostShield&&m.piece==='p' ? .25 : 0)),
    clamp((pressure(b)-pressure(a))/3+(activity(x)-activity(y))/24),
    clamp((activity(b)-activity(a))/10),
    clamp(.5*(b.open-a.open)+.25*(b.contacts+y.contacts-a.contacts-x.contacts)+(centerBreak ? .5 : 0)),
    recap||net===null?null:trade?(queen?1:.6):0,
    recap||net===null?null:m.captured&&net>=1?1:0,
    available?2*kept/available-1:null,
    clamp((territory(b)-territory(a))/5),
    !m.captured&&attack(x)>=2?clamp((attack(x)-attack(y))/4):null
  ];
}
function state(b,s){
  const a=b[s],o=b[other(s)];
  return [attack(a),danger(a,o),pressure(a),activity(a),a.open+a.contacts+o.contacts,
    a.heavy+o.heavy,a.material-o.material,a.targets,territory(a),attack(o)];
}
const blank=()=>({n:0,sum:0});
function add(bin,x){if(Number.isFinite(x)){bin.n++;bin.sum+=x;}}
const bin=()=>keys.map(()=>({state:blank(),own:blank(),reply:blank(),choice:blank()}));
const mean=b=>b.n?b.sum/b.n:null;
function compact(bins){
  return bins.map(phase=>phase.map(axis=>Object.fromEntries(Object.entries(axis).map(([k,b])=>[k,[mean(b),b.n]]))));
}
export function measure(g){
  const c=new Chess(),out=[0,1].map(j=>({j,phases:[bin(),bin(),bin()],
    opening:{moves:0,flank:0,pawns:0,castle:false,fianchetto:false},decisions:0})),memory=[null,null];
  let pre=position(c),previous;
  for(const [i,u] of g.moves.entries()){
    const moves=c._moves(),m=moves.find(t=>uci(t)===u);
    if(!m)throw Error('Нелегальный ход '+(i+1));
    const j=i%2,s=m.color,t=out[j],phase=i<20?0:pre.w.heavy+pre.b.heavy<=26?2:1;
    const target=g.targets.includes(j),can=target&&!c.inCheck()&&moves.length>1&&!c.isDrawByFiftyMoves()&&!c.isInsufficientMaterial();
    const reply=state(pre,other(s));
    const captureBack=x=>!!(x.captured&&previous?.captured&&x.to===previous.to);
    const lines=g.roots?.[i]?.mpv||[],best=chance(lines[0]?.[1]);
    const options=can&&best>10&&best<90?lines.filter(([,cp])=>best-chance(cp)<=5).map(([v])=>moves.find(x=>uci(x)===v)).filter(x=>x&&!captureBack(x)):[];
    const fen=can?c.fen():null;
    const evaluate=x=>{
      const net=see(fen,uci(x));
      c._makeMove(x);
      const after=position(c);
      c._undoMove();
      return features(pre,after,x,memory[j],net,captureBack(x));
    };
    const contrasts=options.length>=2&&options.includes(m)?options.map(evaluate):[];
    const net=can&&!contrasts.length&&m.captured?see(fen,u):0;
    c._makeMove(m);
    const post=position(c),after=state(post,s),op=state(post,other(s));
    if(i<20){
      const o=t.opening;o.moves++;
      if(m.piece==='p'&&!m.captured){o.pawns++;if([0,1,6,7].includes(m.to&7))o.flank++;}
      if(m.flags&96)o.castle=true;
      if(m.piece==='b'&&[1,6].includes(m.to&7)&&(m.to>>4)===(j?1:6)){
        const pawn=post[s].units.some(z=>(z&7)===(m.to&7)&&c._board[z].type==='p'&&
          (j?(z>>4)>1:(z>>4)<6));
        if(pawn)o.fianchetto=true;
      }
    }
    if(can){
      t.decisions++;
      const f=contrasts.length?contrasts[options.indexOf(m)]:features(pre,post,m,memory[j],net,captureBack(m));
      for(const [k,b] of t.phases[phase].entries()){
        add(b.state,after[k]);
        // Risk, material preference and simplification require an engine-backed choice.
        if(![1,5,6].includes(k))add(b.own,f[k]);
        if(contrasts.length&&f[k]!==null){
          const v=contrasts.map(a=>a[k]).filter(Number.isFinite);
          if(v.length>=2&&Math.max(...v)>Math.min(...v))
            add(b.choice,f[k]-v.reduce((a,x)=>a+x,0)/v.length);
        }
      }
    }
    for(const [k,b] of out[1-j].phases[phase].entries())add(b.reply,op[k]-reply[k]);
    const goals=new Uint8Array(128),a=post[s],o=post[other(s)];
    for(const z of o.units)if(z!==o.king&&a.map[z]&&(a.map[z]>=2||a.map[z]>o.map[z]))goals[z]=1;
    memory[j]=goals;previous=m;pre=post;
  }
  return g.targets.map(j=>({...out[j],phases:compact(out[j].phases)}));
}
