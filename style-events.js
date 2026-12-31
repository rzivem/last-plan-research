import {Chess} from './vendor/chess.js';
import {quality} from './style-features.js?v=8.4';
const square=i=>'abcdefgh'[i&7]+(8-(i>>4));
const uci=m=>square(m.from)+square(m.to)+(m.promotion||'');
export function record(bin,key,eligible,used){
  if(!eligible)return;
  const t=bin[key]??=[0,0];
  t[0]++;t[1]+=+!!used;
}
// New checks and pawn tension are descriptors, not proof of intent or of
// the objective strength of an alternative. Both use the V8.1 quality gate.
export function events(g,visit){
  const c=new Chess(),out=[{},{}],previous=[null,null];
  let prev;
  for(const [i,u] of g.moves.entries()){
    const moves=c._moves(),m=moves.find(x=>uci(x)===u),j=i%2;
    if(!m)throw Error('Нелегальный ход · '+(i+1));
    const recapture=x=>!!(x.captured&&prev?.captured&&prev.to===x.to);
    const target=g.targets.includes(j),opening=i<20;
    const valid=target&&!opening&&moves.length>=2&&!c.inCheck()&&!c.isDrawByFiftyMoves()&&
      !c.isInsufficientMaterial()&&!recapture(m)&&quality(g,i,u)==='verified';
    const legal=valid?moves.filter(x=>!recapture(x)):[];
    const choices=legal.length>1;
    const contact=x=>x.piece==='p'&&x.captured==='p'&&!(x.flags&8);
    const contacts=legal.filter(contact);
    if(target&&visit)visit({c,j,i,m,legal,choices,opening,previous:previous[j],bin:out[j]});
    c._makeMove(m);
    if(choices){
      record(out[j],'check',true,c.inCheck());
      // Preserve at least one original pawn pair, with a quiet move while
      // taking was legal. En passant is transient and cannot be preserved.
      const stays=x=>x.from!==m.from&&!m.captured;
      record(out[j],'wait',contacts.length&&legal.some(x=>!x.captured&&contacts.some(y=>y.from!==x.from)),contacts.some(stays));
    }
    prev=m;previous[j]=m;
  }
  return out;
}
