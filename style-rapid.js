// ChessStats, Lichess → Chess.com, rapid 10+0. Frozen snapshot for reproducibility.
// Keep native ratings for eligibility, historical comparisons and the V7 control.
export const conversion={
  id:'chessstats-rapid-2026-12-30',source:'https://chessstats.gg/stats/chesscom-vs-lichess',
  from:'Lichess rapid 10+0',to:'Chess.com rapid 10+0',method:'linear interpolation',
  min:600,max:2400,selection:'Lichess',outsideRange:null
};
const values=[177,269,369,474,587,716,845,969,1117,1259,1389,1537,1692,1857,1990,2104,2213,2316,2417];
export function rapidEstimate(r){
  if(!Number.isInteger(r)||r<conversion.min||r>conversion.max)return null;
  const i=Math.floor((r-conversion.min)/100);
  if(r%100===0)return values[i];
  return Math.round(values[i]+(values[i+1]-values[i])*(r%100)/100);
}
export function rapidPlayer(p){
  const n=rapidEstimate(p.rating);
  return {...p,chessComRapidEstimate:n,chessComRapidBand:n===null?null:Math.floor(n/100)*100};
}
const eligible=g=>g.clock==='600+0'&&(g.lichess?.id||/^https?:\/\/lichess\.org\/[a-z0-9]{8}(?:[/?#]|$)/i.test(g.url||''));
export function rapidExport(games,full=true){
  if(!games.some(eligible))return {games:full?games:undefined};
  return {ratingConversion:conversion,games:full?games.map(g=>eligible(g)?{...g,players:g.players.map(rapidPlayer)}:g):undefined};
}
export function rapidRange(a,b){
  const x=rapidEstimate(a),y=rapidEstimate(b);
  return a>b?'Проверь границы':x===null||y===null?'Весь диапазон не покрыт таблицей':'≈ '+x+'–'+y;
}
