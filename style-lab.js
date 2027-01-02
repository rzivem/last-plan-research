import {expanded,drawLayer} from './style-expanded.js?v=9.3';
import {report91,preview9,apply9,botLabels} from './style-bot9.js?v=9.1';
import {report9,axes9,riskLabels} from './style-v9.js?v=9';
import {report88} from './style-reliability.js?v=8.8';
import {report87} from './style-profile.js?v=8.7';
import {behavior,habitLabels,openingLabels} from './style-behavior.js?v=8.7';
import {report86} from './style-axes.js?v=8.6';
import {events} from './style-events.js?v=8.6';
import {patterns,measure85,report85} from './style-sequences.js?v=8.5';
import {measure84,report84} from './style-opportunities.js?v=8.4';
import {measure83,report83} from './style-norm.js?v=8.4';
import {report82} from './style-diagnostics.js?v=8.3';
import {analyze8,habits} from './style-v8.js?v=8.1';
import {components,report81,compact81} from './style-features.js?v=8.4';
import {rapidExport} from './style-rapid.js';
import {labels,keys,measure} from './style-position.js?v=7';
import {analyze,permutation,calibrateProfiles} from './style-calibration.js?v=7.2';
import {reference7} from './style-reference7.js?v=7';

const legacyLabels=labels;
const $=id=>document.getElementById(id);
const fmt=x=>Number.isFinite(x)?x.toFixed(2):'—';
function line(parent,tag,text){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
}
function section(parent,title,open=false){
  const d=document.createElement('details');d.open=open;line(d,'summary',title);parent.append(d);return d;
}
function render(summary){
  const out=$('positionResults');out.replaceChildren();
  if(!summary)return;
  const players=Object.entries(summary.players).sort((a,b)=>b[1].games-a[1].games);
  if(players.some(([,p])=>p.games>=10)){
    const d=section(out,'Повторяемость по половинам серии',true);
    for(const k of keys){
      const t=summary.repeat[k],test=summary.permutation[k];
      const row=line(d,'div','');row.className='line';
      line(row,'span',labels[k]);line(row,'b',fmt(t.r)+' · '+t.pairs+' пар');
      if(test)line(d,'small','Разброс '+fmt(test.observed)+' · случайный '+fmt(test.random));
    }
  }
  const scaled=players.filter(([,p])=>Object.values(p.axes).some(a=>a.gain>1));
  if(scaled.length){
    const d=section(out,'Пробная шкала · сравнение игроков',true);
    line(d,'small','Порядок чисел в строке — риск, динамичность, пространство. Звёздочка означает, что две половины серии по разные стороны от 5.');
    for(const [name,p] of scaled){
      const row=line(d,'div','');row.className='line';
      line(row,'span',name).style.overflowWrap='anywhere';
      line(row,'b',['risk','dynamic','space'].map(k=>{
        const a=p.axes[k],[x,y]=a.halves;
        const split=Number.isFinite(x)&&Number.isFinite(y)&&(x-5)*(y-5)<0;
        return fmt(a.score)+(split?'*':'');
      }).join(' / '));
    }
  }
  for(const [name,p] of [['Вся выборка · исходная шкала',summary.overall],...players]){
    const d=section(out,name+' · '+p.games+' сторон',p===summary.overall);
    const adjusted=Object.values(p.axes).some(a=>a.gain>1);
    line(d,'small',adjusted?'Исходный балл → пробный · партий с наблюдениями':'Баллы V7 · число партий с наблюдениями');
    for(const k of keys){
      const t=p.axes[k],row=line(d,'div','');row.className='line';
      line(row,'span',labels[k]);line(row,'b',(t.gain>1?fmt(t.baseScore)+' → ':'')+fmt(t.score)+' · '+t.n);
    }
    if(p.complete)line(d,'small','Первые 10 ходов · фианкетто '+Math.round(100*p.opening.fianchetto)+
      '% · рокировка '+Math.round(100*p.opening.castle)+'% · ходы фланговых пешек '+fmt(p.opening.flank));
  }
}
const request=r=>new Promise((resolve,reject)=>{
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
let database;
async function storage(){
  if(!database){
    const r=indexedDB.open('last-plan-style-position',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('records');
    database=await request(r);
  }
  return database;
}
function put(db,id,value){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('records','readwrite');
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    tx.objectStore('records').put(value,id);
  });
}
let current,report,report8;
export function showLab(run,games){
  // A paused engine pass may add lines without advancing the game counter.
  const partial=run&&games[run.done]?.roots?.map(r=>r?.stage??'-').join(',')||'';
  const id=run&&[run.id,run.done,run.started||false,partial,reference7.id,'see2'].join('/');
  $('positionLab').hidden=!id;
  if(current!==id){
    current=id;report=null;report8=null;
    $('v8Results').replaceChildren();$('v8File').hidden=true;
    $('v8Go').textContent='Рассчитать V8.8';render(null);$('positionFile').hidden=true;
    $('positionGo').textContent='Рассчитать или открыть V7';
  }
}
export async function study(run,games,active,status,version='V7'){
  $('v8File').hidden=true;report8=null;$('v8Results').replaceChildren();
  status(version+' · открываю выборку');
  const extended=version==='V9.3'||version==='V9.2',bots91=extended||version==='V9.1',ninth=bots91||version==='V9.0',reliable=ninth||version==='V8.8',profile=reliable||version==='V8.7',axes86=profile||version==='V8.6',sequence=axes86||version==='V8.5',latest=sequence||version==='V8.4',fresh=latest||version==='V8.3';
  const prefix={'V8.3':'features83/','V8.4':'features84/','V8.5':'features85/'}[version]||'';
  const id=(sequence?'features85/':prefix)+current,db=await storage();
  const saved=await request(db.transaction('records').objectStore('records').get(id));
  const results=saved?.games||[];
  if(!saved?.summary&&results.length<games.length){
    const prior=sequence?(await request(db.transaction('records').objectStore('records').get('features84/'+current)))?.games:null;
    for(let i=results.length;i<games.length;i++){
      if(!active())break;
      const g=games[i];
      const cached=prior?.[i];
      const reusable=cached&&cached.date===g.date&&cached.lichess?.id===g.lichess?.id&&
        cached.players.every((p,j)=>g.players[j]?.name===p.name)&&
        cached.sides.length===g.targets.length&&cached.sides.every((s,j)=>s.j===g.targets[j]&&s.opportunity);
      const sides=sequence?measure85(g,reusable?cached.sides:null):latest?measure84(g):fresh?measure83(g):measure(g);
      results.push({players:g.players,date:g.date,clock:g.clock,sides,...(g.lichess?{lichess:{id:g.lichess.id,group:g.lichess.group,source:g.lichess.source}}:{})});
      status(version+' · '+results.length+' из '+games.length);
      if(results.length%50===0)await put(db,id,{games:results});
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    await put(db,id,{games:results});
    if(!active())return;

  }
  if(!active())return;
  if(version==='V8'||fresh){
    let extra;
    if(axes86){
      const eventId=(profile?'behavior87/':'events86/')+current;
      extra=(await request(db.transaction('records').objectStore('records').get(eventId)))?.events||[];
      for(let i=extra.length;i<games.length&&active();i++){
        extra.push(profile?behavior(games[i]):events(games[i]));
        if(extra.length%10===0){
          status(version+' · дополнительные признаки · '+extra.length+' из '+games.length);
          if(extra.length%200===0)await put(db,eventId,{events:extra});
          await new Promise(resolve=>setTimeout(resolve,0));
        }
      }
      await put(db,eventId,{events:extra});
      if(!active())return;
    }
    status('V8 · разделяю фазы и проверяю повторяемость');
    report8={...(fresh?report83(report82(report81(results,games)),results):analyze8(results,games)),source:run.id,sourceDone:run.done,cohort:run.lichess};
    if(latest)report8=report84(report8,results);
    if(sequence)report8=report85(report8,results);
    if(axes86)report8=report86(report8,extra);
    if(profile)report8=report87(report8,extra);
    if(reliable)report8=report88(report8);
    let examples=[];
    if(ninth){
      const file=$('v9Pilot').files?.[0];
      const pilot=file?JSON.parse((await file.text()).replace(/^\uFEFF/,'')):null;
      const next=await (extended?expanded:report9)(report8,games,pilot,active,status,version,version==='V9.3'&&$('v93Probe').checked);
      if(!next)return;
      report8=bots91&&!extended?report91(next):next;
      if(bots91)examples=preview9(next,games,pilot);
    }
    render8(report8,examples);
    $('v8File').hidden=false;
    const {overall,individuals}=report8.summary;
    status(version+' · '+report8.games.length+' партий · '+individuals+' игроков · '+overall.decisions+' решений');
    return;
  }
  status('V7 · проверка повторяемости');
  const summary=saved?.summary||analyze(results,reference7);
  if(!summary.permutation)summary.permutation=await permutation(results,reference7,active);
  if(!active()||!summary.permutation)return;
  // Reuse measurements from older checkpoints, including completed studies.
  // baseScore makes this idempotent when a calibrated report is reopened.
  calibrateProfiles(summary);
  report={schema:'last-plan.position.v1',detector:'STYLE_V7',reference:reference7.id,source:run.id,
    sourceDone:run.done,cohort:run.lichess,axes:keys,summary,games:results};
  if(!saved?.summary)await put(db,id,report);
  render(summary);$('positionFile').hidden=false;
  $('positionGo').textContent='Открыть результаты V7';
  status('V7 · готово · '+games.length+' партий');
}
$('positionFile').onclick=()=>{
  if(!report)return;
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify({...report,...rapidExport(report.games)})],{type:'application/json'}));
  a.download='last-plan-position-v7-'+Date.now()+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
};

function recognition(box,result){
  const r=result.recognition,b=result.control;
  if(!r||!b){line(box,'small','Мало полных серий для проверки узнаваемости.');return;}
  line(box,'p','Сравнение на одних игроках · '+r.players+' · случайное место '+fmt(r.chance));
  for(const [title,score] of [['Исходные признаки V8.2',b.style],['Новая проверка',r.style],['Дебют',r.baseline]])
    line(box,'small',title+' · место '+fmt(score.meanRank)+' · первых мест '+fmt(score.top1));
}
function showReliability(body,r,name){
  const box=section(body,'V8.8 · надёжность позиционных признаков',true);
  const player=r.players[name];
  if(name&&!player||!Object.keys(r.players).length){
    line(box,'small','Модель рассчитана для серий Lichess 10+0 с датами и рейтингом 1100–2199.');
    return;
  }
  if(!name){
    if(r.before&&r.after&&r.weighted){
      line(box,'p','Одинаковые группы · '+r.before.players+' игроков · случайное место '+fmt(r.before.chance));
      line(box,'small','Среднее место (меньше лучше) · первых мест');
      for(const [title,v] of [['Возможности V8.4',r.before.style],['С поправкой на условия',r.after.style],['С учётом надёжности',r.weighted],['Дебют · контроль',r.before.baseline]]){
        const row=line(box,'div','');row.className='line';line(row,'span',title);
        line(row,'b',fmt(v.meanRank)+' · '+fmt(v.top1));
      }
    }else line(box,'small','Для узнаваемости мало полных профилей или различий между ними.');
  }
  const d=section(box,name?'Отклонения игрока':'Повторяемость после поправки',!!name);
  line(d,'small',name?'Оценка с учётом надёжности ± одна стандартная ошибка в п. п. · вес данных':
    'Доля различий между игроками в обучении (ICC) · r и q на текущей выборке');
  for(const [k,t] of Object.entries(r.tests)){
    const row=line(d,'div','');row.className='line';line(row,'span',components[k]);
    if(name){
      const v=player[k];
      line(row,'b',v.effect==null?'—':fmt(100*v.effect)+' ± '+fmt(100*v.se)+' · '+Math.round(v.weight*100)+'%');
      line(d,'small','Партий '+v.games+' · возможностей '+v.n+' · начал с учётом цвета '+v.openings);
    }else{
      line(row,'b',fmt(r.models[k].icc*100)+'% · '+fmt(t.r)+' · '+(t.q==null?'—':t.q.toFixed(3)));
      line(d,'small','Игроков '+t.players);
    }
  }
}
function showBehavior(body,data,name){
  const box=section(body,'V8.7 · поведенческий профиль',true);
  const player=data.players[name];
  if(!name){
    const m=data.recognition;
    if(m){
      line(box,'p','Одни и те же '+m.players+' игроков · случайное место '+fmt(m.chance)+' · ожидается первых мест '+m.expectedTop1);
      line(box,'small','Среднее место (меньше лучше) · первых мест');
      for(const [k,label] of [['baseline','Контроль · четыре привычки'],['strategy','Стратегия V8.6'],['behavior','Привычки после дебюта'],['post','Стратегия и привычки'],['repertoire','Дебютный профиль'],['full','Три слоя поровну']]){
        const row=line(box,'div','');row.className='line';
        line(row,'span',label);line(row,'b',fmt(m[k].meanRank)+' · '+fmt(m[k].top1));
      }
    }else line(box,'p','Для сопоставления трёх слоёв недостаточно полных профилей или различий между ними.');
  }
  for(const [title,labels] of [['Привычки после дебюта',habitLabels],['Дебют и развитие',openingLabels]]){
    const d=section(box,title,!!name);
    line(d,'small',name?'Частота по партиям · партий / наблюдений':'Повторяемость r · поправка q · игроков');
    for(const [k,label] of Object.entries(labels)){
      const row=line(d,'div','');row.className='line';line(row,'span',label);
      const t=data.tests[k],v=player?.metrics[k];
      line(row,'b',v?(v.rate==null?'—':(100*v.rate).toFixed(1)+'%')+' · '+v.games+' / '+v.n:
        fmt(t.r)+' · '+(t.q==null?'—':t.q.toFixed(3))+' · '+t.players);
    }
  }
  if(player)player.repertoire.forEach(({line:starts,shape},j)=>{
    const d=section(box,(j?'Чёрными':'Белыми')+' · '+starts.games+' партий');
    for(const [label,set] of [['Первые три собственных хода',starts],['Свои пешки c–f перед десятым ходом',shape]]){
      line(d,'p',label+' · разных '+set.unique);
      for(const [pattern,n] of set.top)line(d,'small',(pattern==='-'?'Нет центральных пешек':pattern)+' × '+n);
    }
  });
}
function showAxes(body,s,name){
  const box=section(body,'V8.6 · проверка характеристик',true);
  const title=k=>s.definitions[k][0];
  if(name)line(box,'small','Разница с долей вариантов в п. п. либо частота в %. Объём данных указан по самому редкому компоненту.');
  else line(box,'small','Повторяемость между половинами · r, поправка q и число игроков. Прочерк означает недостаток данных.');
  for(const [key,[label,kind]] of Object.entries(s.definitions)){
    const t=s.tests[key],v=s.players[name]?.[key],row=line(box,'div','');
    row.className='line';line(row,'span',label+(kind==='pv'?' · MultiPV':''));
    const unit=['local','pv'].includes(kind)?' п. п.':'%';
    if(name)line(row,'b',v?.value==null?'—':(100*v.value).toFixed(1)+unit);
    else line(row,'b',fmt(t.r)+' · '+(t.q==null?'—':t.q.toFixed(3))+' · '+t.players);
    if(v)line(box,'small','Минимум партий '+v.minGames+' · наблюдений '+v.minN);
  }
  if(name)return;
  const d=section(box,'Связи между характеристиками и проверка на новых началах');
  line(d,'small','Проверено пар · '+s.checkedPairs+'. Общая корреляция и две связи между разными половинами.');
  for(const t of s.related)line(d,'p',title(t.a)+' / '+title(t.b)+' · '+[t.full,t.ab,t.ba].map(fmt).join(' · ')+' · игроков '+t.players+(t.candidate?' · проверить объединение':''));
  line(d,'small','Обычная вторая половина → только новые первые шесть полуходов за тот же цвет. Состав игроков одинаков внутри строки.');
  for(const [k,v] of Object.entries(s.novelty))line(d,'p',title(k)+' · '+fmt(v.matched.r)+' → '+fmt(v.unseen.r)+' · игроков '+v.unseen.players);
  const m=s.recognition;
  if(m)line(box,'p','Пять позиционных характеристик · игроков '+m.players+' · среднее место '+fmt(m.style.meanRank)+' · случайно '+fmt(m.chance)+' · первых мест '+fmt(m.style.top1));
}
function showSequences(body,result,person){
  const box=section(body,'Последовательности после дебюта',true);
  const a=person?result.players[person]:result.overall;
  if(!a)return;
  line(box,'small','Первое взятие в цепочке на одном поле · игрок '+a.ownChains+' · соперник '+a.opponentChains);
  line(box,'small','Открытие вертикали первым пешечным взятием · игрок '+a.ownBreaks+' · соперник '+a.opponentBreaks);
  for(const [w,n] of result.windows.entries()){
    const data=result.byLength[n],rows=person?data.players[person]:data.overall;
    const d=section(box,n+' '+(n===8?'ходов':'хода')+' · полных серий '+a.eligible[w]);
    if(!a.eligible[w]){line(d,'p','Недостаточно полных серий.');continue;}
    if(!person){
      recognition(d,data);
      const both=data.comparison;
      if(both){
        const x=both.opportunities,y=both.combined;
        line(d,'p','V8.4 → V8.4 с сериями · игроков '+both.players+' · место '+fmt(x.meanRank)+' → '+fmt(y.meanRank)+' · первых мест '+fmt(x.top1)+' → '+fmt(y.top1));
      }
    }
    line(d,'small','Наблюдения / подходящие серии · средняя частота по партиям');
    for(const [k,v] of Object.entries(rows)){
      const t=data.tests[k];
      line(d,'p',patterns[k]+' · '+v.used+' / '+v.n+' · '+(v.rate==null?'—':(100*v.rate).toFixed(1)+'%'));
      if(v.n)line(d,'small','Партий '+v.games+(person?'':' · r '+fmt(t.r)+' · q '+(t.q==null?'—':t.q.toFixed(3))+' · игроков '+t.players));
    }
  }
}
function showChances(body,result,person,channel){
  const local=channel==='own',data=local?result.local:result.pv;
  const box=section(body,local?'Возможности · проверка разменов':'Возможности · MultiPV',true);
  const rows=person?data.players[person]:data.overall;
  if(!rows||!Object.values(rows).some(t=>t.n)){line(box,'p','Нет подтверждённых наблюдений в этом режиме.');return;}
  if(!person){
    const t=result.audit;
    line(box,'small','Позиций с выбором · '+(local?t.screened:t.engine)+' из '+t.verified+' с оценкой');
    recognition(box,data);
  }
  line(box,'p','Использовано / возможностей · частота по партиям · отклонение от доли вариантов в п. п.');
  const percent=x=>x==null?'—':(100*x).toFixed(1);
  for(const [k,v] of Object.entries(rows)){
    if(!v.n)continue;
    const t=data.tests[k];
    line(box,'p',components[k]+' · '+v.used+' / '+v.n+' · '+(v.rate==null?'—':percent(v.rate)+'%')+' · '+percent(v.delta));
    line(box,'small','Партий '+v.games+' · сила действия '+fmt(v.intensity)+(person?'':' · r '+fmt(t.r)+' · q '+(t.q==null?'—':t.q.toFixed(3))+' · игроков '+t.players));
  }
}
function showNorm(body,norm,name){
  if(!norm.positions){
    line(body,'small','Нет подходящих ходов для нормы Lichess 10+0.');
    return;
  }
  const box=section(body,'Отклонения от нормы Lichess 10+0',true);
  const target=name?norm.players[name]:null;
  if(name&&!target){line(box,'small','Нет подходящего профиля.');return;}
  if(target){
    line(box,'small','Наблюдение · ожидание · разница. В скобках партии / решения.');
    for(const [k,v] of Object.entries(target.features)){
      if(!v.games)continue;
      line(box,'p',components[k]+' · '+[v.observed,v.expected,v.delta].map(x=>x==null?'—':x.toFixed(3)).join(' · ')+' ('+v.games+' / '+v.observations+')');
    }
    return;
  }
  line(box,'small','Решений после дебюта · '+norm.positions+' · игроков в эталоне · '+norm.referencePlayers);
  if(norm.adjusted&&norm.raw){
    line(box,'p','На одинаковых ходах до и после поправки · '+norm.adjusted.players+' игроков');
    for(const [key,title] of [['style','Стиль'],['combined','Стиль и дебют']]){
      const a=norm.raw[key],b=norm.adjusted[key];
      line(box,'p',title+' · место '+fmt(a.meanRank)+' → '+fmt(b.meanRank)+' · первых мест '+fmt(a.top1)+' → '+fmt(b.top1));
    }
    line(box,'small','Случайное место · '+fmt(norm.adjusted.chance)+' · по дебюту · '+fmt(norm.adjusted.baseline.meanRank));
  }else line(box,'small','Недостаточно полных серий для сравнения узнаваемости.');
  const d=section(box,'Повторяемость после поправки');
  for(const [k,v] of Object.entries(norm.tests)){
    line(d,'p',components[k]+' · r '+fmt(v.r)+' · q '+(v.q==null?'—':v.q.toFixed(3))+' · игроков '+v.players);
  }
}
function draw9(body,data,name){
  const a=data.audit;
  line(body,'h3','V9 · экспериментальная шкала 0–10');
  line(body,'small','Сравнений MultiPV · '+a.panels+' · из №6 совпало '+a.matched+' · пропущено по глубине '+a.low);
  if(!name){
    line(body,'p','Выбери игрока для просмотра профиля. Ниже — проверка повторяемости внутри рейтинговых групп.');
    for(const [k,t] of Object.entries(data.tests))
      line(body,'small',axes9[k][0]+' · пар '+t.players+' · r '+fmt(t.r)+' · q '+fmt(t.q));
    return;
  }
  const p=data.players[name];
  line(body,'p',p.reference==='external-comparison'?'Сравнение с общей выборкой Lichess без поправки на рейтинг. Переносимость не проверена.':'Поправки на рейтинг и дебют применены к позиционным признакам. MultiPV сравнивается с общей выборкой №6.');
  line(body,'small','5 — центр. Вес показывает силу стягивания к центру, 100% означает полный вес. Прочерк — недостаточно данных.');
  for(const [k,t] of Object.entries(p.axes)){
    line(body,'p',axes9[k][0]+' · '+fmt(t.score)+(t.score==null?'':' / 10 · вес '+Math.round(100*t.weight)+'%'));
    if(k==='risk')for(const [id,title] of Object.entries(riskLabels)){
      const m=p.metrics[id];
      line(body,'small',title+' · '+m.n+' решений в '+m.games+' партиях · '+(m.z==null?'мало данных':m.z>0?'выше центра':m.z<0?'ниже центра':'центр'));
    }
  }
}
function botView(body,profile,examples){
  const active=Object.entries(profile.preferences).filter(([,m])=>m.value!=null)
    .sort((a,b)=>Math.abs(b[1].value)-Math.abs(a[1].value));
  line(body,'h3','Профиль бота · V9.1');
  line(body,'p','Активно '+active.length+' из 32 предпочтений. Совпадение стиля с игроком пока не подтверждено.');
  const save=line(body,'button','Скачать профиль бота');
  save.onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(profile)],{type:'application/json'}));
    a.download='last-plan-bot-v9.1-'+Date.now()+'.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
  const box=section(body,'Влияние предпочтений');
  for(const [k,m] of active)line(box,'p',botLabels[k]+' · '+(m.value>0?'+':'')+fmt(m.value)+' · решений '+m.n);
  if(!examples.length){
    line(body,'small','Для примеров ходов нужен MultiPV в партиях или подходящий отчёт №6.');
    return;
  }
  const lab=section(body,'Как профиль меняет выбор ходов',true);
  line(lab,'small','У близких ходов одинаковая исходная вероятность. Это проверка механизма без Maia.');
  const select=line(line(lab,'label','Пример'),'select','');
  examples.forEach((x,i)=>select.add(new Option('Партия '+x.game+' · полуход '+x.ply,String(i))));
  const power=line(line(lab,'label','Сила влияния профиля'),'input','');
  power.type='range';power.min=0;power.max=100;power.value=35;
  const output=line(lab,'div','');
  function update(){
    output.replaceChildren();
    const {options}=examples[+select.value];
    const prior=Object.fromEntries(options.map(x=>[x.uci,1/options.length]));
    const after=apply9(profile,options,prior,+power.value/100);
    line(output,'small','Сила · '+power.value+'%');
    for(const [u,v] of Object.entries(after))line(output,'p',u+' · '+(prior[u]*100).toFixed(1)+'% → '+(v*100).toFixed(1)+'%');
  }
  power.oninput=select.onchange=update;update();
}
function render8({risk93,neutral92,bots,style9,summary,excluded,axes,detector,diagnostics,norm,opportunities,sequences,strategy,profile87,reliability88},examples){
  const fresh=detector!=='STYLE_V8.0';
  const keys=axes,labels=fresh?components:legacyLabels;
  $('v8File').textContent='Скачать JSON '+detector.replace('STYLE_','');
  const root=$('v8Results');root.replaceChildren();
  const {overall,players,reliability}=summary;
  if(excluded.length)line(root,'p','Исключено сторон из-за ошибки идентификации · '+excluded.length+' (Чжоу указан как Карлсен).');
  const hasChoice=['opening','after'].some(s=>keys.some(k=>overall[s].choice[k].games));
  if(fresh){
    const t=summary.audit;
    line(root,'p','С оценкой · '+t.verified+' · без подтверждения · '+t.unknown+' · с альтернативами · '+t.compared);
    const audit=section(root,'Исключённые ходы');
    line(audit,'small','Шах или вынужденный ответ · '+t.forced+' · обратные взятия · '+t.recapture+' · крайняя оценка · '+t.decided+' · потеря более 5 п. п. · '+t.loss);
  }
  if(!hasChoice&&!style9)line(root,'p','Нет сравнений MultiPV. Риск, упрощение и материализм остаются без оценки.');
  const names=Object.keys(players).sort((a,b)=>a.localeCompare(b));
  const select=(title,options)=>{
    const label=line(root,'label',title),node=line(label,'select','');
    for(const [k,v] of options)node.add(new Option(v,k));
    return node;
  };
  const person=select('Профиль',[['','Вся выборка'],...names.map(n=>[n,n])]);
  const scope=select('Фаза',[['after','После дебюта'],['middle','Миттельшпиль'],['ending','Эндшпиль'],['opening','Дебют']]);
  const channel=select('Измерение',[['own','Изменения позиции'],['choice','Выбор по MultiPV']]);
  const body=line(root,'div','');
  const habitsRu=['Фланговые пешечные ходы','Пешечные ходы без взятия','Рокировка','Фианкетто'];
  function draw(){
    body.replaceChildren();
    const p=person.value?players[person.value]:overall,s=scope.value,c=channel.value;
    line(body,'p',p.games+' сторон · '+p.white+' белыми · '+p.prefixes+' разных начал');
    if(risk93&&s==='after'&&c==='own')drawLayer(body,risk93,person.value,'V9.3 · риск и продолжения',line,section);
    if(neutral92&&s==='after'&&c==='own')drawLayer(body,neutral92,person.value,'V9.2 · нейтральные события',line,section);
    if(bots&&s==='after'&&c==='own'){
      if(person.value)botView(body,bots[person.value],examples);
      else line(body,'p','Выбери игрока для экспорта профиля бота V9.1.');
    }
    if(style9&&s==='after'&&c==='own')draw9(body,style9,person.value);
    if(reliability88&&s==='after'&&c==='own')showReliability(body,reliability88,person.value);
    if(profile87&&s==='after'&&c==='own')showBehavior(body,profile87,person.value);
    if(strategy&&s==='after'&&c==='own')showAxes(body,strategy,person.value);
    if(sequences&&s==='after'&&c==='own')showSequences(body,sequences,person.value);
    if(opportunities&&s==='after')showChances(body,opportunities,person.value,c);
    if(norm&&s==='after'&&c==='own')showNorm(body,norm,person.value);
    if(opportunities&&s==='after')line(body,'h3','Контроль V8.2');
    const check=!person.value&&diagnostics?.tests[s][c];
    if(check&&(hasChoice||c==='own')){
      const m=check.recognition;
      if(m){
        const box=section(body,'Узнаваемость · '+m.players+' игроков',true);
        line(box,'small','Среднее место среди игроков своей группы. Меньше лучше. Случайно · '+fmt(m.chance));
        for(const [title,score] of [['Дебютные привычки',m.baseline],['Стиль',m.style],['С учётом дублирования',m.balanced],['Стиль и дебют',m.combined]])
          line(box,'p',title+' · '+fmt(score.meanRank)+' · первых мест '+fmt(score.top1));
        for(const g of m.clusters.filter(g=>g.length>1))line(box,'small','Один общий вес · '+g.map(k=>labels[k]).join(' и '));
        const effects=section(box,'Вклад в узнаваемость');
        line(effects,'small','На сколько мест в среднем ухудшится результат без признака. Минус означает улучшение.');
        for(const k of m.keys)line(effects,'p',labels[k]+' · '+fmt(m.contribution[k]));
      }else line(body,'small','Для узнаваемости мало полных профилей или различий между ними.');
      if(check.checkedPairs){
        const box=section(body,'Проверено пар признаков · '+check.checkedPairs);
        line(box,'small','Связь по обеим половинам и две перекрёстные связи. Показаны пять самых сильных пар и все кандидаты на объединение.');
        for(const t of check.overlaps)line(box,'p',labels[t.a]+' / '+labels[t.b]+' · '+[t.full,t.ab,t.ba].map(fmt).join(' · ')+' · игроков '+t.players+(t.candidate?' · кандидат':''));
      }
    }
    const show=(box,label,v,r,percent=false,test)=>{
      const row=line(box,'div','');row.className='line';line(row,'span',label);
      const value=x=>x==null?'—':percent?Math.round(x*100)+'%':x.toFixed(3);
      line(row,'b',value(v.mean)+' · '+v.games+' / '+v.observations);
      if(v.games&&person.value)line(box,'small','Половины '+v.halves.map(value).join(' → ')+' · начал '+v.prefixes);
      else if(test){
        const span=test.leaveOneOut;
        line(box,'small','Внутри групп · r '+fmt(test.r)+' · игроков '+test.players+
          (test.q==null?'':' · q '+test.q.toFixed(3))+(span?' · без одного '+span.map(fmt).join(' … '):''));
      }
      else if(v.games&&names.length>=4)line(box,'small','Повторяемость '+fmt(r.r)+' · пар '+r.pairs);
    };
    line(body,'small','Среднее · партии / наблюдения');
    if(!hasChoice&&c==='choice')line(body,'p','Нет вариантов для сравнения.');
    else for(const k of keys){
      if(fresh&&!overall[s][c][k].games)continue;
      show(body,labels[k],p[s][c][k],reliability[s][c][k],false,check?.tests?.[k]);
    }
    const d=section(body,'Дебютные привычки · первые 10 ходов',true);
    habits.forEach((h,i)=>show(d,habitsRu[i],p.habits[h],reliability.habits[h],i>=2));
  }
  person.onchange=scope.onchange=channel.onchange=draw;draw();
}
$('v8File').onclick=()=>{
  if(!report8)return;
  const a=document.createElement('a');
  const data=report8.detector==='STYLE_V8.0'?report8:compact81(report8);
  if(data.reliability88)data.reliability88=JSON.parse(JSON.stringify(data.reliability88,(_,v)=>typeof v==='number'?+v.toFixed(9):v));
  a.href=URL.createObjectURL(new Blob([JSON.stringify({...data,...rapidExport(data.games)})],{type:'application/json'}));
  a.download='last-plan-position-'+data.detector.slice(6).toLowerCase()+'-'+Date.now()+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
};
