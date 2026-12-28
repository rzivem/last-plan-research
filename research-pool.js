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
  const slots=Array.from({length:width},(_,id)=>({id,busy:0,start:null,rest:0}));
  const running=new Map(),refs=new Map();
  let first=null,calibration=null,reading,clock=0,stamp=null,n=0,warm=false;
  function usage(s){
    const t=now();
    return first===null?0:Math.min(1,(s.busy+(s.start===null?0:t-s.start))/Math.max(1,t-first));
  }
  function canStart(s){
    return !s.id||(!calibration&&now()>=Math.max(s.rest,coolUntil));
  }
  async function compute(s,fen,limits){
    const config=limits.d+' '+limits.t,key=config+' '+fen;
    const cached=cache.get(key);
    if(cached){stats.hits++;return {...cached,ms:0};}
    if(running.has(key)){
      stats.hits++;const r=await running.get(key);return r&&{...r,ms:0};
    }
    const task=async()=>{
      const start=now();first??=start;
      let ref=refs.get(config);
      // A single short calibration per limit pair, only when the primary
      // actually reaches that stage. Never block for a secondary worker.
      if(!ref){
        ref={count:0,sum:0,completed:0,elapsed:0,target:limits.t>=500?2:4};
        refs.set(config,ref);
      }
      const calibrate=width>1&&!s.id&&ref.count<ref.target;
      if(!s.id)calibration=calibrate?config:null;
      const solo=calibrate&&slots.every(o=>o.start===null);
      if(stamp===null)stamp=start;
      s.start=start;
      let r;
      try{r=await search(fen,limits,s.id);}
      catch(e){
        if(!s.id||!active())throw e;
        retireSlot(s.id);s.disabled=true;return null;
      }finally{
        const t=now();
        s.busy+=t-start;s.start=null;
        if(slots.every(o=>o.start===null)){clock+=t-stamp;stamp=null;}
      }
      if(!active())return null;
      if(!r)throw Error('Неполная оценка Stockfish');
      const elapsed=now()-start;
      if(!r.terminal){
        if(s.id===1&&stats.speed===1.5)s.rest=now()+Math.min(elapsed,limits.t);
        if(!s.id)monitor(r,limits);
        if(solo&&warm&&elapsed>0){
          ref.sum+=elapsed;ref.count++;
          if(ref.count===ref.target&&calibration===config)calibration=null;
        }
        warm=true;
        const total=clock+(stamp===null?0:now()-stamp);
        n++;ref.completed++;ref.elapsed+=elapsed;
        let work=0;
        for(const m of refs.values())work+=m.count?m.completed*m.sum/m.count:m.elapsed;
        reading={rate:total>0?n*1000/total:null,calibrating:!!calibration,
          factor:width===1?1:calibration||total<=0?null:work/total};
      }
      if(cache.size>=4096)cache.delete(cache.keys().next().value);
      cache.set(key,r);return r;
    };
    const pending=task();running.set(key,pending);
    try{return await pending;}finally{running.delete(key);}
  }
  return {pass,stats,slots,compute,usage,canStart,restMs:s=>Math.max(0,s.rest-now()),get rate(){return reading??meter.reading;},get cooling(){return now()<coolUntil;}};
}
