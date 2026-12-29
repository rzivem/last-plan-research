import {Chess} from './vendor/chess.js';

export const quotas={reverse:200,unstable:100,mixed:100,multiPV:200,knownControl:150,cleanControl:150};
const stages=[16,18,20,22];
function hash(s){
  let h=2166136261;
  for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);
  return h>>>0;
}
// Round-robin across rating bands, then across phase and loss within a band.
function sample(list,n){
  const bands=new Map();
  for(const x of list){
    if(!bands.has(x.band))bands.set(x.band,new Map());
    const cells=bands.get(x.band);
    if(!cells.has(x.cell))cells.set(x.cell,[]);
    cells.get(x.cell).push(x);
  }
  const groups=[...bands].sort(([a],[b])=>a-b).map(([band,cells])=>{
    const bins=[...cells].sort(([a],[b])=>hash(band+a)-hash(band+b)).map(([,bin])=>
      bin.sort((a,b)=>a.rank-b.rank||a.key.localeCompare(b.key)));
    const q=[];
    while(bins.length){
      const bin=bins.shift();q.push(bin.pop());if(bin.length)bins.push(bin);
    }
    return q;
  });
  const result=[];
  while(groups.length&&result.length<n){
    const q=groups.shift();result.push(q.shift());if(q.length)groups.push(q);
  }
  return result;
}
export function selectChecks(rows){
  const pools=Object.fromEntries(Object.keys(quotas).map(k=>[k,[]]));
  const counts={strict:0,probable:0};
  for(const r of rows)for(const g of r.pending)for(const x of g.auditPlan.checks){
    const key=g.id+'/'+x.i,loss=x.before?.loss||0;
    const item={x,key,band:Math.floor(g.players[x.i%2].rating/100),
      cell:x.phase+'/'+(loss>=15?3:loss>=10?2:loss>=5?1:0)};
    const candidate=x.reasons.find(k=>k==='strict'||k==='probable');
    if(candidate){x.stratum=candidate;counts[candidate]++;continue;}
    for(const k of x.reasons)if(pools[k])pools[k].push({...item,rank:hash(k+key)});
  }
  for(const [k,n] of Object.entries(quotas)){
    const chosen=sample(pools[k].filter(t=>!t.x.stratum),n);
    counts[k]=chosen.length;
    for(const {x} of chosen)x.stratum=k;
  }
  for(const r of rows)for(const g of r.pending){
    const p=g.auditPlan;
    p.checks=p.checks.filter(x=>x.stratum);
    p.requests=[...new Set(p.checks.flatMap(x=>x.indices))].map(i=>({i,d:16}));
  }
  return counts;
}

// Original reports determine eligibility. Prior audits supply engine work only.
export function mergeReports(rows){
  const ids=new Map(),history=new Map();
  for(const row of rows)for(const g of row.pending){
    const a=g.savedAnalysis,prior=ids.get(g.id);
    if(prior&&JSON.stringify(prior.moves)!==JSON.stringify(g.moves))throw Error('Разные ходы для партии '+g.id);
    if(a.audit?.version===1&&Array.isArray(a.audit.positions)){
      const map=history.get(g.id)||new Map();history.set(g.id,map);
      for(const p of a.audit.positions){
        const i=p.i;
        if(!Number.isInteger(i)||i<0||i>g.moves.length||!Array.isArray(p.passes))continue;
        map.set(i,[...(map.get(i)||[]),...p.passes]);
        if(p.original?.mpv?.length&&Number.isFinite(p.original.whiteCp)){
          for(const k of ['whiteCp','best','mpv','depth','pv','mpvDepths','engineBest'])
            (a[k]??=Array(g.moves.length+1).fill(null))[i]=p.original[k]??null;
        }
      }
      delete a.audit;
      if(!prior)ids.set(g.id,g);
    }else if(!prior||history.has(g.id))ids.set(g.id,g);
  }
  for(const row of rows){
    row.pending=row.pending.filter(g=>ids.get(g.id)===g);
    row.options.count=row.pending.length;row.options.auditMode='extended';
    delete row.batch;
  }
  const kept=rows.filter(r=>r.pending.length);
  rows.splice(0,rows.length,...kept);
  if(rows.length>1){
    const batch=rows.map(r=>({id:r.id,name:r.fileName,count:r.options.count}));
    for(const r of rows)r.batch=batch;
  }
  return history;
}
export function reusable(passes,fen){
  if(!passes?.length)return;
  const legal=new Set(new Chess(fen).moves({verbose:true}).map(m=>m.lan));
  return passes.filter(p=>p&&Number.isInteger(p.depth)&&p.depth>=16&&p.depth<=99&&
    p.best===p.engineBest&&p.best===p.pv?.[0]&&Array.isArray(p.pv)&&p.pv.length<=7&&
    Array.isArray(p.mpv)&&p.mpv.length===Math.min(5,legal.size)&&p.mpv[0]?.[0]===p.best&&p.mpv[0]?.[1]===p.cp&&
    p.mpv.every((x,j)=>Array.isArray(x)&&legal.has(x[0])&&Number.isFinite(x[1])&&Math.abs(x[1])<=100000&&
      (!j||x[1]<=p.mpv[j-1][1])&&p.mpvDepths?.[j]===p.depth)&&new Set(p.mpv.map(x=>x[0])).size===p.mpv.length)
    .sort((a,b)=>b.depth-a.depth)[0];
}
function material(e){
  const m=e?.material;
  if(!m)return e?.cause??'none';
  return m.candidate||m.status;
}
export function disputed(x){
  return material(x.before)!==material(x.after)||x.flags.some(k=>['evaluation','loss','removed','new'].includes(k));
}
export function nextStage(checks,previous,results,depth){
  const d=stages[stages.indexOf(depth)+1],indices=new Set();
  if(!d)return [];
  for(const [j,x] of checks.entries()){
    if(x.requested===false||!disputed(x))continue;
    const old=previous?.[j];
    if(old&&(!disputed(old)||material(old.after)===material(x.after)&&
      Math.abs((old.after?.loss||0)-(x.after?.loss||0))<5&&
      x.indices.every(i=>results[i].used?.depth>=depth)))continue;
    if(d===22&&Math.max(x.before?.loss||0,x.after?.loss||0)<15)continue;
    for(const i of x.indices)if(!(results[i].used?.depth>=d))indices.add(i);
  }
  return [...indices].map(i=>({i,d}));
}
