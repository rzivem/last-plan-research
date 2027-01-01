import {Chess} from './vendor/chess.js';
import {exchangeAfter} from './style-v6.js?v=8.4';
import {describe,context,features,featureKeys} from './style-features.js?v=9';
import {readPilot} from './style-pilot.js?v=8.10';

const sq=z=>'abcdefgh'[z&7]+(8-(z>>4));
export const uci9=m=>sq(m.from)+sq(m.to)+(m.promotion||'');
export const riskKeys=['exposure','pawnCost','pieceCost','replies'];
export const pvKeys=[...riskKeys,'trade','offer','transition','gain'];
const cut=[.4,1,1,2/12,1,1,1,1,1,2/6,1/4,1,1,1,2/12,1/5,1/2,1/5,1,1,1,1,1,1];
// A count of distinct forcing replies, not the cost of a future mistake.
function forcing(c,replies){
  if(c.inCheck())return null;
  let n=0;
  for(const r of replies){
    c._makeMove(r);
    try{
      if(!r.captured&&!c.inCheck()&&!r.promotion)continue;
      const v=exchangeAfter(c,r);
      if(v===null)return null;
      if(v>=0)n++;
    }finally{c._undoMove();}
  }
  return n;
}
export function candidates9(c,legal,moves,previous=[]){
  const a=describe(c),ctx=context(a,c.turn(),legal,previous);
  const out=moves.map(m=>{
    c._makeMove(m);
    try{
      const replies=c._moves(),net=exchangeAfter(c,m,replies),b=describe(c);
      const values=features(c,a,b,m,ctx,net);
      const flags=Object.fromEntries(featureKeys.map((k,i)=>[k,values[i]==null?null:values[i]>=cut[i]]));
      const safe=net==null?null:net>=0?false:null;
      flags.pawnCost=m.piece==='p'&&!m.captured&&!m.promotion&&net===-1?true:safe;
      flags.pieceCost='nbrq'.includes(m.piece)&&net!=null&&net<0?true:safe;
      return {uci:uci9(m),flags,count:forcing(c,replies)};
    }finally{c._undoMove();}
  });
  const min=Math.min(...out.map(x=>x.count??Infinity));
  for(const x of out)x.flags.replies=x.count==null?null:x.count>=min+2?true:x.count===min?false:null;
  return out;
}
export function contrasts9(options,played){
  const result={},chosen=options.find(x=>x.uci===played);
  if(!chosen)return result;
  for(const k of pvKeys){
    if(chosen.flags[k]==null)continue;
    const valid=options.filter(x=>x.flags[k]!=null),positive=valid.filter(x=>x.flags[k]).length;
    if(positive&&positive<valid.length)result[k]=+chosen.flags[k]-positive/valid.length;
  }
  return result;
}
const win=cp=>100/(1+Math.exp(-.00368208*cp));
export function panel9(c,legal,prev,root,played){
  const mpv=root?.mpv;
  if(!Array.isArray(mpv)||mpv.length<2||c.inCheck()||c.isDraw())return [];
  const top=win(mpv[0][1]),seen=new Set(),moves=[];
  if(top<=10||top>=90)return [];
  for(const [i,[u,v]] of mpv.entries()){
    const m=legal.find(x=>uci9(x)===u);
    if(!m||seen.has(u)||!Number.isFinite(v)||(i&&v>mpv[i-1][1]))return [];
    seen.add(u);
    if(top-win(v)<=5&&!(prev?.captured&&m.captured&&m.to===prev.to))moves.push(m);
  }
  return moves.length>=2&&moves.some(m=>uci9(m)===played)?moves:[];
}
export async function collect9(base,games,pilot,active=()=>true,status=()=>{},observe=null){
  const tasks=new Map(),rows=new Map(),audit={matched:0,panels:0,low:0,skipped:0};
  if(pilot){
    const plan=await readPilot(pilot,()=>{},active);
    if(!plan)return null;
    for(const t of plan.tasks)if(t.sample==='random'&&t.result&&!t.result.pending)tasks.set(t.game,t);
  }
  for(const [idx,g] of base.games.entries()){
    if(idx%(observe?2:12)===0){
      status('V9 · выбор и контригра · '+idx+' / '+base.games.length);
      await new Promise(resolve=>setTimeout(resolve,0));
      if(!active())return null;
    }
    const raw=games[g.sourceIndex],t=tasks.get(g.lichess?.id);
    const bins={};
    for(const s of g.sides){
      const name=g.players[s.j].name.trim().toLowerCase();
      if(!rows.has(name))rows.set(name,[]);
      bins[s.j]={date:g.date,band:g.lichess?.id?'l'+Math.floor(g.players[s.j].rating/100):'other',metrics:{}};
      rows.get(name).push(bins[s.j]);
    }
    if(!t&&!raw.roots?.some(x=>x?.mpv?.length>1))continue;
    if(t&&(!bins[t.j]||t.player.trim().toLowerCase()!==g.players[t.j].name.trim().toLowerCase()||
      raw.moves[t.i]!==t.played))throw Error('Не совпала партия №6 · '+t.game);
    const c=new Chess();let prev;
    for(const [i,u] of raw.moves.entries()){
      const legal=c._moves(),m=legal.find(x=>uci9(x)===u);
      if(!m)throw Error('Нелегальный ход V9 · '+(i+1));
      const fromPilot=t?.i===i,root=fromPilot?t.result:raw.roots?.[i];
      if(fromPilot){
        if(t.fen!==c.fen())throw Error('Не совпала позиция №6 · '+t.game);
        audit.matched++;
      }
      const bin=bins[i%2];
      if(i>=20&&bin&&root?.mpv?.length>1){
        const depths=root.depths??root.mpv.map(()=>root.depth);
        if(depths.length!==root.mpv.length||!depths.every(d=>Number.isInteger(d)&&d>=12&&d===depths[0]))audit.low++;
        else{
          const moves=panel9(c,legal,prev,root,u);
          if(moves.length){
            audit.panels++;
            const options=candidates9(c,legal,moves),signals=contrasts9(options,u);
            if(observe)observe({c,i,options,u,bin,root,fromPilot});
            for(const [k,v] of Object.entries(signals))(bin.metrics[k]??=[]).push(v);
          }else audit.skipped++;
        }
      }
      c._makeMove(m);prev=m;
      if(t&&i===t.i&&!raw.roots?.length)break;
    }
  }
  if(pilot&&!audit.matched)throw Error('Нет совпадений со случайной частью №6.');
  return {rows,audit};
}
