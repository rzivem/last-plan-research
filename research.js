import {reportV8} from './detector-v8.js?v=1';
import {planBatch,auditNext} from './research-audit.js?v=3';
import {auditSummary} from './research-core.js?v=15';
import {openBands,splitSeries,validateWindow} from './research-series.js?v=1';
import {seriesStats} from './research-window.js?v=1';
import {processQueue,detector} from './research-queue.js?v=3';
import {HISTORY,studyIds,recordIds,upgradeHistory,gameHistory} from './research-history.js?v=2';
import {createPool,speeds} from './research-pool.js?v=5';
import {compareVersions} from './detector-v7.js?v=1';
import {families} from './priorities.js?v=2';
import {summary,opponentSummary,exportStudy} from './research-core.js?v=15';
import {stopEngine,releaseEngine} from './research-engine.js?v=6';
import {GROUPS,CAUSES} from './weaknesses.js?v=8';
import {savedRuns,readFiles,batchRuns,nextIndex,reportsZip} from './research-batch.js?v=10';
import {bandCounts,splitBands,sample,newStudy,collect,fromCollection,exportCollection} from './research-sample.js?v=15';
const $=id=>document.getElementById(id),status=s=>$('status').textContent=s;
const result=req=>new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
let counts=[],preparing=false;
const queued=()=>run?.batch&&!run.collection;
const next=()=>queued()?nextIndex(run.batch,counts):-1;
let db,history,run,games=[],busy=false,halt=false,lock,last=0,budget;
const controllers=new Set(),archives=new Map();
function abortRequests(){for(const c of controllers)c.abort();}

const active=()=>!halt;
function check(){if(halt)throw Error('Пауза');}
function save(game,register=false,finished=null){
  return new Promise((ok,no)=>{
    const tx=db.transaction(register||game?['runs','games',HISTORY]:['runs','games'],'readwrite');
    tx.oncomplete=ok;tx.onabort=()=>no(tx.error||Error('Ошибка сохранения'));
    tx.objectStore('runs').put(finished?{...run,jobs:run.jobs.filter(w=>w!==finished)}:run);
    if(register)recordIds(tx,studyIds(run));
    if(game){tx.objectStore('games').put({study:run.id,id:game.id,data:game});recordIds(tx,[game.id]);}
  });
}
const goal=()=>run.available??run.options.count;
const complete=()=>run.batch?(run.collection?'Файлы готовы. Выбери глубину для всей очереди.':next()<0?'Все файлы разобраны. Отчёты можно скачать одним архивом.':'Очередь на паузе.'):run.collection?'Выборка сохранена · '+run.collection.length+' из '+run.options.count+'. Выбери глубину и запусти анализ.':goal()<run.options.count?'Архив исчерпан. Найдено '+goal()+' из '+run.options.count+'. Игрок не менялся.':'Исследование завершено.';
function controls(){
  $('speed').disabled=busy;
  $('background').disabled=busy;
  const raw=run?.collection;
  $('zip').hidden=!queued()||next()>=0;
  $('zip').disabled=busy;
  $('analyze').textContent=raw&&run.batch?'Анализировать все файлы ('+run.batch.length+')':'Анализировать выборку';
  $('auditMode').disabled=$('auditReports').disabled=$('savedReports').disabled=$('file').disabled=$('collect').disabled=$('history').disabled=$('start').disabled=busy;
  $('savedSettings').hidden=!raw;
  $('savedDepth').disabled=busy;
  if(raw&&run.options.perBand)$('analyze').textContent='Анализировать собранные группы';
  $('analyze').disabled=busy||!raw?.length;
  $('download').textContent=raw?(run.options.perBand?'Скачать ZIP':'Сохранить JSON'):'Скачать отчёт';
  if(run?.options.cohort){
    $('download').textContent=raw?'Скачать серии ZIP':'Скачать отчёты ZIP';
    $('download').disabled=busy||!splitSeries(run,raw||games).length;
    return updateToggle(raw);
  }
  $('download').disabled=raw?!raw.length||!!run.options.perBand&&busy:!games.length;
  updateToggle(raw);
}
function updateToggle(raw){
  $('toggle').disabled=busy?halt||preparing:!run||(queued()?next()<0:(raw||games).length>=goal());
  $('toggle').textContent=busy?'Пауза':$('toggle').disabled?'Готово':run?.audit?'Запустить проверку':'Продолжить';
  if(raw&&!busy&&raw.length>=goal())$('toggle').textContent='Скачано';
}
function draw(){
  const b=run.batch;
  $('batch').textContent=b?(run.collection?'Выбрано файлов · '+b.length+' · партий '+b.reduce((n,x)=>n+x.count,0):
    'Файл '+(1+b.findIndex(x=>x.id===run.id))+' из '+b.length+' · готово '+b.filter((x,i)=>counts[i]===x.count).length)+' · '+run.fileName:'';
  if(run.collection&&b)$('batch').textContent+=' · '+b.map(x=>x.name).join(' · ');
  if(run.options.cohort){
    const o=run.options,list=run.collection||games,groups=splitSeries(run,list),box=$('stats');
    $('panel').hidden=false;
    $('info').textContent=o.label+' · '+list.length+' / '+goal();
    $('bar').max=goal();$('bar').value=list.length;
    $('counts').textContent='Полных серий '+groups.length+' из '+goal()/o.each+' · проверено игроков '+run.checked.length;
    box.replaceChildren();
    for(const [lo,left] of openBands(run)){
      const row=document.createElement('div'),b=document.createElement('b');
      row.className='line';b.textContent=(o.people-left)+' / '+o.people;
      row.append(lo+'–'+(lo+99)+' · отобрано',b);box.append(row);
    }
    const details=document.createElement('details'),head=document.createElement('summary');
    head.textContent='Готовые серии · '+groups.length;details.append(head);
    for(const group of groups){
      const x=seriesStats(group.collection,group.target),row=document.createElement('p');
      row.textContent=group.target+' · '+x.minRating+'–'+x.maxRating+' ('+(x.ratingChange>0?'+':'')+x.ratingChange+') · '+x.spanDays.toFixed(1)+' дн. · '+x.playingDaysUTC+' игровых дней · средний интервал '+(x.meanGapHours?.toFixed(1)??'—')+' ч';
      details.append(row);
    }
    box.append(details);controls();return;
  }
  if(run.collection){
    const n=run.collection.length;
    $('panel').hidden=false;
    $('info').textContent=[run.target,run.options.label,n+' / '+goal()].filter(Boolean).join(' · ');
    $('bar').max=goal();$('bar').value=n;
    $('counts').textContent='Без анализа · '+new Set(run.collection.flatMap(g=>g.players.map(p=>p.name))).size+' игроков';
    $('stats').replaceChildren();
    if(run.options.perBand){
      for(const [lo,left] of bandCounts(run.options,run.collection)){
        const row=document.createElement('div'),b=document.createElement('b');
        row.className='line';b.textContent=(run.options.perBand-left)+' / '+run.options.perBand;
        row.append(lo+'–'+(lo+99),b);$('stats').append(row);
      }
    }
    controls();return;
  }
  const o=run.options,n=games.length,s=summary(games,run.target);
  $('panel').hidden=false;
  $('info').textContent=(run.target?run.target+' · ':'')+o.label+' · '+n+' / '+goal();
  $('counts').textContent='Игроков '+s.players+' · Архивов '+run.archives+' · Позиций '+(games.reduce((t,g)=>t+g.moves.length+1,0)+(run.work?.a.whiteCp.length||0)+(run.jobs||[]).reduce((t,w)=>t+w.a.whiteCp.length,0));
  $('bar').max=goal();$('bar').value=n;
  const box=$('stats');box.replaceChildren();
  function line(name,value,parent=box){
    const row=document.createElement('div'),b=document.createElement('b');
    row.className='line';b.textContent=value;row.append(name,b);parent.append(row);
  }
  if(run.audit){
    const p=run.preview;
    line('Вся очередь · партий / ходов на проверку',p.total+' / '+p.checks);
    line('Уникальных позиций · всего',p.unique);
    if(p.focused){
      line('Строгие / вероятные гипотезы',p.strata.strict+' / '+p.strata.probable);
      line('Из отчётов / новых позиций',p.reused+' / '+(p.unique-p.reused));
      line('Глубина поиска','16 → 18 → 20 → 22');
    }else line('Глубина 16 / 18',p.depths[16]+' / '+p.depths[18]);
    const note=document.createElement('small');note.id='auditTime';box.append(note);auditTime();
  }
  const audit=auditSummary(games);
  if(audit){
    line('Этот файл · проверено ходов',audit.checks);
    const candidates=games.flatMap(g=>g.analysis.audit?.mode==='extended'&&Array.isArray(g.analysis.audit.checks)?g.analysis.audit.checks:[])
      .filter(x=>x?.sameCandidate!=null&&x.outcome!=='inconclusive');
    if(candidates.length){
      line('Гипотез с достаточной глубиной',candidates.length);
      line('Сохранилась ошибка / та же гипотеза',candidates.filter(x=>x.errorRetained).length+' / '+candidates.filter(x=>x.sameCandidate).length);
    }
    line('Устойчиво / изменилось / неясно',[audit.stable,audit.changed,audit.inconclusive].join(' / '));
    line('Повторная проверка · позиций',audit.escalated);
    const detail=document.createElement('details'),head=document.createElement('summary');
    head.textContent='Результаты по причинам отбора';detail.append(head);box.append(detail);
    const labels={knownControl:'Контроль с причиной',cleanControl:'Контроль без ошибки',strict:'Материал ≥2',probable:'Материал 1',mixed:'Смешанные',reverse:'Обратные',unstable:'Нестабильные',shared:'Общий мотив',heavy:'Крупная без причины',only:'Единственный ход',multiPV:'Конфликт MultiPV'};
    const note=document.createElement('small');
    note.textContent='Устойчиво / изменилось / неясно. Один ход может входить в несколько строк. Устойчивость оценки не гарантирует правильность объяснения.';
    detail.append(note);
    for(const [key,r] of Object.entries(audit.reasons))line(labels[key]||key,[r.stable,r.changed,r.inconclusive].join(' / '),detail);
  }
  if(n){
    if(run.target){
      const x=seriesStats(games,run.target);
      line('Рейтинг за период',x.minRating+'–'+x.maxRating+' ('+(x.ratingChange>0?'+':'')+x.ratingChange+')');
      line('Длительность / игровых дней UTC',x.spanDays.toFixed(1)+' дн. / '+x.playingDaysUTC);
      if(x.meanGapHours!=null)line('Средний / максимальный интервал',x.meanGapHours.toFixed(1)+' / '+x.maxGapHours.toFixed(1)+' ч');
    }
    line('Средняя точность',s.accuracy.toFixed(1)+'%');
    line(run.target?'Ошибки игрока':'Ошибки обеих сторон',s.weaknesses.errors);
    const w=s.weaknesses,unknown=w.groups.unknown;
    line('Без объяснения',unknown.errors+' / '+w.errors);
    const {total,groups}=s.realization;
    const practical=document.createElement('details'),title=document.createElement('summary');
    title.textContent='Реализация ошибок · эксперимент';practical.append(title);
    const pct=v=>v==null?'—':(100*v).toFixed(1)+'%';
    const v8=reportV8(games,run.target),counts8=v8.confidence;
    const block=document.createElement('details'),head8=document.createElement('summary');
    head8.textContent='Детектор v8 · '+v8.covered+' / '+n+' партий';
    block.append(head8);box.append(block);
    const note8=t=>{const el=document.createElement('p');el.textContent=t;block.append(el)};
    if(v8.covered<n)note8('Для старых партий выбери «Пересчитать без Stockfish».');
    if(v8.covered){
      line('Нераспределённый вес',pct(v8.weightRate),block);
      line('С учётом реализации',pct(v8.practicalRate),block);
      line('Материальные причины · совпали / вероятны / гипотезы',
        ['confirmed','probable','hypothesis'].map(k=>counts8[k]||0).join(' / '),block);
      line('Прежние причины на проверку',counts8.review||0,block);
      note8('Совпадение на разных глубинах даёт 100% веса группе, вероятная причина — 50%, гипотеза — 0%. Остаток сохраняется без причины. Прежние причины v6 пока сохранены. Совпадение оценок не гарантирует верность объяснения.');
      for(const [k,name] of Object.entries({wide:'Много вариантов',several:'Несколько вариантов',precise:'Точный ход',defense:'Защита',advantage:'Сохранение преимущества',equality:'Сохранение равенства',insufficient:'Недостаточно данных'}))line('Ошибки · '+name,v8.decisions[k]||0,block);
      note8('Варианты оцениваются среди проверенных ходов. Ниже указан практический вес на 100 решений. Для каждой группы действует ограничение 4 на партию.');
      const fmt=n=>n==null?'—':n.toFixed(2);
      const showRates=x=>{for(const [k,name] of Object.entries(families))line(name,fmt(x.families[k]),block)};
      showRates(v8.training);
      const p=v8.player;
      if(p){
        line('Соперники '+p.lo+'–'+(p.lo+99),p.current,block);
        line('Добрано из предыдущей сотни',p.supplement.length,block);
        note8('Из последних 100 берём до 20 партий текущей сотни. Если их меньше 10, добираем по 10 пунктов вниз. Каждые 50 пунктов вес падает вдвое. Учитывается рейтинг игрока в последней партии.');
        line('С поправкой на соперников',fmt(p.matched.per100),block);
        if(p.reference){
          note8('Игрок / ориентир группы · 10+0. В каждой сотне 100 партий. При малой выборке сравнение предварительное.');
          for(const [k,name] of Object.entries(families))line(name,fmt(p.matched.families[k])+' / '+fmt(p.reference[k]),block);
        }else showRates(p.matched);
        note8('Динамика по всем соперникам, от новых партий к старым. Меньшее значение означает меньшие потери.');
        for(const [i,t] of p.periods.entries()){
          const older=p.periods[i+1],diff=t.complete&&older?.complete&&t.per100!=null&&older.per100!=null?t.per100-older.per100:null;
          line('Партии '+(10*i+1)+'–'+(10*i+t.games)+(t.complete?'':' · неполный период'),fmt(t.per100)+(diff==null?'':' ('+(diff>0?'+':'')+fmt(diff)+')'),block);
          showRates(t);
        }
      }
    }
    const experimentV7=compareVersions(games,run.target),panel=document.createElement('details');
    const heading=document.createElement('summary');
    heading.textContent='Сравнение v6 и v7 · '+experimentV7.covered+' / '+n+' партий';
    panel.append(heading);box.append(panel);
    const auditNote=text=>{const el=document.createElement('p');el.textContent=text;panel.append(el);};
    if(experimentV7.covered<n)auditNote('Для старых партий скачай отчёт и выбери «Пересчитать без Stockfish». Сравниваются только партии с v7.');
    if(experimentV7.covered){
      auditNote('Без причины по количеству, объективному весу и весу с учётом реализации. Все новые причины экспериментальные.');
      for(const [key,v] of Object.entries(experimentV7.versions)){
        line(key+' · '+v.unknown+' из '+v.errors,[v.unknownRate,v.weightRate,v.practicalRate].map(pct).join(' · '),panel);
      }
      auditNote('A — разница от двух пешек при потере от 5 п. п. B также учитывает одну пешку при потере от 10 п. п. C требует дополнительных проверок для A.');
      line('Новых причин в A / B / C',['A','B','C'].map(k=>experimentV7.versions['v7-'+k].added).join(' / '),panel);
      line('Обратные случаи ≥2 / ровно 1',experimentV7.reverseStrict+' / '+experimentV7.reverseExtra,panel);
      line('Нет вариантов движка',experimentV7.statuses.missingPV||0,panel);
      line('Нестабильные / смешанные',(experimentV7.statuses.unstable||0)+' / '+(experimentV7.statuses.mixed||0),panel);
      line('Признак есть и у хорошего хода',experimentV7.alternatives.shared+' из '+experimentV7.alternatives.checked,panel);
      auditNote('Ошибки среди решений по просмотренным ходам движка');
      const labels={equality:'Удержать равенство',defense:'Единственная защита',advantage:'Сохранить перевес',precise:'Один точный ход',several:'Несколько ходов',wide:'Широкий выбор',insufficient:'Недостаточно вариантов'};
      for(const [k,b] of Object.entries(experimentV7.decisions))line(labels[k],b.errors+' / '+b.positions,panel);
      auditNote('Вес на 100 решений · v6 / A / B / C');
      for(const [k,label] of Object.entries(families))line(label,Object.values(experimentV7.versions).map(v=>v.rates[k]?.toFixed(2)??'—').join(' / '),panel);
      if(run.target)for(const [k,v] of Object.entries(experimentV7.versions))line(k,v.priorities.map(p=>p.label).join(' · ')||'Нет повторов',panel);
    }
    line('Есть ответ соперника',total.observed+' / '+total.errors,practical);
    line('Вернулось ≥90% потери сразу',total.statuses.immediate||0,practical);
    line('Вернулось ≥90% на 2–3-м ответе',total.statuses.returned||0,practical);
    line('Вес до и после поправки',total.objectiveWeight.toFixed(1)+' → '+total.practicalWeight.toFixed(1),practical);
    const note=document.createElement('small');
    note.textContent='Доля веса каждой группы до и после поправки. Учитываем до трёх ответов соперника. Без ответа вес сохраняется.';practical.append(note);
    for(const [key,b] of Object.entries(groups).sort((a,b)=>b[1].practicalWeight-a[1].practicalWeight))
      line(GROUPS[key],pct(b.objectiveShare)+' → '+pct(b.practicalShare),practical);
    const merged=document.createElement('small');
    merged.textContent='Практический вес на 100 решений · до 4 баллов на группу за партию';practical.append(merged);
    for(const [k,v] of Object.entries(s.training.rates))line(families[k],v?.toFixed(2)??'—',practical);
    line('Критические позиции без установленной причины',s.training.critical.defense+s.training.critical.advantage,practical);
    if(s.player){
      for(const p of s.player.priorities.slice(0,3))line(p.label,p.games+' / '+s.player.games,practical);
      const b=s.player.benchmark;
      if(s.player.reason==='focus')line('Ориентир '+(b.band+100)+' · '+b.focus.label,b.observed.toFixed(2)+' → '+b.next.toFixed(2),practical);
    }
    box.append(practical);
    if(w.episodes<w.errors)line('Эпизодов с учётом повторов',w.episodes);
    const audit=document.createElement('details'),head=document.createElement('summary');
    head.textContent='Распознавание по стадиям и причинам';audit.append(head);
    if(w.legacyGames){
      const note=document.createElement('small');note.textContent='Включены старые разборы. Общие ошибки эндшпиля учтены как нераспознанные.';audit.append(note);
    }
    for(const [key,p] of Object.entries(w.unresolvedByPhase)){
      if(p.errors)line(({open:'Дебют',mid:'Миттельшпиль',end:'Эндшпиль'})[key]+' · без причины',p.unresolved+' / '+p.errors,audit);
    }
    const label=document.createElement('small');label.textContent='Срабатывания причин и доля веса';audit.append(label);
    for(const [key,c] of Object.entries(w.causes).sort((a,b)=>b[1].weight-a[1].weight))
      if(c.errors)line(CAUSES[key][1],c.errors+' · '+c.sharePercent.toFixed(1)+'%',audit);
    box.append(audit);
    if(o.smart)line('Углублено позиций',games.reduce((n,g)=>n+(g.analysis.refined?.length||0),0));
    if(run.target){
      const report=s.recurrence;
      const note=(parent,text)=>{
        const el=document.createElement('small');el.textContent=text;parent.append(el);
      };
      const date=t=>new Date(t).toLocaleDateString('ru');
      const period=p=>p.games?date(p.from)+' – '+date(p.to)+' ('+p.games+')':'—';
      const ratio=x=>x.games+' / '+x.total;
      const rate=x=>x.rate===null?'—':x.measured+' / '+x.opportunities+' · '+x.rate.toFixed(1)+'%';
      const section=(name,parent=box)=>{
        const el=document.createElement('details'),head=document.createElement('summary');
        head.textContent=name;el.append(head);parent.append(el);return el;
      };
      if(report.patterns.length){
        const p=section('Повторяющиеся позиции и ходы');
        note(p,'Совпадения могут относиться к одним и тем же партиям. В цепочке многоточие допускает разные ответы соперника.');
        for(const x of report.patterns){
          const group=section((x.kind==='position'?'Позиция':'Цепочка')+' · '+x.moves+' · '+x.hits.length+' п.',p);
          note(group,CAUSES[x.cause][1]+' · '+(x.color==='white'?'белые':'чёрные'));
          for(const hit of x.hits){
            const g=games.find(g=>g.id===hit.id);
            line(date(g.date)+' · '+g.players.find(p=>p.name!==run.target).name,'Ход '+(1+Math.floor(hit.ply/2)),group);
          }
        }
      }
      const list=section('Повторяемость · '+report.causes.length+' причин');
      note(list,'Ранние и поздние партии по дате окончания. Учитываются причины из двух и более партий.');
      line('Ранние',period(report.early),list);line('Поздние',period(report.late),list);
      note(list,'Сравнение с соперниками того же рейтингового диапазона в этих же партиях. Интервал доли партий по Уилсону ориентировочный. Повторения дебюта могут делать партии зависимыми.');
      for(const r of report.causes){
        const item=section(r.label+' · '+ratio(r.all),list);
        note(item,({repeatedBoth:'Минимум две партии в каждом периоде',both:'В обоих периодах',one:'Только в одном периоде'})[r.support]);
        line('Партий с ошибкой · ранее / позже',ratio(r.first)+' → '+ratio(r.last),item);
        line('Ходов с ошибкой / эпизодов',r.all.errors+' / '+r.episodes,item);
        line('Доля партий · интервал 95%',r.all.gameShare95.map(x=>Math.round(x)+'%').join(' – '),item);
        if(r.all.opportunities){
          line('Ошибки при учтённых возможностях',rate(r.all),item);
          line('Ранее',rate(r.first),item);line('Позже',rate(r.last),item);
          line('Партий с возможностью',r.all.opportunityGames,item);
        }
        if(r.matched.total){
          line('Общие партии · игрок / соперники',r.matched.games+' / '+r.peer.games+' из '+r.peer.total,item);
          if(r.differencePP!==null){
            line('Игрок в этих партиях',rate(r.matched),item);
            line('Соперники',rate(r.peer),item);
            line('Разница',(r.differencePP>0?'+':'')+r.differencePP.toFixed(1)+' п. п.',item);
          }
        }
      }
    }
    if(s.weaknesses.totalWeight){
      const title=document.createElement('small');title.textContent='Доля общего веса ошибок';box.append(title);
      for(const [k,v] of Object.entries(s.weaknesses.groups).sort((a,b)=>b[1].weight-a[1].weight))
        if(v.weight)line(GROUPS[k],v.sharePercent.toFixed(1)+'%');
    }
    if(run.target){
      const o=opponentSummary(games,run.target);
      const detail=document.createElement('details'),head=document.createElement('summary');
      head.textContent='Соперники · '+o.games+' партий, '+o.players+' игроков';
      detail.append(head);
      const note=document.createElement('small');
      note.textContent='Отдельная выборка по партиям с исследуемым игроком. Рейтинг и контроль каждой партии.';
      detail.append(note);
      const percent=s=>s.accuracy===null?'—':s.accuracy.toFixed(1)+'%';
      line('Средняя точность',percent(o),detail);
      line('Всего ошибок',o.weaknesses.errors,detail);
      for(const c of o.cohorts){
        const group=document.createElement('details'),title=document.createElement('summary');
        const [seconds,inc='0']=c.clock.split('+'),clock=/^\d+$/.test(seconds)?Number(seconds)/60+'+'+inc:c.clock;
        title.textContent=(c.hi===null?c.lo+'+':c.lo+'–'+c.hi)+' · '+({rapid:'Рапид',blitz:'Блиц',bullet:'Пуля'}[c.mode]||c.mode)+' '+clock+' · '+c.games+' п.';
        group.append(title);
        line('Игроков',c.players,group);
        line('Точность',percent(c),group);
        line('П / Н / Пор.',[c.results.w,c.results.d,c.results.l].join(' / '),group);
        line('Ошибок',c.weaknesses.errors,group);
        for(const [k,v] of Object.entries(c.weaknesses.groups).sort((a,b)=>b[1].weight-a[1].weight))
          if(v.weight)line(GROUPS[k],v.sharePercent.toFixed(1)+'%',group);
        detail.append(group);
      }
      box.append(detail);
    }
  }
  controls();
}
function option(r){
  return new Option(new Date(r.started).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · '+(r.collection?'Выборка ('+r.collection.length+')':r.audit?(r.options.auditMode==='extended'?'Детектор':'Проверка'):r.reuse?'Пересчёт':'Анализ')+' · '+(r.target?r.target+' · ':'')+r.options.label+(r.fileName?' · '+r.fileName:''),r.id);
}
async function loadStudy(id){
  const tx=db.transaction(['runs','games']);
  const [r,rows]=await Promise.all([result(tx.objectStore('runs').get(id)),result(tx.objectStore('games').index('study').getAll(id))]);
  if(!r)throw Error('Запись не найдена.');
  const list=rows.map(row=>row.data);
  if(r.target)list.sort((a,b)=>b.date-a.date);
  return [r,list];
}
async function install(rows){
  await new Promise((ok,no)=>{
    const tx=db.transaction(['runs',HISTORY],'readwrite');
    tx.oncomplete=ok;tx.onabort=()=>no(tx.error||Error('Не удалось сохранить файлы.'));
    for(const r of rows){tx.objectStore('runs').add(r);recordIds(tx,studyIds(r));}
  });
  for(const r of [...rows].reverse())$('history').prepend(option(r));
  run=rows[0];games=[];counts=rows.map(()=>0);$('history').value=run.id;
  draw();status(complete());window.scrollTo(0,0);
}
async function select(){
  preparing=busy=true;controls();
  try{
    const [r,list]=await loadStudy($('history').value);
    const index=db.transaction('games').objectStore('games').index('study');
    counts=await Promise.all((r.batch||[]).map(x=>result(index.count(x.id))));
    run=r;games=list;$('pace').textContent='';$('lanes').hidden=true;draw();
    status(run.batch||(run.collection||games).length===goal()?complete():'Пауза. Можно продолжить с сохранённого места.');
  }finally{preparing=busy=false;controls();}
}
async function switchFile(i){
  const [r,list]=await loadStudy(run.batch[i].id);
  run=r;games=list;$('history').value=r.id;draw();
}
async function request(path,label){
  check();
  const cacheable=/^player\/[^/]+\/games\/(?:archives|\d{4}\/\d{2})$/.test(path);
  const cached=archives.get(path);
  if(cached&&Date.now()-cached.at<600000)return cached.data;
  if(run.options.cohort&&run.series?.length>run.lastSeries){budget=100;run.lastSeries=run.series.length;}
  if(run.options.perBand&&budget<=0&&run.collection.length>run.lastYield){
    run.lastYield=run.collection.length;budget=100;
  }
  if(budget--<=0)throw Error('Пауза после серии запросов. Продолжи поиск или создай исследование с более широким фильтром.');
  if(run.retry>Date.now())throw Error('Лимит Chess.com. Продолжи после '+new Date(run.retry).toLocaleTimeString());
  status(label+' · запрос '+(run.requests+1));
  const when=last=Math.max(Date.now(),last+850);
  await new Promise(r=>setTimeout(r,Math.max(0,when-Date.now())));
  check();
  if(run.retry>Date.now())throw Error('Лимит Chess.com. Продолжи после '+new Date(run.retry).toLocaleTimeString());
  run.requests++;
  const controller=new AbortController();controllers.add(controller);
  const timer=setTimeout(()=>controller.abort(),20000);
  try{
    const r=await fetch('https://api.chess.com/pub/'+path,{signal:controller.signal,credentials:'omit'});
    if(r.status===404||r.status===410)return {};
    if(r.status===429)run.retry=Date.now()+Math.max(60,Number(r.headers.get('Retry-After'))||60)*1000;
    if(!r.ok)throw Error('Chess.com · HTTP '+r.status+'. Попробуй продолжить позже.');
    const data=await r.json();
    if(cacheable){
      archives.delete(path);
      while(archives.size>=12)archives.delete(archives.keys().next().value);
      archives.set(path,{at:Date.now(),data});
    }
    return data;
  }catch(e){
    if(e.name==='AbortError'||e instanceof TypeError)throw Error('Нет ответа от Chess.com. Проверь соединение и продолжи поиск.');
    throw e;
  }finally{clearTimeout(timer);controllers.delete(controller);}
}
const resumeKey='lp-research-resume-v1';
let resumeId=null,hiddenRun=false;
function remember(id){
  resumeId=id;
  try{if(id)sessionStorage.setItem(resumeKey,id);else sessionStorage.removeItem(resumeKey);}catch{}
}
function auditTime(){
  const note=$('auditTime');
  if(note&&run?.preview?.focused){
    note.textContent='Первый проход до глубины 16 · около '+Math.ceil(run.preview.ms/60000/+$('speed').value)+' мин при полном расходе лимитов и равномерной нагрузке. Детектор и повторные проходы займут дополнительное время.';
    return;
  }
  if(note&&run?.audit)note.textContent='Ориентир на всю очередь при полном расходе лимитов — '+Math.ceil(run.preview.ms/60000/+$('speed').value)+' мин. Без учёта детектора и повторных проверок на глубине 20–22. Фактическая глубина зависит от устройства.';
}
function performanceSettings(){
  auditTime();
  const s=+$('speed').value;
  $('speedNote').textContent=(s>=3?'На телефоне возможны перегрев и перезагрузка вкладки. ':s===1.5?'Второй движок работает с перерывами. ':'')+
    'Множитель задаёт нагрузку. Фактическая скорость зависит от устройства. Для смены режима поставь анализ на паузу.';
  try{localStorage.setItem('lp-research-settings',JSON.stringify([s,$('background').value]));}catch{}
}
try{
  const [s,b]=JSON.parse(localStorage.getItem('lp-research-settings')||'[]');
  if(speeds.includes(s))$('speed').value=String(s);
  if(b==='pause')$('background').value=b;
}catch{}
$('speed').onchange=$('background').onchange=performanceSettings;performanceSettings();
async function keepAwake(){
  if(document.hidden||lock&&!lock.released)return;
  try{
    const token=await navigator.wakeLock?.request('screen');
    if(!busy||halt||document.hidden)await token?.release();
    else lock=token;
  }catch{}
}
let reviewer;
function pause(automatic=false){
  if(!busy||preparing||!run)return;
  remember(automatic?run.id:null);
  halt=true;abortRequests();reviewer?.stop();stopEngine();controls();status('Сохраняю…');
}
async function start(fresh){
  if(busy)return;
  remember(null);hiddenRun=false;
  busy=true;halt=false;budget=100;controls();
  const pool=createPool(+$('speed').value,active);
  const cache=new Map();
  function showRate(){
    const measure=pool.rate;
    if(run.reuse){$('pace').textContent='Пересчёт без Stockfish';return;}
    const number=x=>x.toLocaleString('ru',{minimumFractionDigits:2,maximumFractionDigits:2});
    const ratio=measure?.factor!=null?'Сейчас '+(measure.current!=null?'×'+number(measure.current):'—')+
      ' · средняя ×'+number(measure.factor):'Считаю скорость…';
    const absolute=measure?.rate!=null?' · '+number(measure.rate)+' поз./с':'';
    $('pace').textContent=ratio+absolute+' · из кэша '+pool.stats.hits+
      (pool.stats.limited?' · нагрузка снижена после сбоя':pool.cooling?' · второй движок отдыхает':'');
  }
  $('pace').textContent='';$('lanes').hidden=true;
  $('error').textContent='';
  if(fresh){
    run=fresh;games=[];$('history').prepend(option(run));$('history').value=run.id;
  }
  draw();status(run.collection?'Собираю выборку…':'Загружаю дебютную базу…');
  let message;
  try{
    run.lastSeries=run.series?.length||0;
    await save(null,true);
    await keepAwake();
    if(run.collection){
      run.lastYield=run.collection.length;
      await collect(run,request,async()=>{await save();draw();},check,history);
      check();
      if(!run.autoAnalyze){message=complete();return;}
      const groups=splitBands(run);
      $('history').selectedOptions[0].text=option(run).text;
      await install(batchRuns(groups,depthOptionsFromRun(run.options)));
      check();
    }
    reviewer=detector(active);
    // Serialize all persistent changes, including history claims while engines run.
    let writes=Promise.resolve();
    function write(fn){
      const op=writes.then(fn);
      writes=op.catch(()=>{});return op;
    }
    const checkpoint=()=>write(()=>save());
    let cancelled=false;
    const registry={seen:()=>history.seen(),claim:(...args)=>write(()=>history.claim(...args))};
    const completeGame=(w,game)=>write(async()=>{
      const i=run.jobs.indexOf(w);
      if(i<0)throw Error('Партия уже сохранена.');
      // Save the finished game and remove its checkpoint atomically.
      await save(game,false,w);
      run.jobs.splice(i,1);
      games.push(game);
      if(run.target)games.sort((a,b)=>b.date-a.date);
      if(queued())counts[run.batch.findIndex(x=>x.id===run.id)]=games.length;
      draw();
    });
    let lastPaint=0;
    function progress({slots,detecting,availableJobs,waiting,fetching}){
      if(performance.now()-lastPaint<120)return;
      lastPaint=performance.now();showRate();
      const box=$('lanes'),main=slots[0].job||availableJobs[0]||detecting;
      const label=w=>w.probe?'v8 · глубина '+w.probe.depth+' · '+w.next+' / '+w.targets.length:w.targets?'углубление '+w.next+' / '+w.targets.length:
        'позиции '+w.a.whiteCp.length+' / '+(w.g.moves.length+1);
      if(main)status(main.g.players.map(p=>p.name).join(' — ')+' · '+(main===detecting?'детектор':label(main)));
      const rows=[];
      if(!run.reuse)for(const slot of slots){
        const row=document.createElement('div'),id=document.createElement('b'),value=document.createElement('span');
        id.textContent='№'+(slot.id+1);
        value.textContent=Math.round(100*pool.usage(slot))+'%';
        const w=slot.job;
        row.append(id,slot.disabled?'Отключён':w?'Партия '+w.number+' · '+label(w):'Ожидание',value);
        rows.push(row);
      }
      const foot=document.createElement('small');
      foot.textContent=[!run.reuse?'% времени в расчёте':'',detecting?'Детектор · партия '+detecting.number:'',
        waiting>1?'В очереди детектора '+(waiting-1):'',fetching?'Подбираю партии':'',reviewer.fallback?'Детектор в основном потоке':''].filter(Boolean).join(' · ');
      box.replaceChildren(...rows,foot);box.hidden=false;
      $('bar').value=games.length+run.jobs.reduce((n,w)=>n+w.a.whiteCp.length/(w.g.moves.length+1),0);
    }
    while(queued()?next()>=0:games.length<goal()){
      check();
      if(queued()&&run.id!==run.batch[next()].id)await switchFile(next());
      check();
      if(run.audit){
        await auditNext({run,pool,check,save:checkpoint,complete:completeGame,analyze:reviewer.analyze,cache,
          progress:(n,total,d)=>{
            status('Партия '+(games.length+1)+' · глубина '+d+' · позиция '+(n+1)+' / '+total);
            $('pace').textContent='Проверка · нагрузка ×'+pool.stats.speed+(pool.stats.limited?' · снижена после сбоя':'');
          }});
        continue;
      }
      if(!run.reuse){
        await pool.prepare([run.options.limits,run.options.smart&&run.options.deep],(l,i,total)=>
          status('Калибровка ×1 · глубина '+l.d+' · '+i+' / '+total));
        check();
      }
      await processQueue({run,games,pool,active,fill:list=>sample(run,list,(...args)=>{
        if(cancelled)throw Error('Пауза');
        return request(...args);
      },checkpoint,registry),cancel:()=>{cancelled=true;abortRequests();stopEngine();reviewer.stop();},
        save:checkpoint,complete:completeGame,analyze:reviewer.analyze,progress});
      check();showRate();
    }
    message=complete();
  }catch(e){
    if(!halt&&hiddenRun&&/Stockfish|Нет ответа от Chess.com|Failed to fetch|Load failed|aborted|прерван|истекло время/i.test(e.message)){
      remember(run.id);halt=true;
    }
    message=halt?'Пауза. Можно продолжить.':e.message;}
  finally{
    if(!run.reuse&&pool.slots.some(s=>s.busy)){
      showRate();
      const avg=pool.slots.reduce((t,s)=>t+pool.usage(s),0)/pool.slots.length;
      $('pace').textContent+=' · занятость '+Math.round(avg*100)+'%';
    }
    reviewer?.stop();reviewer=null;$('lanes').hidden=true;releaseEngine();lock?.release().catch(()=>{});lock=null;
    if(!halt)remember(null);
    try{await save();}catch{remember(null);message='Не удалось сохранить прогресс. Скачай готовые партии до закрытия вкладки.';}
    busy=false;draw();status(message);
    $('history').selectedOptions[0].text=option(run).text;
    if(resumeId&&!document.hidden)queueMicrotask(restore);
    if(run.collection&&run.collection.length===goal()&&!halt&&!run.autoAnalyze)download();
  }
}
for(let lo=0;lo<=3900;lo+=100){
  const name=lo+'–'+(lo+99);
  $('band').add(new Option(name,name,false,lo===600));
  $('lastBand').add(new Option(name,name,false,lo===1200));
}
$('band').add(new Option('Все рейтинги','0–4000'));
function settings(){
  const cohort=$('kind').value==='cohort',single=$('kind').value==='single'||cohort;
  const multi=$('kind').value==='bands'||cohort;
  for(const [id,label,show] of [['people','peopleLabel',cohort],['days','daysLabel',single],['maxHours','maxLabel',single]]){
    $(label).hidden=!show;$(id).disabled=!show;
  }
  $('band').lastElementChild.hidden=multi;
  if(multi&&$('band').value==='0–4000')$('band').value='600–699';
  const low=$('band').selectedIndex;
  if(multi&&$('lastBand').selectedIndex<low)$('lastBand').selectedIndex=low;
  for(const opt of $('lastBand').options)opt.disabled=multi&&opt.index<low;
  $('lastLabel').hidden=!multi;
  $('countLabel').textContent=single?'Партий на игрока':multi?'Партий на сотню':'Партий';
  const n=$('lastBand').selectedIndex-low+1,total=n*Number($('count').value);
  $('plan').hidden=!multi;
  $('plan').textContent=n+' групп · '+total+' партий'+(Number($('cap').value)===1?' · '+(2*total)+' разных игроков':'');
  $('collect').textContent=multi?'Скачать группы без анализа':'Скачать партии без анализа';
  $('start').textContent=multi?'Собрать и анализировать':'Сразу анализировать';
  if(cohort)$('plan').textContent=n+' групп · '+n*Number($('people').value)+' игроков · '+total*Number($('people').value)+' партий · ZIP по игрокам';
  $('cap').disabled=single;$('capLabel').hidden=single;$('interval').hidden=!single;
  $('ratingLabel').textContent=multi?'Первая сотня':single?'Рейтинг игрока':'Рейтинг обоих';
  $('smartNote').hidden=$('depth').value!=='smart'&&$('depth').value!=='smart8';
  $('sourceHint').textContent=cohort?'Можно ограничить поиск списком игроков.':single?'Можно указать один ник или список для случайного выбора одного игрока.':'Поиск только по трём последним доступным месяцам указанных игроков.';
  $('hint').textContent=single?'Для проверки персональных ориентиров. Все партии игрока должны попасть в выбранный период и его рейтинговую группу. Неполные серии пропускаются.':multi?'Оба игрока входят в одну сотню. Лимит партий на игрока общий для всех групп.':'Рейтинг обоих проверяется на момент игры.';
}
for(const id of ['kind','depth','band','lastBand','count','cap','people'])$(id).oninput=$(id).onchange=settings;
$('kind').onchange=()=>{
  if(['cohort','single'].includes($('kind').value)&&$('count').value==='25')$('count').value='20';
  settings();
};
settings();
function depthOptionsFromRun({smart,deep,limits,threshold,v8}){return {smart,deep,limits,threshold,v8};}
function depthOptions(value=$('depth').value){
  const smart=value==='smart'||value==='smart8';
  const [d,t]=smart?[10,120]:value.split(',').map(Number);
  return {smart,v8:value==='smart8',...(smart?{deep:{d:14,t:1000},threshold:4}:{}),limits:{d,t}};
}
$('form').onsubmit=e=>{
  e.preventDefault();
  const [lo,hi]=$('band').value.split('–').map(Number),[mode,clock='']=$('clock').value.split(':');
  const cohort=$('kind').value==='cohort',single=cohort||$('kind').value==='single',hours=single?Number($('hours').value):0;
  const names=[...new Set($('names').value.toLowerCase().split(/[\s,;]+/).filter(Boolean))];
  if(names.some(n=>!(/^[a-z0-9_-]{2,50}$/.test(n)))){$('error').textContent='Проверь ники Chess.com.';return;}
  const fresh=newStudy({lo,hi,mode,clock,names,single,hours,...depthOptions(),count:+$('count').value,cap:single?null:+$('cap').value,label:(single?'Один · '+hours+' ч · ':'')+$('band').value+' · '+$('clock').selectedOptions[0].text});
  if(single){
    const o=fresh.options;
    Object.assign(o,{days:+$('days').value,maxHours:+$('maxHours').value,anchor:fresh.started,each:o.count,cohort});
    try{validateWindow(o);}catch(err){$('error').textContent=err.message;return;}
    if(cohort){
      o.people=+$('people').value;o.hi=+$('lastBand').value.split('–')[1];
      o.clockLabel=$('clock').selectedOptions[0].text;
      o.count*=o.people*(o.hi+1-o.lo)/100;
      o.label=o.lo+'–'+o.hi+' · серии по '+o.each+' · '+o.clockLabel;
    }
    o.label+=' · '+hours+'–'+o.maxHours+' ч · '+o.days+' дн.';
  }
  if($('kind').value==='bands'){
    const o=fresh.options;
    o.hi=Number($('lastBand').value.split('–')[1]);
    o.perBand=o.count;o.count*=(o.hi+1-o.lo)/100;
    o.clockLabel=$('clock').selectedOptions[0].text;
    o.label=o.lo+'–'+o.hi+' · по '+o.perBand+' · '+o.clockLabel;
    fresh.collection=[];fresh.autoAnalyze=e.submitter?.id!=='collect';
  }else if(e.submitter?.id==='collect')fresh.collection=[];
  start(fresh);
  window.scrollTo(0,0);
};
$('toggle').onclick=()=>busy?pause():start();
$('history').onchange=select;
$('savedDepth').replaceChildren(...Array.from($('depth').options,x=>x.cloneNode(true)));
async function prepareBatch(task){
  if(busy)return;
  preparing=busy=true;controls();$('error').textContent='';
  try{await task();return true;}
  catch(err){$('error').textContent=err.message;status(err.message);return false;}
  finally{preparing=busy=false;controls();}
}
$('analyze').onclick=async()=>{
  const depth=depthOptions($('savedDepth').value);
  if(run.options.perBand||run.options.cohort){
    if(await prepareBatch(()=>install(batchRuns(run.options.cohort?splitSeries(run):splitBands(run),depth))))start();
    return;
  }
  if(!run.batch)return start(fromCollection(run,depth));
  if(await prepareBatch(async()=>{
    const store=db.transaction('runs').objectStore('runs');
    const sources=await Promise.all(run.batch.map(x=>result(store.get(x.id))));
    await install(batchRuns(sources,depth));
  }))start();
};
$('auditMode').onchange=()=>{$('focusHelp').hidden=$('auditMode').value!=='extended';};
$('auditReports').onchange=async e=>{
  const files=Array.from(e.target.files);e.target.value='';
  if(!files.length||busy)return;
  await prepareBatch(async()=>{
    let cancelled=false;
    const worker=detector(()=>!cancelled),cancel=$('cancelPlan');
    cancel.hidden=false;cancel.onclick=()=>{cancelled=true;worker.stop();};
    try{
      const rows=await savedRuns(files,(name,i)=>{
        if(cancelled)throw Error('Отменено');
        $('planStatus').textContent='Читаю отчёт '+i+' · '+name;
      });
      await planBatch(rows,worker.analyze,(i,n)=>{
        if(cancelled)throw Error('Отменено');
        $('planStatus').textContent='Отбор без Stockfish · партия '+i+' / '+n;
      },$('auditMode').value==='extended');
      if(cancelled)return;
      cancel.disabled=true;
      await install(rows);
      $('planStatus').textContent='';$('pace').textContent='';
      status('План готов. Выбери нагрузку и запусти проверку.');
    }catch(err){
      if(!cancelled){$('planStatus').textContent=err.message;throw err;}
      $('planStatus').textContent='Подготовка отменена.';
    }finally{worker.stop();cancel.hidden=true;cancel.disabled=false;cancel.onclick=null;}
  });
};
$('savedReports').onchange=async e=>{
  const files=Array.from(e.target.files);e.target.value='';
  if(!files.length||busy)return;
  if(await prepareBatch(async()=>{
    const rows=await savedRuns(files,(name,i)=>$('error').textContent='Проверяю отчёт '+i+' · '+name);
    await install(rows);$('error').textContent='';
  }))start();
};
$('file').onchange=async e=>{
  const files=Array.from(e.target.files);if(!files.length||busy)return;
  await prepareBatch(async()=>{
    const rows=await readFiles(files,(name,i,total)=>{
      $('error').textContent='Проверяю '+i+' / '+total+' · '+name;
    });
    await install(rows);$('error').textContent='';
  });
  e.target.value='';
};
$('zip').onclick=()=>prepareBatch(async()=>{
  const blob=await reportsZip(run.batch,async(item,i)=>{
    status('Собираю архив · '+(i+1)+' / '+run.batch.length);
    const [r,list]=await loadStudy(item.id);return exportStudy(r,list);
  });
  saveBlob(blob,'last-plan-reports-'+run.started+'.zip');status(complete());
});
$('download').onclick=download;
function download(){
  if(run.options.cohort)return prepareBatch(async()=>{
    const groups=splitSeries(run,run.collection||games),raw=!!run.collection;
    const files=groups.map(r=>({name:r.fileName,count:r.collection.length}));
    const blob=await reportsZip(files,(_,i)=>raw?exportCollection(groups[i]):exportStudy(groups[i],groups[i].collection),raw?'games':'report');
    saveBlob(blob,'last-plan-series-'+run.started+'.zip');
  });
  if(run.collection&&run.options.perBand)return prepareBatch(async()=>{
    const groups=splitBands(run);
    const files=groups.map(r=>({name:r.fileName,count:r.collection.length}));
    const blob=await reportsZip(files,(_,i)=>exportCollection(groups[i]),'games');
    saveBlob(blob,'last-plan-groups-'+run.started+'.zip');
  });
  saveBlob(new Blob([JSON.stringify(run.collection?exportCollection(run):exportStudy(run,games))],{type:'application/json'}),
    (run.collection?'last-plan-games-':'last-plan-')+run.started+'-'+(run.collection||games).length+'.json');
}
function saveBlob(blob,name){
  const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
};
function suspend(){
  if(busy&&!preparing&&!halt&&run)pause(true);
}
function restore(){
  if(document.hidden||!run)return;
  if(busy){
    if(!preparing&&!halt){keepAwake();remember(null);}
    return;
  }
  if(resumeId===run.id){
    remember(null);
    if(!$('toggle').disabled)start();
  }
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){restore();return;}
  if(!busy||preparing||halt||!run)return;
  hiddenRun=true;remember(run.id);
  if($('background').value==='pause')suspend();
});
window.addEventListener('pagehide',suspend);
document.addEventListener('freeze',suspend);
window.addEventListener('pageshow',restore);
document.addEventListener('resume',restore);
try{
  const req=indexedDB.open('last-plan-research',2);
  req.onblocked=()=>{$('error').textContent='Закрой другие вкладки Last Plan Research для обновления истории партий.';};
  req.onupgradeneeded=()=>{
    if(!req.result.objectStoreNames.contains('runs')){
      req.result.createObjectStore('runs',{keyPath:'id'});
      req.result.createObjectStore('games',{keyPath:['study','id']}).createIndex('study','study');
    }
    upgradeHistory(req.result,req.transaction);
  };
  db=await result(req);
  history=gameHistory(db);
  db.onversionchange=()=>{db.close();$('error').textContent='Доступно обновление. Перезагрузи страницу.';};
  // Keep history labels only. Loading every pending analysis can exhaust a phone.
  const runs=await new Promise((ok,no)=>{
    const rows=[],req=db.transaction('runs').objectStore('runs').openCursor();
    req.onerror=()=>no(req.error);
    req.onsuccess=()=>{
      const cursor=req.result;
      if(!cursor)return ok(rows);
      const {id,started,collection,audit,reuse,target,options,fileName}=cursor.value;
      rows.push({id,started,collection:collection&&{length:collection.length},audit,reuse,target,options,fileName});
      cursor.continue();
    };
  });
  for(const r of runs.sort((a,b)=>b.started-a.started))$('history').append(option(r));
  try{resumeId=sessionStorage.getItem(resumeKey);}catch{}
  if(resumeId&&runs.some(r=>r.id===resumeId))$('history').value=resumeId;
  else remember(null);
  if(runs.length)await select();
  restore();
  controls();$('error').textContent='';
}catch(e){$('error').textContent='Хранилище браузера недоступно. '+e.message;}
