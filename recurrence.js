// One primary cause per decision. Periods follow actual game end times.
// Descriptive Wilson interval across games, never across correlated moves.
function interval(hits,n){
  if(!n)return null;
  const z=1.96,p=hits/n,k=z*z/n,center=p+k/2;
  const delta=z*Math.sqrt((p*(1-p)+k/4)/n);
  return [Math.max(0,100*(center-delta)/(1+k)),Math.min(100,100*(center+delta)/(1+k))];
}
function stats(rows,cause){
  let games=0,errors=0,measured=0,opportunities=0,opportunityGames=0,weight=0;
  for(const {row} of rows){
    const hits=row.errors.filter(e=>e.cause===cause);
    const n=row.counts[cause]||0;
    opportunities+=n;
    if(n)opportunityGames++;
    if(hits.length)games++;
    errors+=hits.length;
    for(const e of hits){weight+=e.weight;if(e.measured)measured++;}
  }
  return {total:rows.length,gameShare95:interval(games,rows.length),games,errors,weight,measured,opportunities,opportunityGames,
    rate:opportunities?100*measured/opportunities:null};
}
function patterns(rows){
  const map=new Map();
  for(const {g,row} of rows)for(const e of row.errors){
    if(e.group==='theory'||['unknown','endError'].includes(e.cause))continue;
    const i=e.ply;
    function add(kind,key,moves){
      const id=JSON.stringify([kind,row.color,e.cause,key]);
      if(!map.has(id))map.set(id,{kind,cause:e.cause,color:row.color,key,moves,hits:[]});
      const p=map.get(id);
      if(p.hits.at(-1)?.id!==g.id)p.hits.push({id:g.id,ply:i});
    }
    if(e.position)add('position',[e.position,e.played],g.san[i]);
    // Same player's last two moves, same actual reply. Allows the
    // opponent's intervening move to differ. This is a motif, not a FEN.
    if(i>=2&&g.moves[i+1]&&e.reply===g.moves[i+1])
      add('sequence',[g.moves[i-2],e.played,e.reply],g.san[i-2]+' … '+g.san[i]+' '+g.san[i+1]);
  }
  return [...map.values()].filter(p=>p.hits.length>=2).sort((a,b)=>b.hits.length-a.hits.length);
}
export function recurrence(obs,repeated,band,chains=[]){
  const rows=[],peers=[],matchedRows=[];
  for(const [g,i] of obs){
    const row=g.sides[i].weaknesses,other=g.sides[1-i].weaknesses;
    rows.push({g,row});
    if(row.version===other.version&&band(g.players[i].rating)[0]===band(g.players[1-i].rating)[0])
      {peers.push({g,row:other});matchedRows.push({g,row});}
  }
  rows.sort((a,b)=>a.g.date-b.g.date);
  const mid=Math.floor(rows.length/2),early=rows.slice(0,mid),late=rows.slice(mid);
  const span=a=>({games:a.length,from:a[0]?.g.date??null,to:a.at(-1)?.g.date??null});
  const causes=repeated.filter(r=>r.cause!=='endError').map(({cause,label})=>{
    const all=stats(rows,cause),first=stats(early,cause),last=stats(late,cause),peer=stats(peers,cause);
    const matched=stats(matchedRows,cause);
    const episodes=all.errors-chains.filter(x=>x.key.startsWith(cause+'/')).reduce((n,x)=>n+x.plies.length-1,0);
    return {cause,label,all,first,last,peer,matched,episodes,
      differencePP:matched.rate===null||peer.rate===null?null:matched.rate-peer.rate,
      bothPeriods:first.games>0&&last.games>0,
      support:first.games>=2&&last.games>=2?'repeatedBoth':first.games&&last.games?'both':'one'};
  });
  return {early:span(early),late:span(late),peerGames:peers.length,causes,patterns:patterns(rows)};
}
