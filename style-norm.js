import {reference83 as ref} from './style-reference83.js?v=8.3';
import {context83} from './style-context.js?v=8.3';
import {measure81,featureKeys} from './style-features.js?v=8.4';
import {habits} from './style-v8.js?v=8.1';
import {adjust,fields,identify,stability} from './style-diagnostics.js?v=8.3';

const keys=featureKeys.slice(0,ref.coeff.length);
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
export function accumulator(g){
  const prefix=g.moves.slice(0,4).join(' '),idx=ref.openings.indexOf(prefix);
  const bins=[0,1].map(()=>keys.map(()=>[0,0,0]));
  function add(j,x,values){
    if(!x)return;
    for(const [k,b] of ref.coeff.entries()){
      if(!Number.isFinite(values[k]))continue;
      let expected=idx<0?0:b[x.length+idx];
      for(let z=0;z<x.length;z++)expected+=b[z]*x[z];
      const a=bins[j][k];
      a[0]++;a[1]+=values[k];a[2]+=expected;
    }
  }
  return {add,bins};
}
export function measure83(g,hooks){
  const a=accumulator(g);
  const sides=measure81(g,t=>a.add(t.j,context83(g,t),t.values),hooks);
  for(const s of sides)if(a.bins[s.j][0][0])s.norm=a.bins[s.j];
  return sides;
}
function profile(rows){
  const dated=rows.every(r=>Number.isFinite(r.date));
  if(dated)rows.sort((a,b)=>a.date-b.date||a.i-b.i);
  const half=Math.floor(rows.length/2),features={};
  for(const [k,key] of keys.entries()){
    const games=[];
    rows.forEach((r,i)=>{
      const [n,sum,pred]=r.norm?.[k]||[];
      if(n)games.push({i,n,raw:sum/n,expected:pred/n,delta:(sum-pred)/n});
    });
    const sample=(a,f,min)=>a.length>=min?mean(a.map(t=>t[f])):null;
    const halves=f=>dated&&half>=5?[games.filter(t=>t.i<half),games.filter(t=>t.i>=rows.length-half)]
      .map(a=>sample(a,f,3)):[null,null];
    features[key]={games:games.length,observations:games.reduce((s,t)=>s+t.n,0),
      observed:sample(games,'raw',5),expected:sample(games,'expected',5),delta:sample(games,'delta',5),
      halves:halves('delta'),rawHalves:halves('raw')};
  }
  const tag=rows[0].tag;
  return {games:rows.length,dated,tag:rows.every(r=>r.tag===tag)?tag:null,features};
}
export function report83(base,measured){
  base={...base,games:base.games.map(g=>({...g,sides:g.sides.map(s=>({...s}))}))};
  const groups=new Map();
  let positions=0;
  for(const g of base.games)for(const side of g.sides){
    const {j}=side;
    const p=g.players[j],name=p.name.trim().toLowerCase();
    if(!name||name==='?')continue;
    const norm=measured[g.sourceIndex].sides.find(t=>t.j===j).norm;
    if(norm){
      // Sparse per-game means keep the export independently auditable.
      side.context83=[];
      norm.forEach(([n,value,expected],k)=>{
        if(n)side.context83.push(k,n,+(value/n).toFixed(7),+(expected/n).toFixed(7));
      });
    }
    positions+=norm?.[0][0]||0;
    if(!groups.has(name))groups.set(name,[]);
    const ok=g.lichess&&g.clock==='600+0'&&Number.isFinite(p.rating)&&p.rating>=800&&p.rating<2200;
    groups.get(name).push({i:g.sourceIndex,date:g.date,norm,tag:ok?Math.floor(p.rating/100)*100:null});
  }
  const entries=[],raw=[],corrected=[];
  for(const [name,player] of Object.entries(base.summary.players)){
    const rows=groups.get(name.toLowerCase());
    if(!rows?.some(r=>r.norm)||rows.some(r=>r.tag===null))continue;
    const p=profile(rows);
    entries.push([name,p]);
    if(!p.tag||!p.dated||p.games<10)continue;
    const a={tag:p.tag},b={tag:p.tag};
    for(const k of habits)a[k]=b[k]=player.habits[k].halves;
    for(const k of keys){a[k]=p.features[k].rawHalves;b[k]=p.features[k].halves;}
    raw.push(a);corrected.push(b);
  }
  const tests=Object.fromEntries(keys.map(k=>[k,stability(corrected.map(t=>({tag:t.tag,pair:t[k]})))]));
  adjust(Object.values(tests));
  const panel=data=>identify(data,fields.own);
  const norm={id:'lichess-10+0-after-83',calibrated:false,referencePlayers:ref.players,
    tuple:['axisIndex','count','observedMean','expectedMean'],referencePositions:ref.positions,positions,players:Object.fromEntries(entries),tests,
    raw:panel(raw),adjusted:panel(corrected)};
  return {...base,detector:'STYLE_V8.3',schema:'last-plan.position.v8.3',norm};
}
