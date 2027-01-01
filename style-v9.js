import {local9,pv9} from './style-reference9.js?v=9';
import {reference88} from './style-reference88.js?v=8.8';
import {collect9} from './style-risk9.js?v=9';
import {stability,adjust} from './style-diagnostics.js?v=8.3';

export const axes9={
 attack:['Атака','force','storm','lines'],active:['Активность','mobility','invasion','release'],
 pressure:['Давление','weak','bind','restrict'],dynamic:['Динамичность','breaks','files','tension'],
 space:['Пространство','ground','foothold','advance'],defense:['Защита','guard','cover'],
 risk:['Риск','exposure','replies','pawnCost','pieceCost'],
 simplify:['Размены','trade','offer'],material:['Взятие материала','gain']
};
export const riskLabels={exposure:'Открытие короля',replies:'Допуск контригры',pawnCost:'Пешечная уступка',pieceCost:'Уступка фигурой'};
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const finite=Number.isFinite;
export function metric9(row,ref,model=null){
 const [center,unit]=ref,{games=0,n=0,delta=null,halves=[]}=row||{};
 const adjusted=!!model,scale=adjusted?Math.sqrt(reference88.models[row.key].player):unit;
 const pair=(adjusted?model.halves:halves).map(x=>finite(x)?x-(adjusted?0:center):null);
 const same=pair.length===2&&pair.every(finite)?pair[0]*pair[1]>0:null;
 const result={games,n,pair,same,source:adjusted?'adjusted':'pooled',z:null,weight:0};
 if(games<5||n<8||!finite(delta)||!scale||adjusted&&!finite(model.residual))return result;
 const weight=(adjusted?model.weight:games/(games+15))*n/(n+12)*(same===false?.35:same===null?.55:1);
 return {...result,weight,z:Math.max(-3,Math.min(3,(adjusted?model.residual:delta-center)/scale))*weight};
}
function pvMetric(rows,k,dated){
 const half=Math.floor(rows.length/2);
 const means=a=>a.map(x=>x.metrics[k]).filter(Boolean).map(avg);
 const part=a=>dated&&means(a).length>=3?avg(means(a)):null;
 const values=means(rows);
 return {games:values.length,n:rows.reduce((s,x)=>s+(x.metrics[k]?.length||0),0),
   delta:values.length?avg(values):null,halves:[part(rows.slice(0,half)),part(rows.slice(rows.length-half))]};
}
export function axis9(keys,metrics,risk=false){
 const available=keys.filter(k=>finite(metrics[k]?.z));
 const groups=risk?[['exposure'],['replies'],['pawnCost','pieceCost']]:keys.map(k=>[k]);
 const blocks=groups.map(g=>g.filter(k=>available.includes(k))).filter(a=>a.length);
 const weight=blocks.reduce((s,g)=>s+avg(g.map(k=>metrics[k].weight)),0)/groups.length;
 const empty={score:null,weight,available};
 if(!blocks.length||risk&&blocks.length<2)return empty;
 const z=avg(blocks.map(g=>avg(g.map(k=>metrics[k].z))));
 return {...empty,score:+(5+5*Math.tanh(.38*z)).toFixed(2)};
}
export function assemble9(base,{rows,audit}){
 const entries=[],tags=new Map();
 for(const [name,p] of Object.entries(base.summary.players)){
   const list=rows.get(name.trim().toLowerCase())||[];
   const date=t=>typeof t==='string'?Date.parse(t.replaceAll('.','-')):t;
   const dated=p.dated&&list.every(t=>finite(date(t.date)));
   if(dated)list.sort((a,b)=>date(a.date)-date(b.date));
   const metrics={},adjusted=base.reliability88.players[name],local=base.opportunities.local.players[name];
   for(const [key,ref] of Object.entries(local9))metrics[key]=metric9({...local?.[key],key},ref,adjusted?.[key]);
   for(const [key,ref] of Object.entries(pv9))metrics[key]=metric9(pvMetric(list,key,dated),ref);
   const axes=Object.fromEntries(Object.entries(axes9).map(([k,[,...keys]])=>[k,axis9(keys,metrics,k==='risk')]));
   entries.push([name,{games:p.games,axes,metrics,reference:adjusted?'lichess-adjusted':'external-comparison'}]);
   const bands=new Set(list.map(t=>t.band));
   if(bands.size===1&&dated&&list.length>=10)tags.set(name,list[0].band);
 }
 const tests={};
 for(const [key,[,...keys]] of Object.entries(axes9)){
   const pairs=[];
   for(const [name,p] of entries){
     if(!tags.get(name))continue;
     const valid=keys.filter(k=>p.metrics[k].pair.length===2&&p.metrics[k].pair.every(finite)&&finite(p.metrics[k].z));
     if(!valid.length)continue;
     const pair=[0,1].map(i=>{
       const half=Object.fromEntries(valid.map(k=>{
         const t=p.metrics[k],unit=t.source==='adjusted'?Math.sqrt(reference88.models[k].player):(local9[k]||pv9[k])[1];
         return [k,{z:t.pair[i]/unit,weight:1}];
       }));
       return axis9(keys,half,key==='risk').score;
     });
     pairs.push({tag:tags.get(name),pair});
   }
   tests[key]=stability(pairs);
 }
 adjust(Object.values(tests));
 return {...base,schema:'last-plan.position.v9.0',detector:'STYLE_V9.0',
   style9:{experimental:true,players:Object.fromEntries(entries),tests,audit}};
}
export async function report9(base,games,pilot,active,status){
 const data=await collect9(base,games,pilot,active,status);
 return data?assemble9(base,data):null;
}
