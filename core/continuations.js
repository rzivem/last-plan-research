import {Chess} from '../vendor/chess.js';
import {panelAt} from './provider.js';
// Construct once before search. A random control remains one even if later flagged.
export function planSelection(count,{rate=0,random=Math.random,thematic=[]}={}){
 if(!Number.isSafeInteger(count)||count<0||!Number.isFinite(rate)||rate<0||rate>1||
    thematic.some(i=>!Number.isInteger(i)||i<0||i>=count))throw RangeError('Selection');
 const themes=new Set(thematic);
 return Object.freeze(Array.from({length:count},(_,i)=>{
  const draw=random();
  if(!Number.isFinite(draw)||draw<0||draw>=1)throw RangeError('Random draw');
  return Object.freeze({i,random:draw<rate,thematic:themes.has(i)});
 }));
}
// Same legal 0x88 adapter as style-v4. No SAN or FEN serialization per ply.
const square=i=>'abcdefgh'[i&7]+(8-(i>>4));
export const lan=m=>square(m.from)+square(m.to)+(m.promotion||'');
export function capturePass(selection,position,panel,lines,{passId,suspected=false,signal}={}){
 if(signal?.aborted)return null;
 const reasons=['ordinary'];
 if(selection.random)reasons.push('random');
 if(selection.thematic)reasons.push('thematic');
 if(suspected)reasons.push('suspected');
 if(reasons.length===1)return null;
 if(typeof passId!=='string'||!passId.trim())throw TypeError('Pass identity');
 const root=panelAt(panel,position);
 if(!root?.complete||!Array.isArray(lines)||lines.length!==root.lines.length)throw Error('Incomplete pass');
 const verified=root.lines.map(({uci},i)=>{
  const line=lines[i];
  if(!Array.isArray(line)||line[0]!==uci||line.length>32)throw Error('Line root or length');
  const board=new Chess(position.fen);
  for(const u of line){
   const move=board._moves().find(m=>lan(m)===u);
   if(!move)throw Error('Illegal PV');
   board._makeMove(move);
  }
  return line.slice();
 });
 return {version:1,index:selection.i,passId,reasons,fen:position.fen,root,lines:verified,
  complete6:verified.length>1&&verified.every(line=>line.length>=6)};
}

// Budget serialized key + payload, with an independent entry ceiling for Map overhead.
// This is disposable data. No write operation here can evict a game or its main analysis.
export function continuationCache({maxBytes=1048576,maxEntries=128}={}){
 if(![maxBytes,maxEntries].every(n=>Number.isSafeInteger(n)&&n>=0))throw RangeError('Cache limits');
 const entries=new Map(),encoder=new TextEncoder();
 let bytes=0;
 function key(input,pass){
  if(!input.history||input.fen!==pass.fen||!Array.isArray(input.history.moves)||
     typeof input.history.startFen!=='string')return null;
  const {engine,limits,depth,scope,searchmoves,complete,source,lines}=pass.root;
  return JSON.stringify([pass.version,input.fen,input.history.startFen,input.history.moves,
   engine,source,limits.depth,limits.nodes,limits.milliseconds,limits.multiPV,depth,scope,
   searchmoves,complete,pass.complete6,pass.passId,pass.index,pass.reasons,lines]);
 }
 function remove(k){bytes-=entries.get(k).size;entries.delete(k)}
 return {
  put(input,pass){
   if(!pass||!maxEntries||!maxBytes)return false;
   const k=key(input,pass);
   if(k===null)return false;
   const data=JSON.stringify(pass),size=encoder.encode(k).length+encoder.encode(data).length;
   if(size>maxBytes)return false;
   if(entries.has(k))remove(k);
   while(entries.size>=maxEntries||bytes+size>maxBytes)remove(entries.keys().next().value);
   entries.set(k,{data,size});bytes+=size;return true;
  },
  get(input,pass){
   const k=key(input,pass),hit=entries.get(k);
   if(!hit)return null;
   entries.delete(k);entries.set(k,hit);return JSON.parse(hit.data);
  },
  clear(){entries.clear();bytes=0},
  stats:()=>({bytes,entries:entries.size})
 };
}
