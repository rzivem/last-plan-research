import {Chess} from '../vendor/chess.js';
import {capturePass,lan} from './continuations.js';
const engine='Stockfish 19 lite single 19.0.2';
const encoder=new TextEncoder(),bytes=x=>encoder.encode(JSON.stringify(x)).length;
const exactKeys=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&
  Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const assert=(ok,label)=>{if(!ok)throw Error('Продолжения: '+label)};
const uniqueIndex=(list,n)=>Array.isArray(list)&&new Set(list).size===list.length&&
  list.every(i=>Number.isSafeInteger(i)&&i>=0&&i<n);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// A legacy record is read unchanged. Supplemental passes remain historical
// observations: they need not equal the final (possibly deeper) base panel.
export function readContinuations(game,analysis){
 const c=analysis?.continuations;
 if(c==null)return null;
 const n=game.moves.length+1;
 assert(exactKeys(c,['version','rate','random','thematic','records','missed','engine','perspective'])&&
   c.version===1&&c.engine===engine&&c.perspective==='turn','неподдерживаемая версия или источник');
 assert(Number.isFinite(c.rate)&&c.rate>=0&&c.rate<=1&&uniqueIndex(c.random,n)&&uniqueIndex(c.thematic,n)&&
   Number.isSafeInteger(c.missed)&&c.missed>=0&&Array.isArray(c.records)&&c.records.length<=2*n,'некорректный отбор');
 assert((c.rate!==0||!c.random.length)&&(c.rate!==1||c.random.length===n),'несогласованный случайный отбор');
 // New captures obey the 20% creation budget. Reading does not invalidate
 // historical observations when derived base fields are recalculated or cleared.
 assert(bytes(c)<=32768+512,'превышен предельный размер проходов');
 const byIndex=new Map(),ids=new Set(),random=new Set(c.random),themes=new Set(c.thematic);
 for(const r of c.records){
  assert(exactKeys(r,['passId','index','reasons','depth','limits','mpv','lines','complete6'])&&
   Number.isSafeInteger(r.index)&&r.index>=0&&r.index<n&&
   ['base/'+r.index,'deep/'+r.index].includes(r.passId)&&!ids.has(r.passId),'повторный или неверный ID прохода');
  ids.add(r.passId);const group=byIndex.get(r.index)||[];group.push(r);byIndex.set(r.index,group);
 }
 // Reconstruct legal FEN once in actual game order; do not compare a
 // separate historical base/deep pass against a later final score.
 const board=new Chess();
 for(let i=0;i<n;i++){
  const group=byIndex.get(i);
  if(group){
   const position={fen:board.fen(),turn:board.turn(),legal:board._moves().map(lan)};
   for(const r of group){
    const sel={i,random:random.has(i),thematic:themes.has(i)},suspected=r.passId.startsWith('deep/');
    assert(exactKeys(r.limits,['multiPV','depth','milliseconds'])&&r.limits.multiPV===5,'параметры поиска');
    const panel={source:'research',engine,perspective:'turn',limits:r.limits,depth:r.depth,
      depths:Array.isArray(r.mpv)?r.mpv.map(()=>r.depth):[],best:r.mpv?.[0]?.[0],engineBest:r.mpv?.[0]?.[0],mpv:r.mpv};
    let checked;
    try{checked=capturePass(sel,position,panel,r.lines,{passId:r.passId,suspected})}
    catch(e){throw Error('Продолжения: недостоверный проход '+r.passId,{cause:e})}
    assert(checked&&equal(checked.reasons,r.reasons)&&checked.complete6===r.complete6,'несогласованные признаки '+r.passId);
   }
  }
  if(i<n-1)board.move(game.moves[i]);
 }
 return structuredClone(c);
}
