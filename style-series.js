import {habits} from './style-v8.js?v=8.1';
import {stability,adjust,identify,fields} from './style-diagnostics.js?v=8.3';

const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const complete=p=>p?.length===2&&p.every(Number.isFinite);
function stamp(d){
  return typeof d==='string'?Date.parse(d.replaceAll('.','-')):d;
}
// Always index through the retained sides, so excluded identities never leak
// back in. Preserve empty games when forming chronological halves.
export function series(base,measured,property,pack){
  const groups=new Map(),all=[];
  const games=base.games.map(g=>{
    const sides=g.sides.map(s=>{
      const p=g.players[s.j],name=p.name.trim().toLowerCase();
      const value=measured[g.sourceIndex].sides.find(t=>t.j===s.j)[property];
      const tag=g.lichess?(Number.isFinite(p.rating)?'l'+Math.floor(p.rating/100):null):'other';
      const row={value,tag,date:stamp(g.date),i:g.sourceIndex};
      all.push(row);
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(row);
      return {...s,[property]:pack(value)};
    });
    return {...g,sides};
  });
  const players=Object.entries(base.summary.players).map(([name,p])=>{
    const rows=groups.get(name.toLowerCase()),tag=rows[0].tag;
    if(p.dated)rows.sort((a,b)=>a.date-b.date||a.i-b.i);
    return {name,p,rows,tag:p.dated&&rows.length>=10&&rows.every(r=>r.tag===tag)?tag:null};
  });
  return {games,players,all};
}
// Tuple: opportunities, acted, sum of null-model frequencies, intensity sum.
// Each game contributes once. Eligibility uses the full chronological split.
export function summarize(rows,k,get,paired){
  const half=Math.floor(rows.length/2),early=[],late=[],scores=[],excess=[];
  let n=0,used=0,intensity=0;
  rows.forEach(({value},i)=>{
    const t=get(value,k);
    if(!t?.[0])return;
    n+=t[0];used+=t[1];intensity+=t[3]||0;
    const rate=t[1]/t[0],delta=rate-t[2]/t[0];
    scores.push(rate);excess.push(delta);
    if(i<half)early.push(paired?delta:rate);
    if(i>=rows.length-half)late.push(paired?delta:rate);
  });
  const split=a=>half>=5&&a.length>=3?avg(a):null;
  return {n,used,games:scores.length,rate:scores.length>=5?avg(scores):null,
    delta:paired&&scores.length>=5?avg(excess):null,intensity:paired&&used?intensity/used:null,
    halves:[split(early),split(late)]};
}
export function evaluateSeries(data,keys,panel,get,paired){
  const profile=rows=>Object.fromEntries(keys.map((k,i)=>[k,summarize(rows,i,get,paired)]));
  const overall=profile(data.all);
  for(const s of Object.values(overall))delete s.halves;
  const players={},rows=[],controls=[],corrected=[];
  for(const {name,p,tag,rows:games} of data.players){
    const features=profile(games);
    Object.defineProperty(players,name,{value:features,enumerable:true});
    if(!tag)for(const t of Object.values(features))t.halves=[null,null];
    if(!tag)continue;
    const row={tag},control={tag};
    for(const k of habits)row[k]=control[k]=p.habits[k].halves;
    for(const k of keys)row[k]=features[k].halves;
    rows.push(row);
    for(const k of fields.own)control[k]=p.after.own[k].halves;
    if(panel.every(k=>complete(row[k]))&&fields.own.every(k=>complete(control[k]))){
      controls.push(control);corrected.push(row);
    }
  }
  const tests=Object.fromEntries(keys.map(k=>[k,stability(rows.map(t=>({tag:t.tag,pair:t[k]})))]));
  adjust(Object.values(tests));
  return {overall,players,tests,panel,recognition:identify(corrected,panel),control:identify(controls,fields.own)};
}
