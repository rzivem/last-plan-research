import {newStudy,collect,splitBands,exportCollection} from './research-sample.js?v=15';
import {validateWindow,splitSeries} from './research-series.js?v=1';
import {gameHistory,upgradeHistory} from './research-history.js?v=2';
import {reportsZip} from './research-zip.js';
import {chessRequests} from './chesscom-requests.js?v=1';
import {recover} from './research-recovery.js?v=1';
const $=id=>document.getElementById('cc-'+id);
const status=s=>$('status').textContent=s;
let db,history,run,controller,loading=false;
const result=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
});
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
  if(cohort)$('plan').textContent=n+' групп · '+n*Number($('people').value)+' игроков · '+total*Number($('people').value)+' партий · ZIP по игрокам';
  $('cap').disabled=single;$('capLabel').hidden=single;$('interval').hidden=!single;
  $('ratingLabel').textContent=multi?'Первая сотня':single?'Рейтинг игрока':'Рейтинг обоих';
  $('hint').textContent=single?'Для проверки персональных ориентиров. Все партии игрока должны попасть в выбранный период и его рейтинговую группу. Неполные серии пропускаются.':multi?'Оба игрока входят в одну сотню. Лимит партий на игрока общий для всех групп.':'Рейтинг обоих проверяется на момент игры.';
}
for(const id of ['kind','band','lastBand','count','cap','people'])$(id).oninput=$(id).onchange=settings;
$('kind').onchange=()=>{
  if(['cohort','single'].includes($('kind').value)&&$('count').value==='25')$('count').value='20';
  settings();
};
settings();
function create(){
  const [lo,hi]=$('band').value.split('–').map(Number),[mode,clock='']=$('clock').value.split(':');
  const cohort=$('kind').value==='cohort',single=cohort||$('kind').value==='single',hours=single?Number($('hours').value):0;
  const names=[...new Set($('names').value.toLowerCase().split(/[\s,;]+/).filter(Boolean))];
  if(names.some(n=>!(/^[a-z0-9_-]{2,50}$/.test(n))))throw Error('Проверь ники Chess.com.');
  const fresh=newStudy({lo,hi,mode,clock,names,single,hours,count:+$('count').value,cap:single?null:+$('cap').value,label:(single?'Один · '+hours+' ч · ':'')+$('band').value+' · '+$('clock').selectedOptions[0].text});
  if(single){
    const o=fresh.options;
    Object.assign(o,{days:+$('days').value,maxHours:+$('maxHours').value,anchor:fresh.started,each:o.count,cohort});
    validateWindow(o);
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

  }
  fresh.collection=[];fresh.styleDownload=true;return fresh;
}
const check=()=>controller.signal.throwIfAborted();
const client=chessRequests(()=>run,check,status);
const title=r=>new Date(r.started).toLocaleString('ru')+' · '+r.options.label+' · '+r.collection.length+'/'+r.options.count;
function render(){
  const busy=!!controller,n=run?.collection.length||0;
  $('start').disabled=busy||loading||!db;
  $('history').disabled=busy||loading;
  $('saved').hidden=!$('history').options.length;
  $('bar').hidden=!run;
  $('toggle').hidden=!run||(!busy&&n>=run.options.count);
  $('toggle').disabled=loading||!!controller?.signal.aborted;
  $('toggle').textContent=busy?'Пауза':'Продолжить';
  $('save').hidden=!n;
  $('save').disabled=busy||loading;
  if(!run)return;
  $('bar').max=run.options.count;$('bar').value=n;
  $('save').textContent=run.options.cohort||run.options.perBand?'Скачать ZIP':'Скачать JSON';
  if($('history').value===run.id)$('history').selectedOptions[0].text=title(run);
}
function save(){
  return new Promise((ok,no)=>{
    const tx=db.transaction('runs','readwrite');
    tx.oncomplete=ok;tx.onabort=()=>no(tx.error||Error('Не удалось сохранить выборку.'));
    tx.objectStore('runs').put(run);
  });
}
async function download(){
  const groups=run.options.cohort?splitSeries(run):run.options.perBand?splitBands(run):null;
  const blob=groups?await reportsZip(groups.map(r=>({name:r.fileName,count:r.collection.length})),(_,i)=>exportCollection(groups[i]),'games'):
    new Blob([JSON.stringify(exportCollection(run))],{type:'application/json'});
  const a=document.createElement('a'),url=URL.createObjectURL(blob);
  a.href=url;a.download='last-plan-chesscom-'+run.started+(groups?'.zip':'.json');
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
const read=id=>result(db.transaction('runs').objectStore('runs').get(id));
async function start(fresh){
  if(controller||loading)return;
  controller=new AbortController();
  const {signal}=controller;
  render();
  async function work(){
    if(fresh){
      run=fresh;
      $('history').prepend(new Option(title(run),run.id));$('history').value=run.id;
    }else run=await read(run.id);
    render();
    await save();
    const update=async()=>{await save();render();};
    try{
      await recover(async()=>{
        client.reset();
        run.lastSeries=run.series?.length||0;run.lastYield=run.collection.length;
        await collect(run,client.request,update,check,history);
      },{signal,show:status,progress:()=>run.collection.length,until:()=>run.retry||0});
    }finally{await update();}
    if(signal.aborted){status('Пауза · собрано '+run.collection.length);return;}
    status('Готово · '+run.collection.length+' партий. Файл можно скачать повторно.');
    await download();
  }
  try{
    if(navigator.locks)await navigator.locks.request('lp-cc-download-'+(fresh||run).id,{ifAvailable:true},l=>{
      if(!l)throw Error('Сбор уже идёт в другой вкладке.');
      return work();
    });
    else await work();
  }catch(e){status(signal.aborted?'Сбор приостановлен.':e.message);}
  finally{controller=null;render();}
}
$('form').onsubmit=e=>{e.preventDefault();try{start(create());}catch(err){status(err.message);}};
$('toggle').onclick=()=>{
  if(!controller)return start();
  controller.abort();client.abortRequests();render();status('Сохраняю…');
};
$('save').onclick=()=>download().catch(e=>status(e.message));
async function select(){
  loading=true;render();
  try{
    run=await read($('history').value);
    status('Собрано '+run.collection.length+' из '+run.options.count);
  }catch(e){run=null;status(e.message);}
  finally{loading=false;render();}
}
$('history').onchange=select;
try{
  const open=indexedDB.open('last-plan-research',2);
  open.onupgradeneeded=()=>{
    if(!open.result.objectStoreNames.contains('runs')){
      open.result.createObjectStore('runs',{keyPath:'id'});
      open.result.createObjectStore('games',{keyPath:['study','id']}).createIndex('study','study');
    }
    upgradeHistory(open.result,open.transaction);
  };
  db=await result(open);history=gameHistory(db);
  db.onversionchange=()=>db.close();
  const rows=await new Promise((resolve,reject)=>{
    const list=[],req=db.transaction('runs').objectStore('runs').openCursor();
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const c=req.result;
      if(!c)return resolve(list);
      const r=c.value;
      if(r.styleDownload)list.push({id:r.id,started:r.started,title:title(r)});
      c.continue();
    };
  });
  for(const r of rows.sort((a,b)=>b.started-a.started))$('history').add(new Option(r.title,r.id));
  if(rows.length)await select();else render();
}catch(e){status('Хранилище Chess.com · '+e.message);}
