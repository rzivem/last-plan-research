import {stability,adjust,overlaps,identify} from './style-diagnostics.js?v=8.3';
import {habits} from './style-v8.js?v=8.1';

// Each index is a fixed, equal-weight mean of opportunity differences.
// A missing component invalidates that index, including in either half.
export const definitions={
  attack:['Атака короля','local','force','storm'],
  activity:['Активность','local','mobility','invasion'],
  pressure:['Давление','local','restrict','weak'],
  dynamic:['Динамичность','local','breaks','tension'],
  territory:['Пространство · контроль','local','ground','foothold'],
  advance:['Продвижение пешек','local','advance'],
  defense:['Позиционная защита','local','guard','cover'],
  risk:['Риск','pv','exposure','concession'],
  simplify:['Упрощение','pv','offer','trade'],
  material:['Выигрыш материала','pv','gain'],
  initiative:['Инициатива · шахи','event','check'],
  patience:['Сохранение пешечного контакта','event','wait'],
  persistence:['Давление на ту же цель','series','pursuit'],
  counter:['Контригра при худшей оценке','series','counter']
};
export const panel86=['activity','pressure','dynamic','territory','advance'];
export const finite=Number.isFinite;
export const mean=a=>a.length&&a.every(finite)?a.reduce((s,x)=>s+x,0)/a.length:null;
const time=d=>typeof d==='string'?Date.parse(d.replaceAll('.','-')):d;
export function groupGames(base,extra){
  const map=new Map();
  for(const g of base.games)for(const {j,opportunity} of g.sides){
    const p=g.players[j],name=p.name.trim().toLowerCase();
    const tag=g.lichess?(finite(p.rating)?'l'+Math.floor(p.rating/100):null):'other';
    if(!map.has(name))map.set(name,[]);
    map.get(name).push({j,i:g.sourceIndex,date:time(g.date),tag,prefix:g.prefix,
      data:extra[g.sourceIndex][j],opportunity});
  }
  return Object.entries(base.summary.players).map(([name,p])=>{
    const rows=map.get(name.toLowerCase()),tag=rows[0].tag;
    if(p.dated)rows.sort((a,b)=>a.date-b.date||a.i-b.i);
    return {name,p,rows,tag:p.dated&&rows.length>=10&&rows.every(r=>r.tag===tag)?tag:null};
  });
}
export function eventRate(rows,key){
  const n=Math.floor(rows.length/2),all=[],first=[],last=[];
  let count=0;
  rows.forEach(({data},i)=>{
    const [a,b]=data[key]||[];
    if(!a)return;
    count+=a;all.push(b/a);
    if(i<n)first.push(b/a);
    if(i>=rows.length-n)last.push(b/a);
  });
  return {games:all.length,n:count,rate:all.length>=5?mean(all):null,
    halves:[first,last].map(x=>n>=5&&x.length>=3?mean(x):null)};
}
export function combine(parts,field){
  return {value:mean(parts.map(t=>t[field])),minGames:Math.min(...parts.map(t=>t.games)),
    minN:Math.min(...parts.map(t=>t.n)),halves:[0,1].map(i=>mean(parts.map(t=>t.halves[i])))};
}
function axesFor(base,{name,rows,tag}){
  return Object.fromEntries(Object.entries(definitions).map(([key,[,kind,...parts]])=>{
    const t=parts.map(k=>kind==='event'?eventRate(rows,k):kind==='series'?
      base.sequences.byLength[2].players[name][k]:base.opportunities[kind].players[name][k]);
    const v=combine(t,['event','series'].includes(kind)?'rate':'delta');
    if(!tag)v.halves=[null,null];
    return [key,v];
  }));
}
// A color + first-six-ply line seen in half one cannot appear in half two.
// Match players for both versions; chronology is never re-split after removal.
export function novelSpace(rows,axes){
  const n=Math.floor(rows.length/2),prefix=r=>r.prefix?.length===6?r.j+' '+r.prefix.join(' '):null;
  const seen=new Set(rows.slice(0,n).map(prefix));
  const later=rows.slice(rows.length-n).filter(r=>prefix(r)&&!seen.has(prefix(r)));
  const avg=(list,key)=>{
    const k=axes.indexOf(key),v=[];
    for(const {opportunity:a} of list)for(let i=0;i<a.length;i+=6)
      if(a[i]===0&&a[i+1]===k&&a[i+2])v.push((a[i+3]-a[i+4])/a[i+2]);
    return v.length>=3?mean(v):null;
  };
  return {games:later.length,territory:mean(['ground','foothold'].map(k=>avg(later,k))),advance:avg(later,'advance')};
}
export function report86(base,extra){
  const groups=groupGames(base,extra),pairs=[],profiles=[],checks=[];
  const keys=Object.keys(definitions);
  for(const g of groups){
    const {name,tag,p,rows}=g,axes=axesFor(base,g);
    profiles.push([name,axes]);
    if(!tag)continue;
    const pair={tag};
    for(const k of keys)pair[k]=axes[k].halves;
    for(const k of habits)pair[k]=p.habits[k].halves;
    pairs.push(pair);
    checks.push({pair,novel:novelSpace(rows,base.axes)});
  }
  const tests=Object.fromEntries(keys.map(k=>[k,stability(pairs.map(t=>({tag:t.tag,pair:t[k]})))]));
  adjust(Object.values(tests));
  const novelty={};
  for(const k of ['territory','advance']){
    const both=checks.filter(t=>finite(t.novel[k])&&t.pair[k].every(finite));
    const matched=stability(both.map(t=>({tag:t.pair.tag,pair:t.pair[k]})));
    const unseen=stability(both.map(t=>({tag:t.pair.tag,pair:[t.pair[k][0],t.novel[k]]})));
    novelty[k]={matched,unseen};
  }
  const links=overlaps(pairs,keys);
  const related=links.filter(t=>t.candidate||[['activity','pressure'],['risk','material'],['territory','advance'],
    ['persistence','counter']].some(set=>set.includes(t.a)&&set.includes(t.b)));
  const strategy={definitions,calibrated:false,players:Object.fromEntries(profiles),tests,novelty,
    checkedPairs:links.length,related,recognition:identify(pairs,panel86),panel:panel86,eventKeys:['check','wait']};
  const games=base.games.map(g=>({...g,sides:g.sides.map(s=>{
    const e=extra[g.sourceIndex][s.j];
    return {...s,events86:strategy.eventKeys.flatMap(k=>e[k]||[0,0])};
  })}));
  return {...base,games,strategy,schema:'last-plan.position.v8.6',detector:'STYLE_V8.6'};
}
