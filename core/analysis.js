import {Chess,DEFAULT_POSITION} from '../vendor/chess.js';
import {phaseOf} from '../openings.js';
import {see,VAL} from '../style-v4.js';

export const method='position-1';
const uci=/^[a-h][1-8][a-h][1-8][qrbn]?$/;
function play(board,u){
 if(typeof u!=='string'||!uci.test(u))throw TypeError('Expected UCI');
 const move=board.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
 if(move.lan!==u)throw RangeError('Illegal candidate');
 return move;
}
function freeze(x){
 if(x&&typeof x==='object'&&!Object.isFrozen(x)){
  for(const value of Object.values(x))freeze(value);
  Object.freeze(x);
 }
 return x;
}
function facts(board,ply,complete){
 const fen=board.fen(),material={w:0,b:0};
 for(const p of board.board().flat())if(p)material[p.color]+=VAL[p.type];
 const legal=board.moves({verbose:true}).map(m=>m.lan).sort();
 const check=board.inCheck(), repeated=board.isThreefoldRepetition();
 return freeze({fen,ply,turn:board.turn(),phase:phaseOf(fen,ply),material,legal,
  check,mate:check&&!legal.length,stalemate:!check&&!legal.length,
  fifty:board.isDrawByFiftyMoves(),insufficient:board.isInsufficientMaterial(),
  threefold:complete||repeated?repeated:null});
}
// One instance per analysis. The cache holds immutable facts, never a live board.
export function createAnalysis({capacity=128}={}){
 if(!Number.isInteger(capacity)||capacity<0||capacity>4096)throw RangeError('Invalid capacity');
 const cache=new Map();
 let hits=0,seeCalls=0;
 function memo(key,compute){
  if(cache.has(key)){
   const value=cache.get(key);cache.delete(key);cache.set(key,value);hits++;return value;
  }
  const value=compute();
  if(capacity&&key.length<=16384){
   if(cache.size>=capacity)cache.delete(cache.keys().next().value);
   cache.set(key,value);
  }
  return value;
 }
 // History is the ordered UCI prefix from startFen up to (excluding) the decision.
 function prepare({fen,history=null}){
  if(typeof fen!=='string'||fen.split(' ').length!==6)throw TypeError('Full FEN required');
  const start=history===null?fen:history.startFen;
  const moves=history===null?[]:history.moves;
  if(typeof start!=='string'||start.split(' ').length!==6||!Array.isArray(moves)||
    Array.from(moves).some(u=>typeof u!=='string'||!uci.test(u)))throw TypeError('Invalid history');
  const key=JSON.stringify([fen,start,Array.from(moves),history!==null]);
  let board;
  function restore(){
   if(!board){
    board=new Chess(start);
    for(const u of moves)play(board,u);
    if(board.fen()!==fen)throw RangeError('History and canonical FEN disagree');
   }
   return board;
  }
  const fields=fen.split(' '),ply=2*(Number(fields[5])-1)+(fields[1]==='b'?1:0);
  const complete=history!==null&&start===DEFAULT_POSITION;
  const before=memo(key,()=>facts(restore(),ply,complete));
  return {key,restore,before,complete};
 }
 function candidate(input,u){
  const {key,restore,before,complete}=prepare(input);
  if(!before.legal.includes(u))throw RangeError('Illegal candidate');
  return memo(key+':'+u,()=>{
   const board=restore(),move=play(board,u),after=facts(board,before.ply+1,complete);
   const delta={w:after.material.w-before.material.w,b:after.material.b-before.material.b};
   seeCalls++;
   return freeze({method,before,uci:u,san:move.san,after,delta,see:see(before.fen,u)});
  });
 }
 return Object.freeze({position:input=>prepare(input).before,candidate,
  stats:()=>({entries:cache.size,hits,seeCalls}),clear:()=>cache.clear()});
}
