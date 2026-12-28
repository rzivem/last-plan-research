import {CAUSES} from './weaknesses.js?v=8';

// One row per player-game. The same scoring function is used for the
// reference cohort and individual players. Never pool players for recurrence.
export const families={
  awareness:'Тактическая внимательность',tactics:'Реализация тактики',
  position:'Развитие, активность и структура',material:'Размены, материал и эндшпиль',king:'Безопасность короля'
};
const merge={opening:'position',activity:'position',pawns:'position',ending:'material'};
const family=e=>e.cause==='endError'?'unknown':merge[e.group]||e.group;
export const reference={
  version:1,clock:'600',games:350,players:700,perBand:50,range:[600,1299],cap:4,
  method:'Primary cause only. Sum practical losses per family per player-game capped at 4, per 100 decisions. Linear fit of seven equal-weight bands. Exploratory 95% percentile interval by game within band, 4000 resamples.',
  awareness:{mean:5.69826214,slope:-.54589177,interval:[-.76326,-.33293],rates:[7.57,6.69,6.67,4.67,5.50,4.38,4.40]}
};
const auditLabels={materialLossV7:'Потеря материала в продолжении',missedGainV7:'Упущенная материальная выгода',pawnLossV7:'Вероятная потеря единицы материала',missedPawnV7:'Вероятный недобор единицы материала'};
const tips={
  ignoredThreat:'После хода соперника проверь, какая фигура осталась под ударом.',
  hanging:'Перед ходом проверь, может ли соперник выгодно взять фигуру на новом поле.',
  fork:'Перед ходом проверь двойные удары соперника, особенно шах с нападением на фигуру.',
  pin:'Проверь, сможет ли защитник двигаться после связки.',
  skewer:'Проверь, какие фигуры стоят за королём или ферзём на одной линии.',
  discovery:'Проверь, какие линии откроются после отхода фигуры соперника.',
  missedMaterial:'Проверь все взятия и досчитай размен до конца.',
  awareness:'После намеченного хода найди самый опасный шах, взятие и угрозу соперника.',
  tactics:'Перед спокойным ходом рассмотри свои шахи, взятия и двойные удары.',
  king:'Проверь форсированные шахи соперника и свободные поля для короля.',
  material:'Сравни остаток материала и активность фигур после размена.',
  position:'Сравни активность фигур и защищённость пешек после двух ходов-кандидатов.'
};
const zero=()=>Object.fromEntries(Object.keys(families).map(k=>[k,0]));
export function scores(rows){
  const sums=zero(),critical={defense:0,advantage:0};
  let decisions=0;
  for(const row of rows){
    decisions+=row.decisions;
    const game=zero();
    for(const e of row.errors){
      if(Object.hasOwn(critical,e.critical))critical[e.critical]++;
      const k=family(e);
      if(Object.hasOwn(game,k))game[k]+=e.realization.practicalWeight;
    }
    for(const k in sums)sums[k]+=Math.min(reference.cap,game[k]);
  }
  const rates=Object.fromEntries(Object.entries(sums).map(([k,v])=>[k,decisions?100*v/decisions:null]));
  return {playerGames:rows.length,decisions,critical,rates};
}

function repeatStats(list){
  const recent=list.slice(0,20),causes=new Map(),mid=Math.ceil(recent.length/2);
  for(const [index,{row,id}] of recent.entries()){
    const hits=new Map();
    for(const e of row.errors){
      const k=family(e);
      if(!Object.hasOwn(families,k))continue;
      if(!hits.has(e.cause)||hits.get(e.cause).realization.practicalWeight<e.realization.practicalWeight)hits.set(e.cause,e);
    }
    for(const [cause,e] of hits){
      const k=family(e);
      if(!causes.has(cause))causes.set(cause,{cause,family:k,label:auditLabels[cause]??CAUSES[cause][1],tip:tips[cause]||tips[k],
        games:0,recent:0,older:0,score:0,examples:[]});
      const p=causes.get(cause);
      p.games++;p[index<mid?'recent':'older']++;
      const severity=Math.min(reference.cap,e.realization.practicalWeight);
      p.score+=severity*2**(-index/10);
      p.examples.push({id,ply:e.ply,severity});
    }
  }
  for(const p of causes.values()){
    p.support=p.games>=3&&p.recent&&p.older?'persistent':p.games>=2&&p.recent?'emerging':'isolated';
    p.examples.sort((a,b)=>b.severity-a.severity);
  }
  return [...causes.values()].filter(p=>p.games>=2&&p.recent).sort((a,b)=>
    Number(b.support==='persistent')-Number(a.support==='persistent')||b.score-a.score);
}

export function personal(entries,rating=null){
  const seen=new Set(),list=entries.filter(x=>x.row&&x.row.decisions>0).sort((a,b)=>b.date-a.date)
    .filter(x=>x.id==null||(!seen.has(x.id)&&seen.add(x.id))).slice(0,100);
  const recent=list.slice(0,20),priorities=repeatStats(recent);
  const out={games:recent.length,priorities,benchmark:null,reason:'control'};
  const timed=list.filter(x=>x.eligible&&Number.isFinite(x.rating));
  if(!timed.length)return out;
  const band=Math.floor((rating??timed[0].rating)/100)*100;
  if(!(band>=600&&band<=1200))return {...out,reason:'outside'};
  const matched=timed.filter(x=>Math.floor(x.rating/100)*100===band).slice(0,20);
  const sample=scores(matched.map(x=>x.row));
  const trend=reference.awareness;
  const current=trend.mean+(band/100-9)*trend.slope,next=band<1200?current+trend.slope:null;
  const b={band,games:matched.length,decisions:sample.decisions,current,next,observed:sample.rates.awareness};
  out.benchmark=b;
  out.reason=next===null?'upperBound':matched.length<10||sample.decisions<150?'sample':
    b.observed<=next?'within':'noRepeat';
  if(out.reason==='noRepeat'){
    const focus=repeatStats(matched).find(p=>p.family==='awareness'&&p.support==='persistent');
    if(focus){out.reason='focus';b.focus=focus;}
  }
  return out;
}
