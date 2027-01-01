import {Chess} from './vendor/chess.js';
import {describe,components} from './style-features.js?v=9';
import {habitLabels} from './style-behavior.js?v=8.7';
import {metric9,riskLabels,axes9} from './style-v9.js?v=9';
import {candidates9,panel9,uci9} from './style-risk9.js?v=9';
import {behaviorRef} from './style-bot-reference.js?v=9.1';

export const botLabels={...components,...riskLabels,...habitLabels};
const habitKeys=Object.keys(habitLabels);
const families=[...Object.values(axes9).map(([, ...keys])=>keys),habitKeys];
const keys=families.flat();
const schema='last-plan.bot-style.v9.1';
const finite=Number.isFinite;
export function exportBot9(player,behavior){
  const preferences={};
  for(const key of keys){
    let m=player.metrics[key];
    if(habitKeys.includes(key)){
      const row=behavior.metrics[key];
      m=metric9({...row,delta:row?.rate},behaviorRef[key]);
    }
    const {z,weight,n,games,same}=m;
    // Without positive replication, retain the measurement only for diagnostics.
    const active=finite(z)&&same===true&&games>=10&&n>=15;
    const value=active?Math.tanh(z)*((key in riskLabels) ? .25 : 1):null;
    preferences[key]={value,weight,n,games,same};
  }
  return {schema,experimental:true,games:player.games,reference:player.reference,preferences};
}
export function report91(base){
  const bots=Object.fromEntries(Object.entries(base.style9.players).map(([name,p])=>
    [name,exportBot9(p,base.profile87.players[name])]));
  return {...base,detector:'STYLE_V9.1',schema:'last-plan.position.v9.1',bots};
}
export function readBot9(data){
  if(data?.schema!==schema||!data.preferences||!Number.isInteger(data.games)||data.games<0)
    throw Error('Неверный профиль V9.1');
  for(const k of keys){
    const t=data.preferences[k];
    if(!t||!Number.isInteger(t.n)||!Number.isInteger(t.games)||t.games<0||t.games>data.games||t.n<t.games||
      !finite(t.weight)||t.weight<0||t.weight>1||t.value!==null&&
      (!finite(t.value)||Math.abs(t.value)>((k in riskLabels) ? .25 : 1)||t.games<10||t.n<15||t.same!==true))
      throw Error('Неверное предпочтение · '+k);
  }
  return data;
}
// Replay the actual history. Never use a future move, game result or player identity.
export function prepare9(history,root){
  if(history.length<20||!Array.isArray(root?.mpv)||root.mpv.length<2)return [];
  const depths=root.depths??root.mpv.map(()=>root.depth);
  if(depths.length!==root.mpv.length||!depths.every(x=>Number.isInteger(x)&&x>=12&&x===depths[0]))return [];
  const c=new Chess();let prev,last,goals=[];
  for(const [i,u] of history.entries()){
    const m=c._moves().find(m=>uci9(m)===u);
    if(!m)throw Error('Нелегальная история · '+(i+1));
    c._makeMove(m);
    if(i===history.length-2){last=m;goals=describe(c)[c.turn()].weakSquares;}
    prev=m;
  }
  const legal=c._moves(),anchor=root.mpv.find(([u])=>legal.some(m=>uci9(m)===u&&!(prev.captured&&m.captured&&prev.to===m.to)));
  if(!anchor)return [];
  const moves=panel9(c,legal,prev,root,anchor[0]);
  if(!moves.length)return [];
  const board=describe(c),files=board.w.files|board.b.files;
  const options=candidates9(c,legal,moves,goals);
  for(const [i,m] of moves.entries()){
    const file=m.to&7;
    Object.assign(options[i].flags,{
      minors:'nb'.includes(m.piece)?m.piece==='n':null,again:m.from===last.to,
      captures:!!m.captured,wing:file<3||file>=5?file>=5:null,queen:m.piece==='q',
      queenSwap:m.piece==='q'&&m.captured==='q',rooks:m.piece==='r'&&!(files&(1<<file)),
      king:board.w.heavy+board.b.heavy<=26?m.piece==='k':null
    });
  }
  return options;
}
// Reweight just the probability mass of close moves. Missing moves and zeros stay fixed.
export function apply9(profile,options,prior,strength=.35){
  readBot9(profile);
  if(!finite(strength)||strength<0||strength>1||Object.values(prior).some(x=>!finite(x)||x<0)||
    Math.abs(Object.values(prior).reduce((a,b)=>a+b,0)-1)>1e-6)throw Error('Проверь вероятности и силу стиля');
  const pool=options.filter(x=>prior[x.uci]>0),out={...prior};
  if(pool.length<2||!strength)return out;
  const scores=pool.map(()=>0);
  for(const family of families){
    const parts=[];
    for(const key of family){
      const v=profile.preferences[key].value;
      if(!v)continue;
      const values=pool.map(x=>x.flags[key]);
      if(!values.includes(true)||!values.includes(false))continue;
      const center=values.filter(x=>x===true).length/values.filter(x=>x!=null).length;
      parts.push(values.map(x=>x==null?0:v*(+x-center)));
    }
    for(const part of parts)part.forEach((v,i)=>scores[i]+=v/parts.length);
  }
  if(scores.every(x=>x===scores[0]))return out;
  const mass=pool.reduce((a,x)=>a+prior[x.uci],0);
  const weights=pool.map((x,i)=>prior[x.uci]*Math.exp(strength*Math.max(-.55,Math.min(.55,scores[i]))));
  const sum=weights.reduce((a,b)=>a+b,0);
  pool.forEach((x,i)=>out[x.uci]=mass*weights[i]/sum);
  return out;
}

// A small, transient lab sample. Only positions already analysed by the user.
export function preview9(base,games,pilot){
  const tasks=new Map((pilot?.tasks||[]).filter(t=>t.sample==='random'&&t.result&&!t.result.pending).map(t=>[t.game,t]));
  const examples=[];
  for(const g of base.games){
    const raw=games[g.sourceIndex],t=tasks.get(g.lichess?.id);
    if(!t&&!raw.roots?.length)continue;
    for(let i=20;i<raw.moves.length;i++){
      if(!g.sides.some(s=>s.j===i%2))continue;
      const root=t?.i===i?t.result:raw.roots?.[i];
      if(!root?.mpv?.length)continue;
      const options=prepare9(raw.moves.slice(0,i),root);
      if(options.length<2)continue;
      examples.push({game:g.sourceIndex+1,ply:i+1,options});
      break;
    }
    if(examples.length>=8)break;
  }
  return examples;
}
