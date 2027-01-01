import {retryTime} from './research-recovery.js?v=1';
export function chessRequests(current,check,status){
let last=0,budget=100;
const controllers=new Set(),archives=new Map();
function abortRequests(){for(const c of controllers)c.abort();}
async function request(path,label){
  const run=current();
  check();
  const cacheable=/^player\/[^/]+\/games\/(?:archives|\d{4}\/\d{2})$/.test(path);
  const cached=archives.get(path);
  if(cached&&Date.now()-cached.at<600000)return cached.data;
  if(run.options.cohort&&run.series?.length>run.lastSeries){budget=100;run.lastSeries=run.series.length;}
  if(run.options.perBand&&budget<=0&&run.collection.length>run.lastYield){
    run.lastYield=run.collection.length;budget=100;
  }
  if(budget--<=0)throw Object.assign(Error('Пауза после серии запросов'),{retryAt:Date.now()+60000});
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
    if(r.status===429)run.retry=retryTime(r.headers.get('Retry-After'));
    if(!r.ok)throw Error('Chess.com · HTTP '+r.status);
    const data=await r.json();
    if(cacheable){
      archives.delete(path);
      while(archives.size>=12)archives.delete(archives.keys().next().value);
      archives.set(path,{at:Date.now(),data});
    }
    return data;
  }catch(e){
    if(e.name==='AbortError'||e instanceof TypeError||e instanceof SyntaxError)throw Error('Нет ответа от Chess.com');
    throw e;
  }finally{clearTimeout(timer);controllers.delete(controller);}
}
return {request,abortRequests,reset(){budget=100;}};
}
