import {detectNeutral} from './neutral.js?v=5';
import {stability,adjust} from './style-diagnostics.js?v=8.3';

// Only events defined on a candidate board. No grade, future, or actual reply.
export const motifs92={
 fork:['Двойная атака','1.1 1.2 1.3 1.4 1.5 1.6 1.7 1.8 1.9 1.10 1.11 1.12 1.13 1.14'],
 pin:['Новая связка','1.23 1.24'],reinforce:['Усиление связки','1.31'],
 skewer:['Сквозной удар','1.34 1.35 1.36 1.37'],
 discovery:['Вскрытое нападение','1.40 1.41 1.42 1.44'],
 mateThreat:['Угроза мата в один','18.7'],shieldHit:['Нападение на прикрытие короля','16.7'],
 baseHit:['Нападение на основание цепи','13.29'],support:['Защита изолированной пешки','13.17 25.2'],
 doublePawn:['Сдвоение своих пешек','13.6'],passed:['Продвижение проходной или превращение','19.4'],
 post:['Форпост','14.3'],file:['Ладья на открытой вертикали','14.11 15.1'],
 seventh:['Вторжение ладьи на седьмую','14.12 15.6 14.13 24.27'],
 battery:['Связь ферзя с ладьёй или слоном','14.21 14.22'],
 open:['Открытие вертикали или диагонали','15.4 15.9'],
 centralKing:['Централизация короля в эндшпиле','14.18']
};
const byId=new Map(Object.entries(motifs92).flatMap(([k,[,ids]])=>ids.split(' ').map(id=>[id,k])));
export function label92(fen,uci,ply){
 const tags={};
 for(const {id} of detectNeutral(fen,uci,{ply})){
   const k=byId.get(id);
   if(k)(tags[k]??=[]).push(id);
 }
 return tags;
}
export function contrast92(bin,k,values,index){
 const valid=values.filter(x=>typeof x==='boolean'),yes=valid.filter(Boolean).length;
 if(!yes||yes===valid.length||typeof values[index]!=='boolean')return;
 (bin.details??={})[k]??=[];
 bin.details[k].push([+values[index],yes/valid.length]);
}
export function observe92({c,i,options,u,bin}){
 const fen=c.fen(),tags=options.map(x=>label92(fen,x.uci,i));
 const chosen=options.findIndex(x=>x.uci===u);
 for(const k of Object.keys(motifs92))contrast92(bin,k,tags.map(t=>!!t[k]),chosen);
 return tags;
}
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const stamp=t=>typeof t==='string'?Date.parse(t.replaceAll('.','-')):t;
export function summarize92(rows,labels){
 const players=[],overall={},tests={};
 const keys=Object.keys(labels);
 for(const k of keys)overall[k]={n:0,chosen:0,expected:0,players:0};
 for(const [name,list] of rows){
   const dated=list.every(t=>Number.isFinite(stamp(t.date)));
   const ordered=dated?[...list].sort((a,b)=>stamp(a.date)-stamp(b.date)):list;
   const h=Math.floor(list.length/2),metrics={};
   const tag=dated&&h>=5&&list.every(t=>t.band===list[0].band)?list[0].band:null;
   for(const k of keys){
     const score=a=>a.flatMap(t=>t.details?.[k]?[avg(t.details[k].map(([v,f])=>v-f))]:[]);
     const half=a=>{const x=score(a);return x.length>=3&&tag?avg(x):null;};
     const all=score(list),events=list.flatMap(t=>t.details?.[k]||[]);
     const n=events.length,chosen=events.reduce((a,x)=>a+x[0],0),expected=events.reduce((a,x)=>a+x[1],0);
     const pair=[half(ordered.slice(0,h)),half(ordered.slice(list.length-h))];
     metrics[k]={n,chosen,expected,games:all.length,delta:all.length>=5&&n>=8?avg(all):null,pair};
     const sum=overall[k];sum.n+=n;sum.chosen+=chosen;sum.expected+=expected;sum.players+=+(n>0);
   }
   players.push([name,{tag,metrics}]);
 }
 for(const k of keys)tests[k]=stability(players.map(([,p])=>({tag:p.tag,pair:p.metrics[k].pair})).filter(t=>t.tag),999);
 adjust(Object.values(tests));
 return {overall,tests,players:Object.fromEntries(players)};
}
