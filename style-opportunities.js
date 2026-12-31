import {measure83} from './style-norm.js?v=8.4';
import {exchangeAfter,VAL} from './style-v6.js?v=8.4';
import {featureKeys} from './style-features.js?v=8.4';

const square=i=>'abcdefgh'[i&7]+(8-(i>>4));
const thresholds=[.4,1,1,2/12,1,1,1,1,1,2/6,1/4,1,1,1,2/12,1/5,1/2,1/5,1,1,1,1,1];
export const chanceKeys=featureKeys.slice(0,17);
const bins=()=>featureKeys.map(()=>[0,0,0,0]);
export function tally(bin,choices,played,count){
  if(choices.length<2||!played)return;
  for(let k=0;k<count;k++){
    const v=played[k],threshold=thresholds[k];
    if(!Number.isFinite(v))continue;
    let n=0,yes=0;
    for(const a of choices)if(Number.isFinite(a[k])){n++;if(a[k]>=threshold)yes++;}
    if(!yes||yes===n)continue;
    const t=bin[k],used=v>=threshold;
    t[0]++;t[1]+=+used;t[2]+=yes/n;
    if(used)t[3]+=v;
  }
}
function inspect({c,m,j,pre,legal,recap,options,ctx,describe,features},out){
  const row=out[j],screened=[],engine=[];
  let actual,shown;
  row.verified++;
  for(const x of legal){
    if(recap(x))continue;
    const pv=options.includes(x);
    c._makeMove(x);
    try{
      // SEE on the destination only. Pawn doubles can allow en passant.
      const net=x.piece==='k'||(!(x.flags&4)&&!c.isAttacked(square(x.to),c.turn()))
        ?(VAL[x.captured]||0)+(x.promotion?VAL[x.promotion]-1:0):exchangeAfter(c,x);
      if(net===null)row.unknown++;
      if(!pv&&(net===null||net<0))continue;
      const v=features(c,pre,describe(c),x,ctx,net);
      if(net!==null&&net>=0){screened.push(v);if(x===m)actual=v;}
      if(pv){engine.push(v);if(x===m)shown=v;}
    }finally{c._undoMove();}
  }
  if(actual&&screened.length>=2)row.screened++;
  if(shown&&engine.length>=2)row.engine++;
  tally(row.local,screened,actual,chanceKeys.length);
  tally(row.pv,engine,shown,featureKeys.length);
}
export function measure84(g,after){
  const rows=[0,1].map(()=>({verified:0,screened:0,engine:0,unknown:0,local:bins(),pv:bins()}));
  const sides=measure83(g,{before:event=>inspect(event,rows),after});
  for(const side of sides)side.opportunity=rows[side.j];
  return sides;
}

import {series,evaluateSeries} from './style-series.js?v=8.4';
function pack(row){
  const out=[];
  for(const [ch,list] of [row.local,row.pv].entries())list.forEach(([n,y,e,v],i)=>{
    if(n)out.push(ch,i,n,y,+e.toFixed(5),+v.toFixed(5));
  });
  return out;
}
export function report84(base,measured){
  const data=series(base,measured,'opportunity',pack);
  const audit={verified:0,screened:0,engine:0,unknown:0};
  for(const {value} of data.all)for(const k in audit)audit[k]+=value[k];
  const opportunities={audit,thresholds,tuple:['channel','axisIndex','opportunities','used','expectedSum','intensitySum'],
    channels:['local','pv'],afterOpening:true,
    local:evaluateSeries(data,chanceKeys,['force','mobility','breaks','ground','advance','restrict','weak','storm'],(v,k)=>v.local[k],true),
    pv:evaluateSeries(data,featureKeys,['force','mobility','ground','trade'],(v,k)=>v.pv[k],true)};
  return {...base,games:data.games,opportunities,detector:'STYLE_V8.4',schema:'last-plan.position.v8.4'};
}
