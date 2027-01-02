import {recover} from './research-recovery.js?v=1';
import {installPilot} from './style-pilot-ui.js?v=8.11';
import {rapidExport,rapidRange,rapidEstimate} from './style-rapid.js';
import {collectFiles,collect,complete,draft,enqueue,reconcile,addHistory,historyFromReport} from './style-lichess.js?v=4';
import {showLab,study} from './style-lab.js?v=9.3.2';
import {schema,readStudies,plan,processGame,summarize,levels,legacyLevels,detector,detect} from './style-study.js?v=6.3';
import {reference as v5Reference} from './style-v5.js?v=5';
import {reference} from './style-v6.js?v=6';
import {cohort,validate} from './style-validation.js?v=6';
import {createPool} from './research-pool.js?v=5';
import {stopEngine} from './research-engine.js?v=6';
const $=id=>document.getElementById(id);
let db,run,games=[],busy=false,active=false,recovery;
async function analyzeWithRecovery(work,show=status){
  recovery=new AbortController();
  const {signal}=recovery;
  try{
    await recover(async()=>{
      try{await work();}
      catch(e){stopEngine();throw e;}
    },{signal,show,progress:()=>run.done+':'+(games[run.done]?.roots?.reduce((n,r)=>n+(r?.stage||0),0)||0)});
  }finally{recovery=null;}
}
const version=()=>run?.detector||'STYLE_V4';
const legacy=()=>run?.detector!==detector;
const status=s=>$('status').textContent=s;
const report=e=>status('Ошибка · '+e.message);
const request=r=>new Promise((resolve,reject)=>{
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
function write(fn){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['runs','games'],'readwrite');
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Не удалось сохранить выборку'));
    fn(tx.objectStore('runs'),tx.objectStore('games'));
  });
}
function save(i){
  return write((runs,store)=>{
    runs.put(run,run.id);
    if(i!=null)store.put(games[i],[run.id,i]);
  });
}
let sampling=false,importing=false,ready=false,overlap=false;
function sampleControls(){
  const blocked=!ready||sampling||importing;
  for(const id of ['lcHistoryFiles','lcHistoryAdd','lcArenas','lcFiles','lcStart','lcClear','lcNames'])$(id).disabled=blocked;
  for(const id of ['lcPreset','lcFirst','lcLast','lcPeople','lcCount','lcStrict'])$(id).disabled=blocked||!!pending;
  $('read').disabled=busy||sampling;
  $('copy').disabled=busy||sampling||!run;
}
function lock(flag){
  pilot.lock(flag);
  busy=flag;
  if(flag&&sampling)overlap=true;
  for(const id of ['v93Go','v93Probe','v92Go','v91Go','v9Go','v9Pilot','v8Go','v87Go','v86Go','v85Go','v84Go','v83Go','v80Go','v8File','positionGo','positionFile','audit','history','go','files','names','mode','speed','full','summary'])$(id).disabled=flag;
  $('pause').hidden=!active;
  if(!flag){
    $('go').disabled=!run||legacy()||run.done===games.length;
    $('audit').disabled=!run||legacy()||run.done!==games.length;
    $('mode').disabled=!!run?.started;
    $('full').disabled=$('summary').disabled=!run;
    $('go').textContent=run?.started?'Продолжить':'Начать';
  }
  sampleControls();
}
function display(){
  $('positionStatus').textContent='';
  showLab(run,games);
  $('bar').max=games.length||1;$('bar').value=run?.done||0;
  $('stats').replaceChildren();
  $('copy').hidden=!run||!legacy();
  $('audit').hidden=!run||legacy()||run.done!==games.length;
  if(!run)return;
  $('mode').value=run.mode;
  $('mode').querySelector('[value=off]').disabled=!!run.lichess&&!run.saved;
  $('info').textContent=games.length+' партий · '+run.targets+' сторон · '+run.needed+' позиций · '+run.saved+' готовых · '+run.duplicates+' повторов · исключено '+run.skipped;
  if(run.lichess)$('info').textContent='Lichess · '+run.lichess.perPlayer+' партий на игрока · '+games.length+' партий с оценками · '+run.needed+' позиций для MultiPV';
  const ratings=games.flatMap(g=>g.lichess&&g.clock==='600+0'?g.targets.map(j=>rapidEstimate(g.players[j].rating)):[]).filter(Number.isFinite);
  if(ratings.length)$('info').textContent+=' · Chess.com Rapid ≈ '+Math.min(...ratings)+'–'+Math.max(...ratings)+' (по выбранным сторонам с оценкой)';
  status((legacy()?'Архив '+version()+' · ':'V6 · ')+'Обработано '+run.done+' из '+games.length);
  if(!run.done)return;
  const {players,overall}=summarize(games.slice(0,run.done),version());
  const axes={aggr:'Агрессия',risk:'Риск',press:'Давление',simpl:'Упрощение',greed:'Жадность',stub:'Упорство'};
  if(run.audit){
    const box=document.createElement('details'),head=document.createElement('summary');
    head.textContent='Повторяемость · '+run.audit.v6.players+' игроков · V5 → V6';box.open=true;box.append(head);
    const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—';
    for(const [k,label] of Object.entries(axes)){
      const a=run.audit.v5.axes[k],b=run.audit.v6.axes[k];
      const line=document.createElement('p');
      line.textContent=label+' · '+fmt(a.halfCorrelation)+' → '+fmt(b.halfCorrelation)+' · пар '+a.pairs+' → '+b.pairs+
        ' · разброс V6 '+fmt(b.observedSD)+' / случайный '+fmt(b.randomSD);
      box.append(line);
    }
    $('stats').append(box);
  }
  const ranked=Object.entries(players).sort((a,b)=>b[1].games-a[1].games).slice(0,40);
  for(const [name,p] of [['Вся выборка · по решениям',overall],...ranked]){
    if(p.games<3)continue;
    const d=document.createElement('details'),head=document.createElement('summary');
    d.open=p===overall;head.textContent=name+' · '+p.games+(p===overall?' сторон':' партий');d.append(head);
    for(const [k,label] of Object.entries(axes)){
      const line=document.createElement('p');line.textContent=label+' · '+(p.traits[k]??'—')+' · развилок '+p.traits._cnt[k];
      const evidence=p.traits._detail[k];
      if(!legacy())line.textContent+=' · партий '+evidence.games+' · информация '+evidence.information.toFixed(2);
      const detail=run.audit?.v6.axes[k].players.find(x=>x.name===name);
      if(p!==overall&&detail?.ci&&p.traits[k]!=null)line.textContent+=' · интервал 95% '+detail.ci.map(x=>x.toFixed(1)).join('–');
      d.append(line);
    }
    $('stats').append(d);
  }
}
async function load(id){
  const tx=db.transaction(['runs','games']);
  const [meta,list]=await Promise.all([request(tx.objectStore('runs').get(id)),
    request(tx.objectStore('games').getAll(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER])))]);
  if(!meta||list.length!==meta.count)throw Error('Неполная запись');
  run=meta;games=list;display();
}
function withSampleLock(fn){
  if(!navigator.locks)return fn();
  return navigator.locks.request('last-plan-style-sample',{ifAvailable:true},async lock=>{
    if(!lock)throw Error('Сбор или импорт уже выполняется в другой вкладке.');
    await fn();
  });
}
async function sampleTask(fn){
  if(!ready||sampling||importing)return;
  sampling=true;overlap=busy;sampleControls();
  try{await withSampleLock(fn);}
  catch(e){describe(e.message);}
  finally{sampling=false;if(!busy)lock(false);else sampleControls();}
}
async function task(fn,exclusive=false){
  if(busy||(exclusive&&sampling))return;
  importing=exclusive;lock(true);
  try{
    if(exclusive)await withSampleLock(fn);
    else await fn();
  }catch(e){report(e);if(exclusive)$('lcProgress').textContent=e.message;}
  finally{importing=false;lock(false);}
}
$('history').onchange=()=>task(()=>load($('history').value));
$('read').onclick=()=>task(async()=>{
  if(!$('files').files.length)throw Error('Выбери PGN, JSON или ZIP.');
  status('Читаю партии…');
  const data=await readStudies([...$('files').files],$('names').value,n=>status('Проверено '+n));
  const list=data.games,meta={created:Date.now(),id:crypto.randomUUID(),detector,title:'V6 · '+new Date().toLocaleString('ru')+' · '+$('files').files[0].name,
    mode:'smart',count:list.length,duplicates:data.duplicates,skipped:data.skipped,needed:0,saved:0,targets:0,done:0};
  for(const [i,g] of list.entries()){
    const {indices}=plan(g);
    meta.targets+=g.targets.length;meta.needed+=indices.length;meta.saved+=indices.filter(i=>g.roots[i]).length;
    if(i%8===0)await new Promise(r=>setTimeout(r,0));
  }
  if(meta.saved===meta.needed&&meta.saved)meta.mode='off';
  await register(meta,list);
  await historyRegistry();
  describe();
},true);
const draftKey='lichess-pending-1',historyKey='lichess-exclusion-1';
let pending,controller,historySize=0;
const field=id=>+$(id).value;
for(let n=400;n<=2400;n+=100){
  for(const id of ['lcFirst','lcLast'])$(id).add(new Option(n+'–'+(n+99),n,false,n===(id==='lcFirst'?1000:1500)));
}
function previewRapid(){
  $('lcRapid').textContent='Chess.com Rapid · '+rapidRange(field('lcFirst'),field('lcLast')+99);
}
for(const id of ['lcFirst','lcLast'])$(id).addEventListener('change',previewRapid);
previewRapid();
$('lcPreset').onclick=()=>{
  if(pending||sampling||importing||!ready)return;
  $('lcFirst').value='1100';$('lcLast').value='1400';
  $('lcPeople').value='10';$('lcCount').value='40';$('lcStrict').checked=true;
  previewRapid();
  describe('1 600 партий · 10 игроков на сотню. Проверь историю исключений перед сбором.');
};
function describe(message=''){
  const d=pending;
  $('lcStop').hidden=!controller;
  $('lcClear').hidden=!d||!!controller;
  $('lcStart').textContent=d?'Продолжить сбор':'Собрать партии';
  sampleControls();
  $('lcProgress').textContent=message;
  $('lcGroups').replaceChildren();
  $('lcHistorySize').textContent='Участников из прежних исследований · '+historySize;
  if(!d)return;
  $('lcStrict').checked=d.historyStrict!==false;
  const groups=Object.keys(d.groups);
  $('lcFirst').value=groups[0];$('lcLast').value=groups.at(-1);previewRapid();
  $('lcPeople').value=d.people;$('lcCount').value=d.count;
  for(const [k,n] of Object.entries(d.groups)){
    const row=document.createElement('div');row.className='line';
    row.textContent=k+'–'+(+k+99)+' · Chess.com '+rapidRange(+k,+k+99)+' · '+n+' из '+d.people+' игроков · '+n*d.count+' партий';
    $('lcGroups').append(row);
  }
  if(d.repaired)$('lcGroups').append('Исключено из старого черновика · '+d.repaired+' партий. ');
  $('lcGroups').append('Проверено архивов · '+d.checked.length+' · заблокировано кандидатов · '+(d.rejected?.size||0));
}
function checkpoint(){
  return write((runs,store)=>pending?store.put(pending,draftKey):store.delete(draftKey));
}
async function historyRegistry(){
  const registry={names:new Set(),ids:new Set()};
  const tx=db.transaction(['runs','games']);
  const runs=await request(tx.objectStore('runs').getAll());
  for(const r of runs)for(const id of r.lichess?.ids||[])registry.ids.add(id);
  // Bound each read transaction so analysis checkpoints can interleave with a large history.
  const old=await request(db.transaction('games').objectStore('games').get(historyKey));
  for(const id of old?.ids||[])registry.ids.add(id);
  for(const name of old?.names||[])registry.names.add(name);
  let last;
  do{
    const range=IDBKeyRange.lowerBound(last||[],!!last);
    last=await new Promise((resolve,reject)=>{
      const tx=db.transaction('games'),req=tx.objectStore('games').openCursor(range);
      let count=0;
      req.onerror=()=>reject(req.error);tx.onabort=()=>reject(tx.error);
      req.onsuccess=()=>{
        const cursor=req.result;
        if(!cursor){resolve(null);return;}
        addHistory(registry,cursor.value);
        if(++count===64)resolve(cursor.key);
        else cursor.continue();
      };
    });
  }while(last);
  historySize=registry.names.size;
  return registry;
}
$('lcHistoryAdd').onclick=()=>sampleTask(async()=>{
  const files=[...$('lcHistoryFiles').files];
  if(!files.length)throw Error('Выбери JSON прежних исследований Lichess.');
  const old=await request(db.transaction('games').objectStore('games').get(historyKey));
  const registry={ids:new Set(old?.ids||[]),names:new Set(old?.names||[])};
  for(const f of files)historyFromReport(JSON.parse(await f.text()),registry);
  await write((runs,store)=>store.put({ids:[...registry.ids],names:[...registry.names]},historyKey));
  $('lcHistoryFiles').value='';
  await historyRegistry();
  describe('Список исключений обновлён. Исходные исследования не изменены.');
});
$('lcClear').onclick=()=>sampleTask(async()=>{
  if(!confirm('Сбросить незавершённый сбор Lichess? Готовые выборки сохранятся.'))return;
  pending=null;$('lcStrict').checked=true;await checkpoint();describe();
});
$('lcStop').onclick=()=>controller?.abort();
$('lcStart').onclick=()=>sampleTask(async()=>{
  try{
    // Refresh the shared draft after acquiring the cross-tab lock.
    pending=await request(db.transaction('games').objectStore('games').get(draftKey));
    pending??=draft(field('lcFirst'),field('lcLast'),field('lcPeople'),field('lcCount'),Date.now(),$('lcStrict').checked);
    const d=pending;
    const history=await historyRegistry(),excluded=history.ids;
    const {guard,removed}=reconcile(d,excluded,history.names);
    if(removed)d.repaired=(d.repaired||0)+removed;
    const names=$('lcNames').value.split(/[;,\s]+/).filter(Boolean);
    enqueue(d,names.map(s=>[s,null]),guard);
    await checkpoint();
    if(removed)describe('Из черновика исключено '+removed+' партий с повторными участниками. Добираю квоты.');
    controller=new AbortController();
    const files=[...$('lcFiles').files];
    const ids=$('lcArenas').value.trim().split(/[;,\s]+/).filter(Boolean);
    if(files.length&&ids.length)throw Error('Выбери один источник · файлы или арены.');
    if(!complete(d)){
      describe('Собираю партии…');
      await recover(async()=>{
        if(files.length||ids.length)await collectFiles(d,files,excluded,controller.signal,checkpoint,describe,ids,guard);
        else await collect(d,excluded,controller.signal,checkpoint,describe,guard);
      },{signal:controller.signal,show:describe,progress:()=>d.games.length});
      if(controller.signal.aborted){await checkpoint();controller=null;describe('Пауза. Сбор сохранён.');return;}
    }
    controller=null;
    if(!complete(d)){
      describe(files.length||ids.length?'Не хватает серий. Добавь ещё арены или PGN либо оставь поля пустыми для поиска по игрокам.':'Квоты ещё не заполнены. Продолжи сбор или добавь другие ники Lichess.');
      return;
    }
    describe('Готовлю выборку…');
    const list=d.games,groups=Object.keys(d.groups),range=groups[0]+'–'+(+groups.at(-1)+99);
    const meta={created:Date.now(),id:crypto.randomUUID(),detector,
      title:'Lichess · '+range+' · '+list.length+' партий · '+new Date().toLocaleString('ru'),
      lichess:{groups:d.groups,perPlayer:d.count,since:d.since,until:d.until,historyStrict:d.historyStrict!==false,uniqueParticipants:true,ids:list.map(g=>g.lichess.id)},
      mode:'smart',count:list.length,duplicates:0,skipped:0,needed:0,saved:0,targets:list.length,done:0};
    for(const [i,g] of list.entries()){
      meta.needed+=plan(g).indices.length;
      if(i%10===0)await new Promise(r=>setTimeout(r,0));
    }
    const opened=await register(meta,list,true);
    historySize=new Set([...history.names,...list.flatMap(g=>g.players.map(p=>p.name.toLowerCase()))]).size;
    pending=null;$('lcStrict').checked=true;$('lcNames').value='';$('lcFiles').value='';$('lcArenas').value='';
    describe('Готово · '+list.length+' партий. '+(opened?'Выборка открыта ниже.':'Выборка сохранена в истории. Текущая выборка осталась открытой.'));
  }catch(e){
    controller=null;
    describe(e.name==='AbortError'?'Пауза. Сбор сохранён.':'Сбор остановлен · '+e.message);
  }
});
async function register(meta,list,finish=false){
  await write((runs,store)=>{if(finish)store.delete(draftKey);runs.put(meta,meta.id);list.forEach((g,i)=>store.put(g,[meta.id,i]));});
  // A concurrent analysis may finish or pause while the collection is still running.
  const open=!finish||(!busy&&(!overlap||!run));
  const history=$('history'),selected=history.value;
  history.prepend(new Option(meta.title,meta.id));
  if(!open){history.value=selected;return false;}
  run=meta;games=list;history.value=meta.id;display();
  return true;
}
$('copy').onclick=()=>task(async()=>{
  if(!run||!legacy())return;
  const list=games.map(({sides,skip,batch,...g})=>g);
  const saved=list.reduce((n,g)=>n+plan(g).indices.filter(i=>g.roots[i]).length,0);
  const meta={...run,audit:undefined,id:crypto.randomUUID(),created:Date.now(),title:'V6 · '+run.title,
    saved,mode:saved?'off':'smart',detector,done:0,started:false};
  await register(meta,list);
},true);
for(const [id,version] of [['positionGo','V7'],['v80Go','V8'],['v83Go','V8.3'],['v84Go','V8.4'],['v85Go','V8.5'],['v86Go','V8.6'],['v87Go','V8.7'],['v8Go','V8.8'],['v9Go','V9.0'],['v91Go','V9.1'],['v92Go','V9.2'],['v93Go','V9.3']])$(id).onclick=()=>task(async()=>{
  if(!run)return;
  active=true;lock(true);
  const progress=s=>{$('positionStatus').textContent=s;status(s);};
  $('positionPause').hidden=false;
  try{await analyzeWithRecovery(()=>study(run,games,()=>active,progress,version),progress);}
  finally{
    $('positionPause').hidden=true;
    if(!active)progress(version+' · пауза. Для продолжения снова нажми кнопку '+version+'.');
    active=false;
  }
});
$('positionPause').onclick=()=>{active=false;recovery?.abort();stopEngine();};
$('pause').onclick=()=>{active=false;recovery?.abort();stopEngine();status('Сохраняю…');};
async function execute(){
  active=true;lock(true);
  try{await analyzeWithRecovery(executeAttempt);}
  finally{active=false;stopEngine();display();}
}
async function executeAttempt(){
  const current=await request(db.transaction('runs').objectStore('runs').get(run.id));
  if(current.done!==run.done||current.started!==run.started)await load(run.id);
  if(run.done===games.length)return;
  if(!run.started)run.mode=$('mode').value;
  const offline=run.mode==='off';
  if(offline&&!run.saved)throw Error('Для этой выборки нет готовых оценок. Выбери умную глубину.');
  if(!active)return;
  const pool=offline?null:createPool(+$('speed').value,()=>active);
  let i=run.done;
  try{
    run.started=true;await save();
    while(active&&i<games.length){
      status('Партия '+(i+1)+' из '+games.length+' · проверка стиля');
      const ok=await processGame(games[i],pool,()=>active,async p=>{
        status('Партия '+(i+1)+' из '+games.length+' · полуход '+(p.i+1)+' · глубина до '+p.d+' · поисков '+p.work);
        if(p.work%5===0)await save(i);
      },offline);
      if(!ok)break;
      run.done=i+1;await save(i);i++;$('bar').value=i;
    }
  }finally{
    stopEngine();
    if(i<games.length)await save(i);
  }
}
$('go').onclick=()=>task(async()=>{
  if(navigator.locks)await navigator.locks.request('lp-style-'+run.id,{ifAvailable:true},async l=>{
    if(!l)throw Error('Выборка уже открыта в другой вкладке.');
    await execute();
  });
  else await execute();
});
$('audit').onclick=()=>task(async()=>{
  const names=new Set(cohort(games).map(p=>p.name));
  if(!names.size)throw Error('Для проверки нужен хотя бы один игрок с 10 партиями.');
  active=true;lock(true);
  try{await analyzeWithRecovery(async()=>{
    const selected=games.filter(g=>g.targets.some(j=>names.has(g.players[j].name)));
    const previous=[];
    for(const g of selected){
      status('V5 без движка · '+(previous.length+1)+' из '+selected.length);
      const sides=await detect({...g,targets:g.targets.filter(j=>names.has(g.players[j].name))},()=>active,true);
      if(!active||!sides)return;
      previous.push({...g,sides});
    }
    const test=(list,old)=>validate(list,old,()=>active,k=>status('Проверка '+(old?'V5':'V6')+' · '+k));
    const v5=await test(previous,true);
    if(!active||!v5)return;
    const v6=await test(selected,false);
    if(!active||!v6)return;
    // Do not overwrite another tab's run state during the independent audit.
    const latest=await request(db.transaction('runs').objectStore('runs').get(run.id));
    if(latest.done!==run.done)throw Error('Запись изменилась. Открой её снова.');
    run={...latest,audit:{v5,v6}};await save();display();
  });}finally{if(!active)status('Проверка остановлена. Анализ партий сохранён.');active=false;}
});
function download(full){
  const data={schema,detector:run.detector||'STYLE_V4',reference:legacy()?(version()==='STYLE_V5'?v5Reference:undefined):reference,engine:'Stockfish 19 lite',levels:version()==='STYLE_V4'?legacyLevels:levels,pov:'side-to-move',plyBase:0,
    run,summary:summarize(games.slice(0,run.done)),...rapidExport(games,full)};
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  link.download='last-plan-style-'+(full?'full':'summary')+'-'+Date.now()+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
$('summary').onclick=()=>download(false);$('full').onclick=()=>download(true);
const pilot=installPilot($,task,()=>({games,title:run?.title}));
task(async()=>{
  await pilot.init();
  const r=indexedDB.open('last-plan-style',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('runs');r.result.createObjectStore('games');};
  db=await request(r);
  pending=await request(db.transaction('games').objectStore('games').get(draftKey));
  if(pending){
    const groups=Object.keys(pending.groups);
    $('lcFirst').value=groups[0];$('lcLast').value=groups.at(-1);
    $('lcPeople').value=pending.people;$('lcCount').value=pending.count;
    describe('Сохранён незавершённый сбор.');
  }
  await historyRegistry();
  describe(pending?'Сохранён незавершённый сбор.':'');
  const runs=await request(db.transaction('runs').objectStore('runs').getAll());
  for(const x of runs.sort((a,b)=>(b.created||0)-(a.created||0)))$('history').add(new Option(x.title,x.id));
  if(runs.length)await load(runs[0].id);
  else status('Выбери файл и подготовь выборку.');
  ready=true;
});
