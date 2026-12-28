export function seriesStats(games,name){
  if(!name||!games.length)return null;
  const list=games.slice().sort((a,b)=>a.date-b.date);
  const ratings=list.map(g=>g.players.find(p=>p.name===name)?.rating);
  const gaps=list.slice(1).map((g,i)=>(g.date-list[i].date)/3600000);
  const spanHours=(list.at(-1).date-list[0].date)/3600000;
  return {games:list.length,minRating:Math.min(...ratings),maxRating:Math.max(...ratings),
    ratingChange:ratings.at(-1)-ratings[0],spanDays:spanHours/24,first:list[0].date,last:list.at(-1).date,
    meanGapHours:gaps.length?spanHours/gaps.length:null,maxGapHours:gaps.length?Math.max(...gaps):null,
    minGapHours:gaps.length?Math.min(...gaps):null,playingDaysUTC:new Set(list.map(g=>Math.floor(g.date/86400000))).size};
}
export function purpose(name){
  return name?'personal-guidance':'rating-reference';
}
