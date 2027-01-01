import {pawn810,concession810} from './style-risk810.js?v=8.10';
import {Chess} from './vendor/chess.js';
import {position} from './style-position.js?v=7';
import {exchangeAfter,VAL} from './style-v6.js?v=8.4';
import {readPilot,collectSources} from './style-pilot.js?v=8.10';
import {stability,adjust} from './style-diagnostics.js?v=8.3';

export const labels89={
  risk:'Уступка по SEE ходом фигуры', exposure:'Открытие своего короля',
  material:'Взятие с прибылью по SEE', exchange:'Равноценное взятие фигур',
  attack:'Усиление атаки у короля', tension:'Снятие пешечного контакта'
};
export const labels810={...labels89,pawn:'Продвижение пешки с SEE −1'};
export const analyze810=(data,progress,active,sources)=>analyze89(data,progress,active,sources,'8.10');
const square=i=>'abcdefgh'[i&7]+(8-(i>>4));
const win=cp=>100/(1+Math.exp(-.00368208*cp));
const pressure=a=>a.zone+2*a.attackers;
const contacts=(c,b,s,o)=>b[s].units.reduce((n,z)=>n+(c._board[z].type==='p'?b[o].pawn[z]:0),0);


// Only pre-move geometry and the candidate move. Preserve unknown SEE.
export function alternatives89(fen){
  const c=new Chess(fen),s=c.turn(),o=s==='w'?'b':'w',a=position(c);
  const before=contacts(c,a,s,o);
  return c._moves().map(m=>{
    const u=square(m.from)+square(m.to)+(m.promotion||'');
    c._makeMove(m);
    try{
      const b=position(c),capture=!!m.captured,piece='nbrq'.includes(m.piece);
      const attacked=c.isAttacked(square(m.to),o);
      const net=attacked||(m.flags&4)?exchangeAfter(c,m):(VAL[m.captured]||0);
      const near=Math.abs((m.to&7)-(b[o].king&7))<=1&&Math.abs((m.to>>4)-(b[o].king>>4))<=2;
      const delta=pressure(b[s])-pressure(a[s]);
      const after=contacts(c,b,s,o);
      return {u,pawn:concession810(m,net),contact:pawn810(c,m,net),
        risk:piece&&attacked&&(capture||c.inCheck()||near)?(net==null?null:net<0):false,
        exposure:pressure(b[o])-pressure(a[o])+a[s].shield-b[s].shield>=1,
        material:capture&&m.piece!=='k'&&!m.promotion?(net==null?null:net>=1):false,
        exchange:piece&&capture&&VAL[m.captured]===VAL[m.piece]?(net==null?null:net===0):false,
        attack:delta>=2?true:delta<=0&&!capture&&!c.inCheck()&&!m.promotion?false:null,
        tension:before&&after<=before?after<before:null
      };
    }finally{c._undoMove();}
  });
}
export function contrast89(options,played,key){
  const values=options.filter(x=>typeof x[key]==='boolean');
  const yes=values.filter(x=>x[key]).length;
  if(!yes||yes===values.length)return null;
  const action=values.find(x=>x.u===played)?.[key];
  return {fraction:yes/values.length,action:action??null};
}
function group(bins){
  return {total:0,depths:{},status:{},low:0,features:bins(()=>({
    legal:0,comparable:0,observed:0,chosen:0,expected:0,strict:0
  }))};
}
const increment=(obj,k)=>obj[k]=(obj[k]||0)+1;
function previousCapture(t,row){
  const c=new Chess();
  if(!row||row.j!==t.j||row.name!==t.player.trim().toLowerCase()||row.half!==t.half||
    row.g.players[t.j].rating!==t.rating||row.g.moves[t.i]!==t.played)
    throw Error('Неверная исходная партия · '+t.game);
  let prev;
  for(const u of row.g.moves.slice(0,t.i)){
    prev=c._moves().find(m=>square(m.from)+square(m.to)+(m.promotion||'')===u);
    if(!prev)throw Error('Нелегальный ход · '+t.game);
    c._makeMove(prev);
  }
  if(c.fen()!==t.fen)throw Error('Позиция не совпала · '+t.game);
  return prev.captured?square(prev.to):null;
}
export async function analyze89(data,progress=()=>{},active=()=>true,sources=[],version="8.9"){
  const job=await readPilot(data,progress,active);
  if(!job)return null;
  if(job.tasks.some(t=>!t.result||t.result.pending))throw Error('Заверши расчёт №6.');
  const extended=version==='8.10';
  if(!extended&&job.tasks.some(t=>t.theme==='pawn'))throw Error('Для новой темы нужна V8.10.');
  const keys=Object.keys(extended?labels810:labels89);
  const bins=fn=>Object.fromEntries(keys.map(k=>[k,fn()]));
  const groups=Object.fromEntries(['random','risk','exchange','material',...(extended?['pawn']:[])].map(k=>[k,group(bins)]));
  const audit={};
  const history=new Map();
  if(sources.length)for(const rows of collectSources(sources).players.values())
    for(const row of rows)history.set(row.id,row);
  const players=new Map(),rows=[];
  for(const [i,t] of job.tasks.entries()){
    if(i%12===0){
      progress(i,job.tasks.length,'Сравнение ходов');
      await new Promise(resolve=>setTimeout(resolve,0));
      if(!active())return null;
    }
    const sample=t.sample==='random'?'random':t.theme,g=groups[sample],r=t.result;
    const name=t.player.trim().toLowerCase(),band=Math.floor(t.rating/100)*100;
    if(!players.has(name))players.set(name,{name,band,random:bins(()=>[[],[]])});
    const p=players.get(name);
    if(p.band!==band)throw Error('Разные сотни в серии №6.');
    g.total++;increment(g.depths,r.depth);increment(g.status,r.status);
    if(r.depth<12){g.low++;continue;}
    const target=history.size?previousCapture(t,history.get(t.game)):null;
    const legal=alternatives89(t.fen),byMove=new Map(legal.map(x=>[x.u,x]));
    if(sample!=='random'&&!byMove.get(t.tags[sample])?.[sample==='pawn'?'contact':sample])throw Error('Тема не подтверждена · '+t.game);
    const top=win(r.mpv[0][1]);
    const options=limit=>r.mpv.filter(([,cp])=>top-win(cp)<=limit).map(([u])=>byMove.get(u));
    // Drop ALL immediate recapture candidates, even when not played.
    const retain=x=>!target||x.u.slice(2,4)!==target;
    const pool=legal.filter(retain),close=options(5).filter(retain),strict=options(3).filter(retain),signals={};
    for(const k of keys){
      const stat=g.features[k];
      if(!contrast89(pool,t.played,k))continue;
      stat.legal++;
      if(r.status==='decided')continue;
      const contrast=contrast89(close,t.played,k);
      if(!contrast)continue;
      stat.comparable++;
      if(r.status!=='choice'||contrast.action===null)continue;
      const {fraction,action}=contrast;
      const robust=contrast89(strict,t.played,k)?.action!=null;
      stat.observed++;stat.chosen+=+action;stat.expected+=fraction;stat.strict+=+robust;
      signals[k]={action,fraction,robust};
      if(sample==='random')p.random[k][t.half].push(+action-fraction);
    }
    if(extended&&sample==='random'){
      for(const [filter,accept] of Object.entries({all:true,old:pool.some(x=>x.risk),contact:pool.some(x=>x.contact)})){
        if(!accept)continue;
        const a=audit[filter]??={positions:0,observed:0,chosen:0,strict:0,halves:new Map()};
        a.positions++;
        if(!signals.pawn)continue;
        a.observed++;a.chosen+=+signals.pawn.action;a.strict+=+signals.pawn.robust;
        if(!a.halves.has(name))a.halves.set(name,[0,0]);
        a.halves.get(name)[t.half]++;
      }
    }
    rows.push({game:t.game,i:t.i,sample,name,recaptureSquare:history.size?target:undefined,half:t.half,status:r.status,signals});
  }
  const profiles=[...players.values()];
  const tests=bins(()=>null);
  for(const k of keys){
    const pairs=profiles.map(p=>({tag:p.band,pair:p.random[k].map(a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null)}));
    tests[k]=stability(pairs,9999);
    tests[k].both=pairs.filter(x=>x.pair.every(Number.isFinite)).length;
    tests[k].twoEach=profiles.filter(p=>p.random[k].every(a=>a.length>=2)).length;
  }
  adjust(Object.values(tests));
  for(const a of Object.values(audit)){
    a.players=a.halves.size;
    a.both=[...a.halves.values()].filter(([x,y])=>x&&y).length;
    delete a.halves;
  }
  return {schema:'last-plan.style.choices.v'+version,...(extended?{audit}:{}),groups,profiles,tests,rows,
    settings:{recaptures:history.size?"excluded":"unknown",depthMin:12,maxLossPP:5,strictPP:3,permutations:9999,stability:'random only, within rating bands, BH',scores:null}};
}
