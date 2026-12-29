import {schema,readStudies,plan,processGame,summarize,levels,legacyLevels,detector} from './style-study.js?v=5';
import {reference} from './style-v5.js?v=5';
import {createPool} from './research-pool.js?v=5';
import {stopEngine} from './research-engine.js?v=6';
const $=id=>document.getElementById(id);
let db,run,games=[],busy=false,active=false;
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
function lock(flag){
  busy=flag;
  for(const id of ['read','copy','history','go','files','names','mode','speed','full','summary'])$(id).disabled=flag;
  $('pause').hidden=!active;
  if(!flag){
    $('go').disabled=!run||legacy()||run.done===games.length;
    $('copy').disabled=!run;
    $('mode').disabled=!!run?.started;
    $('full').disabled=$('summary').disabled=!run;
    $('go').textContent=run?.started?'Продолжить':'Начать';
  }
}
function display(){
  $('bar').max=games.length||1;$('bar').value=run?.done||0;
  $('stats').replaceChildren();
  $('copy').hidden=!run||!legacy();
  if(!run)return;
  $('mode').value=run.mode;
  $('info').textContent=games.length+' партий · '+run.targets+' сторон · '+run.needed+' позиций · '+run.saved+' готовых · '+run.duplicates+' повторов · исключено '+run.skipped;
  status((legacy()?'Архив V4 · ':'V5 · ')+'Обработано '+run.done+' из '+games.length);
  if(!run.done)return;
  const {players,overall}=summarize(games.slice(0,run.done),legacy());
  const axes={aggr:'Агрессия',risk:'Риск',press:'Давление',simpl:'Упрощение',greed:'Жадность',stub:'Упорство'};
  const ranked=Object.entries(players).sort((a,b)=>b[1].games-a[1].games).slice(0,40);
  for(const [name,p] of [['Вся выборка · по решениям',overall],...ranked]){
    if(p.games<3)continue;
    const d=document.createElement('details'),head=document.createElement('summary');
    d.open=p===overall;head.textContent=name+' · '+p.games+(p===overall?' сторон':' партий');d.append(head);
    for(const [k,label] of Object.entries(axes)){
      const line=document.createElement('p');line.textContent=label+' · '+(p.traits[k]??'—')+' · развилок '+p.traits._cnt[k];d.append(line);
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
async function task(fn){
  if(busy)return;
  lock(true);
  try{await fn();}catch(e){report(e);}finally{lock(false);}
}
$('history').onchange=()=>task(()=>load($('history').value));
$('read').onclick=()=>task(async()=>{
  if(!$('files').files.length)throw Error('Выбери PGN, JSON или ZIP.');
  status('Читаю партии…');
  const data=await readStudies([...$('files').files],$('names').value,n=>status('Проверено '+n));
  const list=data.games,meta={created:Date.now(),id:crypto.randomUUID(),detector,title:'V5 · '+new Date().toLocaleString('ru')+' · '+$('files').files[0].name,
    mode:'smart',count:list.length,duplicates:data.duplicates,skipped:data.skipped,needed:0,saved:0,targets:0,done:0};
  for(const [i,g] of list.entries()){
    const {indices}=plan(g);
    meta.targets+=g.targets.length;meta.needed+=indices.length;meta.saved+=indices.filter(i=>g.roots[i]).length;
    if(i%8===0)await new Promise(r=>setTimeout(r,0));
  }
  if(meta.saved===meta.needed&&meta.saved)meta.mode='off';
  await register(meta,list);
});
async function register(meta,list){
  await write((runs,store)=>{runs.put(meta,meta.id);list.forEach((g,i)=>store.put(g,[meta.id,i]));});
  run=meta;games=list;$('history').prepend(new Option(run.title,run.id));$('history').value=run.id;display();
}
$('copy').onclick=()=>task(async()=>{
  if(!run||!legacy())return;
  const list=games.map(({sides,skip,batch,...g})=>g);
  const saved=list.reduce((n,g)=>n+plan(g).indices.filter(i=>g.roots[i]).length,0);
  const meta={...run,id:crypto.randomUUID(),created:Date.now(),title:'V5 · '+run.title,
    saved,mode:saved?'off':'smart',detector,done:0,started:false};
  await register(meta,list);
});
$('pause').onclick=()=>{active=false;stopEngine();status('Сохраняю…');};
async function execute(){
  const current=await request(db.transaction('runs').objectStore('runs').get(run.id));
  if(current.done!==run.done||current.started!==run.started)await load(run.id);
  if(run.done===games.length)return;
  if(!run.started)run.mode=$('mode').value;
  const offline=run.mode==='off';
  if(offline&&!run.saved)throw Error('Для этой выборки нет готовых оценок. Выбери умную глубину.');
  active=true;lock(true);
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
    active=false;stopEngine();
    if(i<games.length)await save(i);
    display();
  }
}
$('go').onclick=()=>task(async()=>{
  if(navigator.locks)await navigator.locks.request('lp-style-'+run.id,{ifAvailable:true},async l=>{
    if(!l)throw Error('Выборка уже открыта в другой вкладке.');
    await execute();
  });
  else await execute();
});
function download(full){
  const data={schema,detector:run.detector||'STYLE_V4',reference:legacy()?undefined:reference,engine:'Stockfish 19 lite',levels:legacy()?legacyLevels:levels,pov:'side-to-move',plyBase:0,
    run,summary:summarize(games.slice(0,run.done)),games:full?games:undefined};
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  link.download='last-plan-style-'+(full?'full':'summary')+'-'+Date.now()+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
$('summary').onclick=()=>download(false);$('full').onclick=()=>download(true);
task(async()=>{
  const r=indexedDB.open('last-plan-style',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('runs');r.result.createObjectStore('games');};
  db=await request(r);
  const runs=await request(db.transaction('runs').objectStore('runs').getAll());
  for(const x of runs.sort((a,b)=>(b.created||0)-(a.created||0)))$('history').add(new Option(x.title,x.id));
  if(runs.length)await load(runs[0].id);
  else status('Выбери файл и подготовь выборку.');
});
