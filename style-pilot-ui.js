import {pilotId,readPilot,pilotPlan,executePilot,exportPilot,progress6} from './style-pilot.js?v=1';
import {documents} from './research-zip.js';
import {createPool} from './research-pool.js?v=5';
import {stopEngine} from './research-engine.js?v=6';

const read=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
});
export function installPilot($,task,current){
  let db,job,busy=true,active=false,running=false,token=null;
  const status=s=>$('pilotStatus').textContent=s;
  const menu=$('pilotHistory');
  function lock(flag){
    busy=flag;
    for(const id of ['pilotFiles','pilotPlan','pilotSpeed'])$(id).disabled=flag||!db;
    menu.disabled=flag||!db||!menu.options.length;
    $('pilotExport').disabled=flag||!job;
    const finished=job&&job.tasks.every(t=>t.result&&!t.result.pending);
    $('pilotStart').disabled=flag||!job||finished;
    $('pilotStart').textContent=finished?'Расчёт завершён':job?.tasks.some(t=>t.result)?'Продолжить №6':'Запустить №6';
    $('pilotPause').hidden=!active;
  }
  function display(){
    if(!job)return;
    const t=progress6(job);
    $('pilotBar').max=t.total;$('pilotBar').value=t.done;
    $('pilotStats').textContent=job.players+' игроков · '+job.count+' партий · повторов '+job.duplicates+
      ' · случайных '+t.random+' · тематических '+t.targeted+' (риск '+t.risk+', материал '+t.material+', размен '+t.exchange+')';
    $('pilotProgress').textContent=t.done+' / '+t.total+' · с близкой альтернативой '+t.choice+' · глубина ниже 12 у '+t.low;
  }
  function write(store,key,value){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(store,'readwrite');
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Не удалось сохранить №6.'));
      tx.objectStore(store).put(value,key);
    });
  }
  async function restore(id){
    const tx=db.transaction(['plans','results']);
    const [plan,results]=await Promise.all([read(tx.objectStore('plans').get(id)),
      read(tx.objectStore('results').getAll(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER])))]);
    if(!plan)throw Error('План №6 не найден.');
    for(const {i,result} of results)plan.tasks[i].result=result;
    job=plan;menu.value=id;display();
    status(progress6(job).done===job.tasks.length?'Готово. Скачай JSON №6.':results.length?'Сохранено. Можно продолжить.':'План готов. Проверь число игроков и позиций.');
  }
  async function init(){
    try{
      const r=indexedDB.open('last-plan-style-sample6',1);
      r.onupgradeneeded=()=>{r.result.createObjectStore('plans');r.result.createObjectStore('results');};
      db=await read(r);
      const ids=await read(db.transaction('plans').objectStore('plans').getAllKeys());
      for(const id of ids.reverse())menu.add(new Option(id.split('/')[0],id));
      if(ids.length)await restore(ids.at(0));
    }catch(e){status('Хранилище №6 · '+e.message);}
  }
  async function wake(){
    if(!running||!active||document.hidden||token&&!token.released)return;
    try{
      const t=await navigator.wakeLock?.request('screen');
      if(!running||!active||document.hidden)await t?.release();
      else token=t;
    }catch{}
  }
  document.addEventListener('visibilitychange',wake);
  function safely(fn){
    return task(async()=>{
      try{await fn();}catch(e){status('Ошибка №6 · '+e.message);}
      finally{
        if(running)stopEngine();
        active=false;running=false;token?.release().catch(()=>{});token=null;
      }
    });
  }
  menu.onchange=()=>safely(()=>restore(menu.value));
  $('pilotPause').onclick=()=>{
    active=false;if(running)stopEngine();status('Остановка…');lock(busy);
  };
  $('pilotPlan').onclick=()=>safely(async()=>{
    const files=[...$('pilotFiles').files],sources=[],names=[],budget={count:0,bytes:0};
    let imported=null;
    active=true;lock(true);status('Читаю исходные партии…');
    for(const file of files)for await(const [name,text] of documents(file,budget)){
      if(!active)return status('Подготовка остановлена.');
      const data=JSON.parse(text.replace(/^\uFEFF/,''));
      if(data.schema===pilotId){
        if(imported||sources.length)throw Error('Открой один план №6 отдельно от партий.');
        imported=data;names.push(name);continue;
      }
      if(imported)throw Error('Открой план №6 отдельно от партий.');
      if(data.schema!=='last-plan.style.v1')throw Error('Нужен полный JSON с ходами · '+name);
      names.push(name);sources.push(data.games);
    }
    if(!files.length){
      const selected=current();
      if(!selected.games.length)throw Error('Выбери полные JSON или открой выборку.');
      sources.push(selected.games);names.push(selected.title);
    }
    const plan=imported?await readPilot(imported,(n,total)=>status('Проверяю план · '+n+' / '+total),()=>active):
      await pilotPlan(sources,(n,total)=>status('Отбор без движка · '+n+' / '+total+' игроков'),()=>active);
    if(!plan)return status('Подготовка остановлена. Прежний план сохранён.');
    const title=new Date().toISOString().slice(0,19).replace('T',' ')+' UTC · '+plan.players+' игроков';
    const id=title+'/'+crypto.randomUUID();
    const next={...plan,id,sources:names};
    await write('plans',id,next);
    menu.add(new Option(title,id),0);menu.value=id;job=next;display();
    const left=plan.tasks.length-progress6(plan).done;
    if(!left)return status('Готово. Все позиции рассчитаны.');
    status('Готово к запуску · до '+Math.ceil(left*plan.limits.t/60000)+' мин при ×1 по лимитам первого прохода. Повторные проверки займут дополнительное время.');
  });
  async function run(){
    await restore(job.id);
    if(job.tasks.every(t=>t.result&&!t.result.pending))return;
    running=active=true;lock(true);await wake();
    const speed=+$('pilotSpeed').value,pool=createPool(speed,()=>active);
    const started=performance.now(),initial=progress6(job).done;
    status('Загрузка Stockfish…');
    const timer=setInterval(()=>{
      display();
      const p=progress6(job),retry=job.tasks.filter(t=>t.result?.pending).length,rate=(p.done-initial)*1000/(performance.now()-started);
      if(active)status('Stockfish · повторная проверка нужна для '+retry+' · '+rate.toFixed(2)+' поз./с'+(rate>0?' · осталось примерно '+Math.ceil((p.total-p.done)/rate/60)+' мин':'')+
        (pool.stats.limited?' · нагрузка снижена':'')+' · из кэша '+pool.stats.hits);
    },1000);
    try{
      await executePilot(job,pool,()=>active,(i,result)=>write('results',[job.id,i],{i,result}));
      status(active?'Готово. Скачай JSON №6.':'Пауза. Прогресс сохранён.');
    }finally{clearInterval(timer);display();}
  }
  $('pilotStart').onclick=()=>safely(async()=>{
    if(navigator.locks)await navigator.locks.request('lp-pilot-'+job.id,{ifAvailable:true},async l=>{
      if(!l)throw Error('Этот план уже запущен в другой вкладке.');
      await run();
    });
    else await run();
  });
  $('pilotExport').onclick=()=>{
    if(!job||busy)return;
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(exportPilot(job))],{type:'application/json'}));
    a.download='last-plan-sample6-'+progress6(job).done+'-'+Date.now()+'.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
  lock(true);
  return {lock,init};
}
