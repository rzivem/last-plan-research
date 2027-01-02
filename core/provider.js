import {Chess} from '../vendor/chess.js';
import {createAnalysis,method} from './analysis.js';
import {detectNeutral} from '../neutral.js';

export const versions=Object.freeze({schema:1,algorithm:method,calibration:null});
function requireValue(ok,label){if(!ok)throw new TypeError(label)}
const positive=x=>Number.isSafeInteger(x)&&x>0;
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const fields=(x,keys)=>requireValue(plain(x)&&Object.keys(x).every(k=>keys.includes(k)),'Unexpected field');
function moves(list,legal){
 requireValue(Array.isArray(list)&&new Set(list).size===list.length&&
  Array.from(list).every(u=>legal.includes(u)),'Duplicate or illegal move');
}
export function whiteScore(value,turn){
 requireValue(['w','b'].includes(turn),'Turn');
 if(value===null)return null;
 const n=turn==='b'?-value:value;
 requireValue(Number.isInteger(value)&&Math.abs(value)<=100000,'Score range');
 if(Math.abs(n)<90000)return {cp:n||0};
 requireValue(n%100===0,'Mate distance');
 return {mateWinner:n>0?'w':'b',mateMoves:(100000-Math.abs(n))/100};
}
// Input scores are always from the side to move. Only this boundary flips them.
export function panelAt(p,position){
 if(p===null)return null;
 fields(p,['source','engine','limits','searchmoves','depth','depths','mpv','best','engineBest','perspective']);
 const {source,engine,limits,searchmoves=null,depth,depths,mpv,best,engineBest}=p;
 requireValue(p.perspective==='turn'&&typeof source==='string'&&source.trim()&&typeof engine==='string'&&engine.trim(),'Engine provenance');
 fields(limits,['depth','multiPV','milliseconds','nodes']);
 requireValue(positive(limits.multiPV)&&Object.values(limits).every(positive)&&positive(depth)&&
  (!limits.depth||depth<=limits.depth),'Limits');
 if(searchmoves!==null)moves(searchmoves,position.legal);
 const scope=searchmoves??position.legal;
 requireValue(Array.isArray(mpv)&&mpv.length>0&&mpv.length<=Math.min(limits.multiPV,scope.length),'Panel size');
 requireValue(Array.isArray(depths)&&depths.length===mpv.length&&Array.from(depths).every(d=>d===depth),'Inconsistent depth');
 moves(Array.from(mpv,x=>x?.[0]),scope);
 requireValue(best===mpv[0][0]&&best===engineBest,'Best move conflict');
 const lines=mpv.map((row,i)=>{
  requireValue(Array.isArray(row)&&row.length===2&&Number.isInteger(row[1])&&(!i||row[1]<=mpv[i-1][1]),'Panel order or missing score');
  return {uci:row[0],score:whiteScore(row[1],position.turn)};
 });
 return {source,engine,limits:{...limits},depth,scope:searchmoves===null?'global':'restricted',
  searchmoves:searchmoves?.slice()??null,complete:lines.length===Math.min(limits.multiPV,scope.length),
  legalCount:position.legal.length,best,engineBest,perspective:'white',lines};
}
function request(input,core){
 const review=input?.kind==='review';
 fields(input,['kind','schema','fen','history','candidates','panel',...(review?['played','continuation']:[])]);
 requireValue(input.schema===versions.schema&&(review||input.kind==='before'),'Unsupported schema or kind');
 if(input.history!=null)fields(input.history,['startFen','moves']);
 const before=core.position(input);
 moves(input.candidates,before.legal);
 const panel=panelAt(input.panel??null,before);
 const result={...versions,kind:input.kind,before,history:input.history??null,panel,
  missing:[...(!panel?['panel']:!panel.complete?['panelLines']:[]),...(before.threefold===null?['repetition']:[])],candidates:[]};
 if(review){
  requireValue(before.legal.includes(input.played)&&Array.isArray(input.continuation),'Review move');
  const board=new Chess(before.fen);
  for(const u of [input.played,...input.continuation]){
   requireValue(typeof u==='string'&&board.moves({verbose:true}).some(m=>m.lan===u),'Invalid continuation');
   board.move(u);
  }
  const [next,follow]=input.continuation;
  const history=input.history?.moves??[];
  const past=new Chess(input.history?.startFen??before.fen);
  let previous,twoBack;
  for(const u of history){twoBack=previous;previous=past.move(u)}
  result.review={played:input.played,continuation:input.continuation,
   events:detectNeutral(before.fen,input.played,{ply:before.ply,next,follow,history,previous,twoBack,lines:input.panel?.mpv})};
 }
 return result;
}
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
export class LocalAnalysisProvider {
 constructor({capacity=128}={}){this.capacity=capacity}
 async run(input,{signal,onProgress}={}){
  if(signal?.aborted)return {status:'cancelled',result:null};
  // Isolate callers before yielding. No live board, signal or callback in the reply.
  const snapshot=structuredClone(input),core=createAnalysis({capacity:this.capacity});
  const result=request(snapshot,core),total=snapshot.candidates.length;
  if(result.review)result.review=JSON.parse(JSON.stringify(result.review));
  for(const u of snapshot.candidates){
   if(signal?.aborted)return {status:'cancelled',result};
   result.candidates.push(core.candidate(snapshot,u));
   onProgress?.({done:result.candidates.length,total});
   if(result.candidates.length<total)await pause();
  }
  return {status:result.missing.length?'partial':'complete',result};
 }
 async batch(inputs,{signal,onProgress}={}){
  const outputs=[];
  for(const [index,input] of structuredClone(inputs).entries()){
   if(signal?.aborted)break;
   try{outputs.push(await this.run(input,{signal,onProgress:p=>onProgress?.({...p,index})}))}
   catch(e){outputs.push({status:'error',message:e.message})}
   if(index+1<inputs.length)await pause();
  }
  return outputs;
 }
}
