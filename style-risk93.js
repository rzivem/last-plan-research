import {Chess} from './vendor/chess.js';
import {VAL,exchangeAfter} from './style-v6.js?v=8.4';
import {uci9} from './style-risk9.js?v=9.2';
import {contrast92,summarize92} from './style-neutral92.js?v=9.2';

export const rules93={
 checks:['Допуск безопасного по SEE шаха'],
 mutual:['Допуск шаха при выборе между матовыми угрозами'],
 deficit:['Дефицит материала на 4-м и 6-м полуходах'],
 recovery:['Возврат материала к 6-му полуходу после уступки'],
 swing:['Размах материала от 3 после каждого полухода'],
 pairedSwing:['Размах от 3 после полных пар ходов'],
 precision:['Единственное продолжение с разрывом от 5 п.п.']
};
const win=x=>100/(1+Math.exp(-.00368208*Math.max(-1000,Math.min(1000,x))));
const step=(c,u)=>c._moves().find(m=>uci9(m)===u);
// A check given to the opponent restricts their legal replies, so skip that candidate.
function checkAccess(c){
 if(c.inCheck())return null;
 let unknown=false;
 for(const r of c._moves()){
   c._makeMove(r);
   try{
     if(!c.inCheck())continue;
     const net=exchangeAfter(c,r);
     if(net===null)unknown=true;
     else if(net>=0)return true;
   }finally{c._undoMove();}
 }
 return unknown?null:false;
}
function settled(c){
 if(c.inCheck()||c.isGameOver())return false;
 for(const m of c._moves()){
   if(!m.captured&&!m.promotion)continue;
   c._makeMove(m);
   try{
     const net=exchangeAfter(c,m);
     if(net===null||net>0)return false;
   }finally{c._undoMove();}
 }
 return true;
}
// Use identical horizons and the original mover's sign for both colours.
export function line93(fen,u,line){
 const c=new Chess(fen),m=step(c,u);
 if(!m)throw Error('Нелегальный кандидат V9.3');
 c._makeMove(m);
 const result={checks:checkAccess(c),deficit:null,recovery:null,swing:null,pairedSwing:null,next:null};
 if(!Array.isArray(line)||line[0]!==u||line.length<2)return result;
 const balances=[0];
 for(let i=0;i<Math.min(line.length,6);i++){
   const move=i?step(c,line[i]):m;
   if(!move)return {...result,next:null};
   if(i)c._makeMove(move);
   balances.push(balances[i]+(i%2?-1:1)*((VAL[move.captured]||0)+(move.promotion?VAL[move.promotion]-1:0)));
   if(c.isGameOver())return result;
   if(i===1&&!c.inCheck()&&c._moves().length>=2)result.next=c.fen();
 }
 if(balances.length!==7)return result;
 result.full=true;
 const span=Math.max(...balances)-Math.min(...balances);
 result.swing=span>=3?true:span<=1?false:null;
 if(!settled(c))return result;
 const even=balances.filter((_,i)=>i%2===0);
 const paired=Math.max(...even)-Math.min(...even);
 result.pairedSwing=paired>=3?true:paired<=1?false:null;
 result.settled=true;
 const early=Math.min(balances[2],balances[4]),end=balances[6];
 result.deficit=balances[4]<0&&end<0?true:balances[4]>=0&&end>=0?false:null;
 if(early<0)result.recovery=end>=0;
 return result;
}
// Measure the next decision after the engine reply. Forced moves are excluded.
export function gap93(fen,r){
 const c=new Chess(fen),legal=new Set(c._moves().map(uci9)),a=r?.mpv,d=r?.mpvDepths;
 if(c.inCheck()||c.isGameOver()||legal.size<2||!Array.isArray(a)||a.length!==Math.min(5,legal.size)||
    !Number.isInteger(r.depth)||r.depth<12||d?.length!==a.length||!d.every(x=>x===r.depth)||
    r.best!==a[0]?.[0]||r.engineBest!==r.best||a.some(([u,v],i)=>!legal.delete(u)||!Number.isFinite(v)||i&&a[i-1][1]<v))return null;
 const best=win(a[0][1]);
 if(best<=10||best>=90)return null;
 return {gap:best-win(a[1][1]),acceptable:a.filter(([,v])=>best-win(v)<2).length,depth:r.depth};
}
export function riskStudy93(limit=0){
 if(!Number.isInteger(limit)||limit<0||limit>8)throw Error('Лимит V9.3 · до 8 позиций');
 const audit={positions:0,options:0,lines:0,settled:0,complete:0,followups:[],selected:0};
 const queue=[];
 const matched=audit.matched={n:0,swing:0,paired:0,expectedSwing:0,expectedPaired:0};
 function observe({c,options,root,u,bin,i},tags){
   const fen=c.fen(),idx=options.findIndex(x=>x.uci===u);
   audit.positions++;audit.options+=options.length;
   const values=options.map(({uci},j)=>{
     const lines=Array.isArray(root.lines)&&root.lines.filter(x=>Array.isArray(x)&&x[0]===uci);
     const v=line93(fen,uci,lines?.length===1?lines[0]:null);
     if(v.full)audit.lines++;
     if(v.settled)audit.settled++;
     v.mutual=tags[j].mateThreat?v.checks:null;
     return v;
   });
   const panel={};
   for(const k of Object.keys(rules93))if(k!=='precision')contrast92(panel,k,values.map(x=>x[k]),idx);
   for(const [k,v] of Object.entries(panel.details||{}))((bin.details??={})[k]??=[]).push(...v);
   if(panel.details?.swing&&panel.details?.pairedSwing){
     const [a,b]=panel.details.swing[0],[d,e]=panel.details.pairedSwing[0];
     matched.n++;matched.swing+=a;matched.expectedSwing+=b;matched.paired+=d;matched.expectedPaired+=e;
   }
   if(values.length<=5&&values.every(x=>x.next)){
     audit.complete++;
     if(limit){
       // Deterministic reservoir, independent of move order within a panel.
       let hash=2166136261;
       for(const ch of fen)hash=Math.imul(hash^ch.charCodeAt(0),16777619);
       queue.push({rank:hash>>>0,fen,i,bin,idx,next:values.map(x=>x.next),moves:options.map(x=>x.uci)});
       queue.sort((a,b)=>a.rank-b.rank);
       if(queue.length>limit)queue.pop();
     }
   }
 }
 async function finish(rows,active,status,pool){
   if(queue.length){
     const fens=[...new Set(queue.flatMap(t=>t.next))],scores=new Map();
     await pool.pass(fens,fens.map((_,i)=>i),{d:14,t:1500},(j,r)=>{
       scores.set(fens[j],gap93(fens[j],r));
       status('V9.3 · следующая позиция · '+scores.size+' / '+fens.length);
     });
     if(!active())return null;
     for(const t of queue){
       const gaps=t.next.map(f=>scores.get(f)??null);
       const valid=gaps.every(Boolean);
       if(valid){
         audit.selected++;
         contrast92(t.bin,'precision',gaps.map(x=>x.gap>=5?true:x.acceptable>=2?false:null),t.idx);
       }
       audit.followups.push({fen:t.fen,ply:t.i,moves:t.moves,played:t.moves[t.idx],gaps,valid});
     }
   }
   if(!active())return null;
   return {...summarize92(rows,rules93),rules:rules93,audit};
 }
 return {observe,finish};
}
