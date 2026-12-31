// STYLE_V8.0: independent channels over the immutable V7 phase observations.
// No fitted reference, pilot gain or imputation. Each game gets one vote.
import {keys as legacyKeys} from './style-position.js?v=7';
export const phases=['opening','middle','ending'];
export const habits=['flank','pawns','castle','fianchetto'];
export const channels=['own','choice'];
export const scopes={opening:[0],middle:[1],ending:[2],after:[1,2]};
const finite=Number.isFinite;
const avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
function stamp(date){
  if(typeof date==='number')return finite(date)?date:null;
  if(typeof date!=='string')return null;
  const t=Date.parse(date.replaceAll('.','-'));
  return finite(t)?t:null;
}
function conflict(g,j){
  // TWIC 1650: Tony Zhou had Carlsen's ID. Match content, never the array index.
  return j===0&&g.date==='2026.06.17'&&/carlsen/i.test(g.players[0].name)&&
    /verdiyan/i.test(g.players[1].name)&&g.moves?.slice(0,8).join(' ')==='d2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8';
}
function observation(s,channel,k,indices){
  let n=0,sum=0;
  for(const p of indices){
    const [v,count]=s.phases[p][k][channel];
    if(finite(v)&&Number.isInteger(count)&&count>0){n+=count;sum+=v*count;}
  }
  return n?[sum/n,n]:null;
}
function rowOf(s,g,i,keys){
  const prefix=g.moves?.length>=6?g.moves.slice(0,6).join(' '):null;
  const row={i,date:stamp(g.date),j:s.j,prefix,decisions:s.decisions,clock:g.clock,values:[]};
  for(const h of habits)row.values.push(s.opening.moves===10&&s.opening[h]!=null?[+s.opening[h],1]:null);
  for(const indices of Object.values(scopes))for(const channel of channels)
    for(let k=0;k<keys.length;k++)row.values.push(observation(s,channel,k,indices));
  return row;
}
function frequency(a){
  const counts=new Map();
  for(const v of a)if(v!=null)counts.set(v,(counts.get(v)||0)+1);
  return Object.fromEntries(counts);
}
function profile(rows,keys){
  const dated=rows.every(r=>finite(r.date));
  if(dated)rows.sort((a,b)=>a.date-b.date||a.i-b.i);
  const mid=Math.floor(rows.length/2);
  let index=0;
  function stat(){
    const col=index++,all=[],early=[],late=[],openings=new Set();
    let n=0;
    rows.forEach((r,i)=>{
      const pair=r.values[col];
      if(!pair)return;
      const [x,count]=pair;
      n+=count;all.push(x);
      if(r.prefix)openings.add(r.prefix);
      if(i<mid)early.push(x);
      if(i>=rows.length-mid)late.push(x);
    });
    const half=a=>dated&&rows.length>=10&&a.length>=3?avg(a):null;
    return {mean:all.length>=5?avg(all):null,games:all.length,observations:n,
      prefixes:openings.size,halves:[half(early),half(late)],halfGames:dated?[early.length,late.length]:null};
  }
  const result={games:rows.length,dated,white:rows.filter(r=>!r.j).length,
    clocks:frequency(rows.map(r=>r.clock)),prefixes:new Set(rows.map(r=>r.prefix).filter(Boolean)).size,
    decisions:rows.reduce((n,r)=>n+r.decisions,0),habits:Object.fromEntries(habits.map(h=>[h,stat()]))};
  for(const scope of Object.keys(scopes)){
    result[scope]={};
    for(const ch of channels)result[scope][ch]=Object.fromEntries(keys.map(k=>[k,stat()]));
  }
  return result;
}
function repeat(stats){
  const a=stats.map(s=>s.halves).filter(pair=>pair.every(finite));
  const result={pairs:a.length,r:null};
  if(a.length<4)return result;
  const x=avg(a.map(v=>v[0])),y=avg(a.map(v=>v[1]));
  let xy=0,xx=0,yy=0;
  for(const [u,v] of a){xy+=(u-x)*(v-y);xx+=(u-x)**2;yy+=(v-y)**2;}
  if(xx>1e-14&&yy>1e-14)result.r=Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy)));
  return result;
}
export function analyze8(measured,games,keys=legacyKeys){
  if(measured.length!==games.length)throw Error('Неполная выборка V8.');
  const groups=new Map(),excluded=[],kept=[],all=[];
  for(const [i,m] of measured.entries()){
    const g=games[i],sides=[];
    for(const s of m.sides){
      if(conflict(g,s.j)){excluded.push({index:i,j:s.j,reason:'TWIC 1650 · Zhou, Tony / Verdiyan, Bagrat'});continue;}
      const name=g.players[s.j].name.trim(),id=name.toLowerCase();
      const r=rowOf(s,g,i,keys);
      all.push(r);
      // V7 state/reply are not inputs to V8. Preserve all counts and precision
      // for the two actual channels without retaining the whole legacy report.
      sides.push({j:s.j,opening:s.opening,decisions:s.decisions,...(s.audit?{audit:s.audit}:{}),
        phases:s.phases.map(phase=>phase.map(({own,choice})=>({own,choice})))});
      if(!id||id==='?')continue;
      if(!groups.has(id))groups.set(id,{name,rows:[]});
      groups.get(id).rows.push(r);
    }
    if(sides.length)kept.push({...m,sides,sourceIndex:i,event:g.event,round:g.round,
      prefix:g.moves?.slice(0,6),url:g.url});
  }
  const players=Object.fromEntries([...groups.values()].filter(g=>g.rows.length>=5).map(g=>[g.name,profile(g.rows,keys)]));
  const profiles=Object.values(players);
  const reliability={habits:Object.fromEntries(habits.map(h=>[h,repeat(profiles.map(p=>p.habits[h]))]))};
  for(const scope of Object.keys(scopes)){
    reliability[scope]={};
    for(const ch of channels)reliability[scope][ch]=Object.fromEntries(keys.map(k=>[k,repeat(profiles.map(p=>p[scope][ch][k]))]));
  }
  const overall=profile(all,keys);
  // Chronological halves of mixed players are not a repeatability measure.
  for(const stats of [overall.habits,...Object.keys(scopes).flatMap(s=>channels.map(c=>overall[s][c]))])
    for(const v of Object.values(stats)){delete v.halves;delete v.halfGames;}
  return {schema:'last-plan.position.v8.0',detector:'STYLE_V8.0',axes:keys,phases,excluded,
    method:{openingPlies:20,prefixPlies:6,after:['middle','ending'],withinGame:'observation-weighted',
      acrossGames:'equal',minGames:5,minSeries:10,minHalfGames:3,minPairs:4,calibrated:false},
    games:kept,summary:{overall,players,individuals:groups.size,reliability}};
}
