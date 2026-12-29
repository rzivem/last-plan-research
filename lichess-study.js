import {evaluate,releaseEngine} from './research-engine.js?v=6';
const $=id=>document.getElementById(id);
let db,run,worker,busy=false,selecting=false,stop=false,abort,dirty=[],wake;
const budgets={10:650,12:1400,14:3000,16:6000};
const reverse=()=>run?.options.mode==='reverse';
const done=()=>run&&run.results.length===run.tasks.length;
function describe(){
  const rev=$('mode').value==='reverse',sample=$('source').value==='sample';
  $('engine').hidden=!rev;$('upload').hidden=sample;$('about').hidden=!sample;
  $('explain').textContent=rev?'Ход до ошибки. Stockfish сравнит до пяти вариантов и проверит позицию после ошибки. Детектор разберёт ошибку, наказание и возможные защиты.':'Ход после ошибки. Нейтральный детектор проверит каждый ход готового решения и ответы соперника без Stockfish.';
}
$('source').onchange=describe;
$('mode').onchange=()=>{$('count').value=$('mode').value==='reverse'?100:1000;describe();};
describe();

function draw(message){
  $('panel').hidden=!run&&!busy;
  for(const el of $('settings').elements)el.disabled=busy||!db;
  $('download').disabled=selecting||!run?.results.length;
  $('pause').disabled=busy?stop:!run||done();
  $('pause').textContent=busy?(selecting?'Отменить отбор':'Пауза'):done()?'Готово':'Продолжить';
  $('title').textContent=selecting?'Отбор позиций':reverse()?'Обратные задачи':'Обычные задачи';
  $('status').textContent=message;
  $('bar').max=run?.tasks.length||1;
  $('bar').value=run?.results.length||0;
  $('stats').textContent=run&&!selecting?run.results.length+' / '+run.tasks.length+' · '+run.options.min+'–'+run.options.max:'';
  $('counts').textContent='';
  if(run&&!selecting){
    const c=run.counts;
    $('counts').textContent=(reverse()?'Кандидаты '+c.candidate+' · спорные '+c.review+' · недостаточно глубины или расходится лучший ход '+c.inconclusive+' · отклонены '+c.rejected:'Ходов решения и ответов '+c.plies+' · с ситуациями '+c.detected)+' · ошибок обработки '+c.invalid;
  }
}
function request(payload){
  return new Promise((ok,no)=>{
    worker??=new Worker('./lichess-worker.js?v=1',{type:'module'});
    abort=()=>no(Error('Остановлено'));
    worker.onmessage=({data})=>{
      if(data.progress){
        const {file,total,part,read}=data.progress;
        $('bar').max=total;$('bar').value=file-1+part;
        $('status').textContent='Файл '+file+' / '+total+' · строк '+read;
      }else if(data.error)no(Error(data.error));else ok(data.result);
    };
    worker.onerror=worker.onmessageerror=()=>no(Error('Поток детектора недоступен. Обнови страницу.'));
    worker.postMessage(payload);
  }).finally(()=>{abort=null;});
}
function transaction(data,reset=false){
  return new Promise((ok,no)=>{
    const tx=db.transaction(['plan','results'],'readwrite');
    tx.oncomplete=ok;tx.onabort=()=>no(tx.error||Error('Не удалось сохранить очередь.'));
    const store=tx.objectStore('results');
    if(reset){store.clear();tx.objectStore('plan').put(data,'current');}
    else for(const [i,row] of data)store.put(row,i);
  });
}
async function flush(){
  if(!dirty.length)return;
  const n=dirty.length;
  await transaction(dirty.slice());dirty.splice(0,n);
}
function append(row,persist=true){
  if(persist)dirty.push([run.results.length,row]);
  run.results.push(row);
  const c=run.counts;
  if(row.error){c.invalid++;return;}
  if(row.reverse)c[row.reverse.status]++;
  for(const m of row.line.slice(1)){
    c.plies++;if(m.events.length)c.detected++;
    for(const id of m.events)c.events[id]=(c.events[id]||0)+1;
  }
}
function init(plan){
  run={...plan,results:[],counts:{candidate:0,review:0,rejected:0,inconclusive:0,invalid:0,plies:0,detected:0,events:{}}};
  dirty=[];
}
async function defend(p){
  const [fen]=await request({puzzles:[p],setup:true});
  if(fen.error)return [fen];
  const d=run.options.depth,l={d,t:budgets[d],audit:true};
  const pair=run.options.speed===2?await Promise.all([evaluate(p.fen,l,0),evaluate(fen,l,1)]):
    [await evaluate(p.fen,l,0),stop?null:await evaluate(fen,l,0)];
  if(stop)return [];
  const [root,reply]=pair;
  if(!root||!reply)throw Error('Stockfish прерван');
  if(root.terminal||reply.terminal)return [{id:p.id,error:'Терминальная позиция'}];
  return request({puzzles:[p],engine:{root,reply,target:d}});
}
async function start(files,options){
  if(busy)return;
  stop=false;busy=true;selecting=!!files;
  $('notice').textContent='';draw(selecting?'Читаю базу…':'Возобновляю…');
  window.scrollTo(0,0);
  try{
    try{wake=await navigator.wakeLock?.request('screen');}catch{}
    if(stop)return;
    if(files){
      const {tasks,stats}=await request({files,options});
      if(!tasks.length)throw Error('Нет подходящих задач. Проверь фильтры и формат CSV.');
      if(stop)return;
      const plan={options,stats,tasks,createdAt:Date.now()};
      await transaction(plan,true);init(plan);selecting=false;
    }
    let last=Date.now();
    while(!stop&&!done()){
      const i=run.results.length;
      draw(reverse()?'Проверяю защиту · '+run.tasks[i].id:'Разбираю варианты…');
      const list=reverse()?await defend(run.tasks[i]):await request({puzzles:run.tasks.slice(i,i+10)});
      if(stop)break;
      for(const row of list)append(row);
      if(dirty.length>=50||Date.now()-last>6000){await flush();last=Date.now();}
    }
  }catch(e){if(!stop)$('notice').textContent=e.message;}
  finally{
    worker?.terminate();worker=null;releaseEngine();wake?.release().catch(()=>{});wake=null;
    try{await flush();}catch{$('notice').textContent='Недостаточно места для сохранения. Скачай текущий JSON.';}
    busy=selecting=false;draw(done()?'Готово. Скачай отчёт.':run?'Пауза. Можно продолжить.':'');
  }
}
$('settings').onsubmit=e=>{
  e.preventDefault();
  const options={mode:$('mode').value,source:$('source').value,theme:$('theme').value.trim(),seed:crypto.getRandomValues(new Uint32Array(1))[0]};
  for(const key of ['min','max','count','length','pop','plays','depth','speed'])options[key]=+$(key).value;
  if(options.min>options.max){$('notice').textContent='Проверь диапазон рейтинга.';return;}
  const files=options.source==='files'?[...$('files').files]:Array.from({length:10},(_,i)=>'./lichess/'+i+'.csv.zst');
  if(!files.length){$('notice').textContent='Выбери файл базы Lichess.';return;}
  if(run&&!done()&&!confirm('Заменить незавершённое исследование?'))return;
  options.files=files.map(f=>f.name||f);
  start(files,options);
};
function pause(){
  stop=true;abort?.();worker?.terminate();releaseEngine();draw('Останавливаю…');
}
$('pause').onclick=()=>busy?pause():start();
window.addEventListener('pagehide',()=>{if(busy)pause();});
$('download').onclick=()=>{
  const {tasks,...report}=run;
  const data={schema:'last-plan.lichess.v1',source:'https://database.lichess.org/#puzzles',license:'CC0',
    notes:'line[0] is the original move, odd indexes are solver moves. Reverse ratings belong to the original puzzle. Defenses are limited MultiPV candidates, not an exhaustive set. Scores from side to move. Event counts exclude setup and defenses.',
    exportedAt:Date.now(),selected:tasks.length,completed:run.results.length,complete:done(),...report};
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  a.download='last-plan-lichess-'+run.options.mode+'-'+run.createdAt+'-'+run.results.length+'.json';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
};
draw('');
try{
  const open=indexedDB.open('last-plan-lichess',1);
  open.onupgradeneeded=()=>{open.result.createObjectStore('plan');open.result.createObjectStore('results');};
  const get=req=>new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
  db=await get(open);
  const tx=db.transaction(['plan','results']);
  const [plan,results]=await Promise.all([get(tx.objectStore('plan').get('current')),get(tx.objectStore('results').getAll())]);
  if(plan){init(plan);for(const row of results)append(row,false);}
  draw(done()?'Готово. Скачай отчёт.':run?'Восстановлено из памяти устройства.':'');
}catch(e){$('notice').textContent='Не удалось открыть хранилище устройства. '+e.message;}
