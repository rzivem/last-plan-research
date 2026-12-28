import {evaluate,retire} from './research-engine.js?v=5';
import {speedMeter} from './research-speed.js?v=1';

export const speeds=[1,1.5,2,3,4,5];
export function createPool(speed,active,search=evaluate,close=retire,now=()=>performance.now()){
  const cache=new Map(),disabled=new Set(),pace=[];
  const stats={speed:speeds.includes(speed)?speed:1,hits:0,limited:false};
  const width=Math.ceil(stats.speed),meter=speedMeter(stats.speed,now);
  function retireSlot(slot){
    disabled.add(slot);close(slot);stats.limited=true;
  }
  // One helper at half duty. Back off if the primary starts completing
  // substantially shallower searches at the same time limit.
  let baseline=0,coolUntil=0;
  function monitor(r,limits){
    if(stats.speed!==1.5||limits.t<100||!r.depth||r.ms<limits.t*.8)return;
    pace.push(r.depth/limits.d);
    if(pace.length<24)return;
    const avg=pace.reduce((a,b)=>a+b)/pace.length;pace.length=0;
    if(baseline&&avg<baseline*.8)coolUntil=now()+60000;
    baseline=baseline?baseline*.8+avg*.2:avg;
  }
  async function runPass(fens,indices,limits,commit,nworkers,reference){
    if(!indices.length)return;
    meter.begin(limits,reference);
    const ready=new Map();
    let next=0,written=0,failed=null,flush=Promise.resolve(),wake;
    const done=new Promise(resolve=>wake=resolve);
    async function worker(slot){
      while(!failed&&active()&&next<indices.length&&!disabled.has(slot)){
        if(slot&&now()<coolUntil)break;
        const j=next++,i=indices[j],fen=fens[i],key=limits.d+' '+limits.t+' '+fen;
        let r=cache.get(key),delay=0;
        if(r){
          stats.hits++;r={...r,ms:0};
        }else{
          const start=now();
          try{r=await search(fen,limits,slot);}
          catch(e){
            if(!slot||!active())throw e;
            retireSlot(slot);
            r=await search(fen,limits,0);
          }
          if(!active()||failed)return;
          if(!r)throw Error('Неполная оценка Stockfish');
          if(!r.terminal)meter.fresh();
          if(slot===1&&stats.speed===1.5)delay=Math.min(limits.t,now()-start);
          if(!slot)monitor(r,limits);
          if(cache.size>=4096)cache.delete(cache.keys().next().value);
          cache.set(key,r);
        }
        ready.set(j,r);
        if(ready.has(written)){
          flush=flush.then(async()=>{
            while(active()&&!failed&&ready.has(written)){
              const result=ready.get(written);
              ready.delete(written);
              await commit(indices[written++],result);
            }
          });
          await flush;
        }
        if(delay&&next<indices.length&&!failed&&active()){
          let timer;
          await Promise.race([done,new Promise(resolve=>timer=setTimeout(resolve,delay))]);
          clearTimeout(timer);
        }
      }
    }
    try{
      await Promise.all(Array.from({length:Math.min(nworkers,indices.length)},(_,slot)=>
        worker(slot).catch(e=>{failed??=e;}).finally(()=>{if(!slot)wake();})));
      if(failed)throw failed;
      if(active()&&written!==indices.length)throw Error('Не все позиции рассчитаны.');
    }finally{meter.end();}
  }
  async function pass(fens,indices,limits,commit){
    let done=0;
    while(active()&&done<indices.length){
      const calibrate=meter.calibrationSize(limits);
      const n=Math.min(indices.length-done,calibrate||meter.untilCalibration(limits));
      await runPass(fens,indices.slice(done,done+n),limits,commit,calibrate?1:width,!!calibrate);
      done+=n;
    }
  }
  return {pass,stats,get rate(){return meter.reading;},get cooling(){return now()<coolUntil;}};
}
