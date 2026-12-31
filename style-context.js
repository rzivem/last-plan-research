// Inputs are fixed before the move. The post-move evaluation is used only
// to filter losses in measure81, never as an explanatory variable.
export function context83(g,{j,i,phase,pre,legal}){
  const rating=g.players[j].rating,cp=g.lichess?.evaluations?.[i-1]?.eval;
  if(g.clock!=='600+0'||!Number.isFinite(rating)||rating<800||rating>=2200||!Number.isFinite(cp))return null;
  const a=pre[j?'b':'w'],b=pre[j?'w':'b'];
  const r=(rating-1500)/700,adv=(j?-1:1)*cp/500;
  const pawnMoves=legal.filter(m=>m.piece==='p');
  const king=k=>Math.min(k&7,7-(k&7));
  const x=[1,r,r*r,j,phase===2?1:0,adv,Math.abs(adv),a.heavy/30,b.heavy/30,
    a.units.length/16,b.units.length/16,king(a.king)/3,king(b.king)/3,a.shield/3,b.shield/3,
    a.reach/40,b.reach/40,a.space/20,b.space/20,a.weakSquares.length,b.weakSquares.length,
    a.levers,legal.length/40,pawnMoves.length/10,pawnMoves.filter(m=>m.captured).length,
    legal.filter(m=>m.captured).length/5,a.attackers,b.attackers];
  if(!x.every(Number.isFinite))throw Error('Некорректная позиция V8.3');
  return x;
}
