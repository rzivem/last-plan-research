import {Chess} from '../vendor/chess.js';
import {planSelection,capturePass,lan} from './continuations.js';

const encoder=new TextEncoder();
const bytes=value=>encoder.encode(JSON.stringify(value)).length;

// Persist the draw with the checkpoint. Never backfill controls from a finished search.
export function beginCollection(w,options){
 if(w.collection05||!options||w.a.whiteCp.length)return;
 const selected=planSelection(w.g.moves.length+1,options);
 w.collection05={version:1,rate:options.rate??0,random:selected.filter(x=>x.random).map(x=>x.i),
  thematic:selected.filter(x=>x.thematic).map(x=>x.i),records:[],missed:0};
}
export function selectionAt(w,index){
 const c=w.collection05;
 return c&&{i:index,random:c.random.includes(index),thematic:c.thematic.includes(index)};
}
// Called synchronously in the ordered commit, only for the exact result that supplied the PV.
export function recordSelected(w,fen,index,result,limits,deep,lines){
 const c=w.collection05,selection=selectionAt(w,index);
 if(!selection||result.terminal||!(selection.random||selection.thematic||deep))return;
 try{
  if(!lines||result.cp!==result.mpv[0][1])throw Error('Missing iteration');
  const board=new Chess(fen);
  const position={fen,turn:board.turn(),legal:board._moves().map(lan)};
  const panel={source:'research',engine:'Stockfish 19 lite single 19.0.2',perspective:'turn',
   limits:{multiPV:5,depth:limits.d,milliseconds:limits.t},depth:result.depth,depths:result.mpvDepths,
   best:result.best,engineBest:result.engineBest,mpv:result.mpv};
  const passId=(deep?'deep':'base')+'/'+index;
  const item=capturePass(selection,position,panel,lines,{passId,suspected:deep});
  const compact={passId,index,reasons:item.reasons,depth:item.root.depth,limits:panel.limits,
   mpv:panel.mpv.map(x=>x.slice()),lines:item.lines,complete6:item.complete6};
  // Keep the checkpoint bounded even before the final serialized size is known.
  if(bytes(c)+bytes(compact)+1>32768){c.missed++;return}
  c.records.push(compact);
 }catch{c.missed++}
}
export function attachCollection(w,game){
 const c=w.collection05;
 if(!c||!game.analysis)return;
 const max=Math.floor(bytes(game.analysis)*.2);
 const extra={...c,engine:'Stockfish 19 lite single 19.0.2',perspective:'turn',records:[]};
 // Count UTF-8 bytes incrementally. Avoid serializing the accumulated list
 // for every additional panel. Account for changes in the missed counter.
 const initial=bytes({continuations:extra})-1;
 if(initial>max)return;
 let used=initial;
 for(const r of c.records){
  const added=bytes(r)+(extra.records.length?1:0);
  if(used+added<=max){extra.records.push(r);used+=added}
  else{
   const prev=String(extra.missed).length;
   extra.missed++;
   used+=String(extra.missed).length-prev;
  }
 }
 while(used>max&&extra.records.length){
  const dropped=extra.records.pop();
  used-=bytes(dropped)+(extra.records.length?1:0);
  const prev=String(extra.missed).length;
  extra.missed++;
  used+=String(extra.missed).length-prev;
 }
 if(used<=max&&bytes({continuations:extra})-1<=max)game.analysis.continuations=extra;
}
// Retry only an aborted quota transaction. Never replay a successful write or an arbitrary error.
export async function persistOptional(run,game,write){
 try{return await write()}
 catch(error){
  if(error?.name!=='QuotaExceededError'||(!game?.analysis?.continuations&&!run.jobs?.some(w=>w.collection05)))throw error;
  if(game?.analysis?.continuations)delete game.analysis.continuations;
  for(const w of run.jobs||[])delete w.collection05;
  run.extrasDisabled=true;
  return write();
 }
}
