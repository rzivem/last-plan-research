import {replaceScore,replay,emptyAnalysis,appendScore,finishGame,summary,opponentSummary,exportStudy} from './research-core.js?v=5';
import {deepTargets,readyBook,stopEngine,releaseEngine,evaluate} from './research-engine.js?v=4';
import {openingCatalog} from './openings.js?v=3';
import {GROUPS,CAUSES} from './weaknesses.js?v=3';
import {sample,newStudy} from './research-sample.js?v=5';
const $=id=>document.getElementById(id),status=s=>$('status').textContent=s;
const result=req=>new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
let db,run,games=[],busy=false,halt=false,controller,lock,last=0,budget;
const active=()=>!halt;
function check(){if(halt)throw Error('Пауза');}
function save(game){
  return new Promise((ok,no)=>{
    const tx=db.transaction(['runs','games'],'readwrite');
    tx.oncomplete=ok;tx.onabort=()=>no(tx.error||Error('Ошибка сохранения'));
    tx.objectStore('runs').put(run);
    if(game)tx.objectStore('games').put({study:run.id,id:game.id,data:game});
  });
}
const goal=()=>run.available??run.options.count;
const complete=()=>goal()<run.options.count?'Архив исчерпан. Найдено '+goal()+' из '+run.options.count+'. Игрок не менялся.':'Исследование завершено.';
function controls(){
  $('history').disabled=$('start').disabled=busy;
  $('toggle').disabled=busy?halt:!run||games.length>=goal();
  $('toggle').textContent=busy?'Пауза':$('toggle').disabled?'Готово':'Продолжить';
  $('download').disabled=!games.length;
}
function draw(){
  const o=run.options,n=games.length,s=summary(games,run.target);
  $('panel').hidden=false;
  $('info').textContent=(run.target?run.target+' · ':'')+o.label+' · '+n+' / '+goal();
  $('counts').textContent='Игроков '+s.players+' · Архивов '+run.archives+' · Позиций '+(games.reduce((t,g)=>t+g.moves.length+1,0)+(run.work?.a.whiteCp.length||0));
  $('bar').max=goal();$('bar').value=n;
  const box=$('stats');box.replaceChildren();
  function line(name,value,parent=box){
    const row=document.createElement('div'),b=document.createElement('b');
    row.className='line';b.textContent=value;row.append(name,b);parent.append(row);
  }
  if(n){
    line('Средняя точность',s.accuracy.toFixed(1)+'%');
    line(run.target?'Ошибки игрока':'Ошибки обеих сторон',s.weaknesses.errors);
    const w=s.weaknesses,unknown=w.groups.unknown;
    line('Без объяснения',unknown.errors+' / '+w.errors);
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
      const note=document.createElement('small');
      note.textContent=s.repeated.length?'Повторяемость · партий с ошибкой из всех разобранных':'Пока нет одинаковых причин в разных партиях.';
      box.append(note);
      for(const r of s.repeated)line(r.label,r.games+' / '+r.total);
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
  return new Option(new Date(r.started).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · '+r.options.label,r.id);
}
async function select(){
  busy=true;controls();
  try{
    const id=$('history').value,tx=db.transaction(['runs','games']);
    const [r,rows]=await Promise.all([result(tx.objectStore('runs').get(id)),result(tx.objectStore('games').index('study').getAll(id))]);
    run=r;games=rows.map(row=>row.data);if(run.target)games.sort((a,b)=>b.date-a.date);draw();
    status(games.length===goal()?complete():'Пауза. Можно продолжить с сохранённого места.');
  }finally{busy=false;controls();}
}
async function request(path,label){
  check();
  if(budget--<=0)throw Error('Пауза после 100 запросов. Продолжи поиск или создай исследование с более широким фильтром.');
  if(run.retry>Date.now())throw Error('Лимит Chess.com. Продолжи после '+new Date(run.retry).toLocaleTimeString());
  status(label+' · запрос '+(run.requests+1));
  await new Promise(r=>setTimeout(r,Math.max(0,last+850-Date.now())));
  check();last=Date.now();run.requests++;
  controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  try{
    const r=await fetch('https://api.chess.com/pub/'+path,{signal:controller.signal,credentials:'omit'});
    if(r.status===404||r.status===410)return {};
    if(r.status===429)run.retry=Date.now()+Math.max(60,Number(r.headers.get('Retry-After'))||60)*1000;
    if(!r.ok)throw Error('Chess.com · HTTP '+r.status+'. Попробуй продолжить позже.');
    return await r.json();
  }catch(e){
    if(e.name==='AbortError'||e instanceof TypeError)throw Error('Нет ответа от Chess.com. Проверь соединение и продолжи поиск.');
    throw e;
  }finally{clearTimeout(timer);controller=null;}
}
function pause(){
  if(!busy||!run)return;
  halt=true;controller?.abort();stopEngine();controls();status('Сохраняю…');
}
async function start(fresh){
  if(busy)return;
  busy=true;halt=false;budget=100;controls();
  $('error').textContent='';
  if(fresh){
    run=newStudy(fresh);games=[];$('history').prepend(option(run));$('history').value=run.id;
  }
  draw();status('Загружаю дебютную базу…');
  let message;
  try{
    await save();
    try{lock=await navigator.wakeLock?.request('screen');}catch{}
    const [catalog]=await Promise.all([openingCatalog(),readyBook()]);
    if(!catalog)throw Error('Не загрузился справочник дебютов.');
    while(games.length<goal()){
      check();
      if(!run.work){
        await sample(run,games,request,save);check();
        run.work={g:run.pending.shift(),a:emptyAnalysis()};await save();draw();
      }
      const {g,a}=run.work,fens=replay(g),title=g.players.map(p=>p.name).join(' — ');
      for(let i=a.whiteCp.length;i<fens.length;i++){
        check();status(title+' · Stockfish · '+(i+1)+' / '+fens.length);
        const r=await evaluate(fens[i],run.options.limits);check();
        appendScore(a,r,i);
        $('bar').value=games.length+a.whiteCp.length/fens.length;
        if(i%5===4)await save();
      }
      if(run.options.smart){
        const work=run.work;
        if(!work.targets){
          work.targets=deepTargets(g.moves,a,run.options.threshold);
          work.next=0;await save();
        }
        while(work.next<work.targets.length){
          check();
          const i=work.targets[work.next];
          status(title+' · Углубляю · '+(work.next+1)+' / '+work.targets.length);
          const r=await evaluate(fens[i],run.options.deep);check();
          replaceScore(a,r,i);work.next++;await save();
        }
      }
      status(title+' · Проверяю ситуации и слабости…');
      const game=await finishGame(g,a,fens,catalog,active);check();
      if(!game)throw Error('Разбор не завершён.');
      const work=run.work;run.work=null;
      try{await save(game);}catch(e){run.work=work;throw e;}
      games.push(game);draw();
    }
    message=complete();
  }catch(e){message=halt?'Пауза. Можно продолжить.':e.message;}
  finally{
    releaseEngine();lock?.release().catch(()=>{});lock=null;
    try{await save();}catch{message='Не удалось сохранить прогресс. Скачай готовые партии до закрытия вкладки.';}
    busy=false;draw();status(message);
  }
}
function settings(){
  const single=$('kind').value==='single';
  $('cap').disabled=single;$('capLabel').hidden=single;$('interval').hidden=!single;
  $('ratingLabel').textContent=single?'Рейтинг игрока':'Рейтинг обоих';
  $('smartNote').hidden=$('depth').value!=='smart';
  $('sourceHint').textContent=single?'Можно указать один ник или список для случайного выбора одного игрока.':'Поиск только по трём последним доступным месяцам указанных игроков.';
  $('hint').textContent=single?'Рейтинг проверяется только у выбранного игрока. Отбор от новых партий к старым по времени окончания. Сводки игрока и соперников разделены.':'Рейтинг обоих проверяется на момент игры.';
}
$('kind').onchange=$('depth').onchange=settings;settings();
$('form').onsubmit=e=>{
  e.preventDefault();
  const [lo,hi]=$('band').value.split('–').map(Number),[mode,clock='']=$('clock').value.split(':');
  const smart=$('depth').value==='smart',single=$('kind').value==='single',hours=single?Number($('hours').value):0;
  const [d,t]=smart?[10,120]:$('depth').value.split(',').map(Number);
  const names=[...new Set($('names').value.toLowerCase().split(/[\s,;]+/).filter(Boolean))];
  if(names.some(n=>!(/^[a-z0-9_-]{2,50}$/.test(n)))){$('error').textContent='Проверь ники Chess.com.';return;}
  start({lo,hi,mode,clock,names,single,hours,smart,...(smart?{deep:{d:14,t:1000},threshold:4}:{}),limits:{d,t},count:+$('count').value,cap:single?null:+$('cap').value,label:(single?'Один · '+hours+' ч · ':'')+$('band').value+' · '+$('clock').selectedOptions[0].text});
  window.scrollTo(0,0);
};
$('toggle').onclick=()=>busy?pause():start();
$('history').onchange=select;
$('download').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(exportStudy(run,games))],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='last-plan-'+run.started+'-'+games.length+'.json';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
window.addEventListener('pagehide',pause);
try{
  const req=indexedDB.open('last-plan-research',1);
  req.onupgradeneeded=()=>{
    req.result.createObjectStore('runs',{keyPath:'id'});
    req.result.createObjectStore('games',{keyPath:['study','id']}).createIndex('study','study');
  };
  db=await result(req);
  const runs=await result(db.transaction('runs').objectStore('runs').getAll());
  for(const r of runs.sort((a,b)=>b.started-a.started))$('history').append(option(r));
  if(runs.length)await select();
  $('start').disabled=false;$('error').textContent='';
}catch(e){$('error').textContent='Хранилище браузера недоступно. '+e.message;}
