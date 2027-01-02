import {beginCollection,selectionAt,recordSelected,attachCollection,persistOptional} from './core/pass-records.js';
import {refineV8} from './research-audit.js?v=3';
import {emptyAnalysis,appendScore,replaceScore,replay,finishGame} from './research-core.js?v=15';
import {deepTargets,readyBook} from './research-engine.js?v=6';
import {openingCatalog} from './openings.js?v=3';

export function detector(active){
  let worker,abort,fallback=false;
  async function local({g,a}){
    const [catalog]=await Promise.all([openingCatalog(),readyBook()]);
    if(!catalog)throw Error('Не загрузился справочник дебютов.');
    return finishGame(g,a,replay(g),catalog,active);
  }
  function stop(){worker?.terminate();worker=null;abort?.();abort=null;}
  async function analyze(job){
    if(fallback)return local(job);
    try{
      worker??=new Worker('./research-detector-worker.js?v=3',{type:'module'});
      const result=await new Promise((ok,no)=>{
        abort=()=>no(Error('Пауза'));
        worker.onmessage=e=>ok(e.data);
        worker.onerror=worker.onmessageerror=()=>no(Error('Поток детектора недоступен'));
        worker.postMessage({g:job.g,a:job.a});
      });
      if(result.error)throw Object.assign(Error(result.error),{analysis:true});
      return result.game;
    }catch(e){
      if(!active()||e.analysis)throw e;
      fallback=true;stop();return local(job);
    }finally{abort=null;}
  }
  return {analyze,stop,get fallback(){return fallback;}};
}

// Only plain checkpoints live in IndexedDB. FENs, outstanding positions and
// the out-of-order buffer can be reconstructed from the committed prefix.
export async function processQueue({run,games,pool,active,fill,save,complete,analyze,progress=()=>{},cancel=()=>{}}){
  const jobs=run.jobs??=[];
  if(run.work){jobs.push(run.work);run.work=null;}
  const states=new Map(),slots=pool.slots,events=[],tasks=new Set();
  let detecting=null,fetching=false,sourceError,notify,dirty=0,saving=false,number=games.length;
  for(const w of jobs){w.number??=++number;number=Math.max(number,w.number);}
  const goal=()=>run.available??run.options.count;
  function launch(p,apply){
    const task=Promise.resolve(p).then(value=>()=>apply(value),e=>()=>{throw e;}).then(event=>{
      tasks.delete(task);events.push(event);notify?.();
    });
    tasks.add(task);
  }
  function stage(w){
    let st=states.get(w);
    if(!st){
      const fens=replay(w.g);
      if(!run.reuse&&!run.extrasDisabled)beginCollection(w,run.options.continuations);
      st={fens,issued:w.a.whiteCp.length,buffer:new Map(),retry:[]};
      states.set(w,st);
    }
    const a=w.a;
    if(!run.reuse&&a.whiteCp.length<st.fens.length)return st;
    if(!run.reuse&&run.options.smart){
      if(!w.targets){w.targets=deepTargets(w.g.moves,a,run.options.threshold);w.next=0;}
      if(!st.deep){st.deep=true;st.issued=w.next;}
      if(w.next<w.targets.length)return st;
    }
    st.done=true;return st;
  }
  function available(w){
    const s=stage(w);
    return !s.done&&(s.retry.length||s.issued<(s.deep?w.targets.length:s.fens.length));
  }
  function dispatch(slot,w){
    const s=stage(w),j=s.retry.shift()??s.issued++,i=s.deep?w.targets[j]:j;
    const limits=w.probe?{d:w.probe.depth,t:w.probe.depth===16?4500:8000,audit:true}:s.deep?run.options.deep:run.options.limits;
    w.a.workerLoad=pool.stats.speed;
    slot.job=w;slot.running=true;
    const selection=selectionAt(w,i);
    let lines;
    const capture=selection&&!w.probe&&(s.deep||selection.random||selection.thematic);
    const request=capture?{...limits,onLines:value=>{lines=value}}:limits;
    launch(pool.compute(slot,s.fens[i],request),r=>{
      slot.running=false;
      if(!r){s.retry.push(j);return;}
      s.buffer.set(j,{r,lines});
      let k=s.deep?w.next:w.a.whiteCp.length;
      while(s.buffer.has(k)){
        const {r:result,lines:pv}=s.buffer.get(k);s.buffer.delete(k);
        const index=s.deep?w.targets[k]:k;
        if(!w.probe&&w.collection05)recordSelected(w,s.fens[index],index,result,limits,!!s.deep,pv);
        if(w.probe){
          const index=w.targets[k],pos=w.probe.positions.find(x=>x.i===index);
          pos.passes.push({...result,target:w.probe.depth});
          if(!result.terminal&&result.depth>=w.a.depth[index]){
            replaceScore(w.a,result,index);pos.usedDepth=result.depth;
          }
          w.next++;
        }else if(s.deep){replaceScore(w.a,result,w.targets[k]);w.next++;}
        else appendScore(w.a,result,k);
        dirty+=s.deep?5:1;k++;
      }
    });
  }
  function snapshot(){
    const availableJobs=jobs.filter(w=>!stage(w).done);
    progress({slots,detecting,availableJobs,fetching,number,waiting:jobs.length-availableJobs.length});
  }
  try{
    while(active()){
      while(events.length)events.shift()();
      if(!active())break;
      if(games.length>=goal()&&!jobs.length)break;
      const width=slots.filter(s=>!s.disabled).length;
      const ready=jobs.filter(w=>stage(w).done);
      if(!detecting&&ready.length){
        const w=detecting=ready[0];
        launch(analyze(w),game=>{
          if(!game)throw Error('Разбор не завершён.');
          if(!run.reuse&&run.options.smart&&run.options.v8&&refineV8(w,game)){
            states.delete(w);detecting=null;dirty+=5;return;
          }
          attachCollection(w,game);
          launch(w.collection05?persistOptional(run,game,()=>complete(w,game)):complete(w,game),()=>{states.delete(w);detecting=null;});
        });
      }
      // Prepare one extra game, with bounded detector backlog.
      if(!fetching&&!run.pending.length&&!run.frozen&&!sourceError&&
         games.length+jobs.length<goal()&&jobs.length<width+3){
        fetching=true;
        launch(fill([...games,...jobs.map(w=>w.g)]).catch(e=>{sourceError=e;}),()=>{fetching=false;});
      }
      let count=jobs.length-ready.length;
      while(!fetching&&run.pending.length&&jobs.length<width+3&&
            (run.reuse?jobs.length<2:count<width+1)){
        const g=run.pending.shift(),a=run.reuse?g.savedAnalysis:emptyAnalysis();
        delete g.savedAnalysis;
        const w={g,a,number:++number};
        jobs.push(w);stage(w);count++;dirty+=5;
      }
      for(const slot of slots)if(!slot.running&&(slot.disabled||!jobs.includes(slot.job)||stage(slot.job).done))slot.job=null;
      if(!run.reuse){
        for(const slot of slots){
          if(slot.running||slot.disabled||!pool.canStart(slot))continue;
          const free=jobs.find(w=>available(w)&&!slots.some(o=>o.job===w));
          // Retain affinity unless a helper can take a newly prepared game.
          const own=slot.job&&available(slot.job)&&!slots.some(o=>o.id<slot.id&&o.job===slot.job);
          const w=own?slot.job:free||jobs.find(available);
          if(!w)continue;
          dispatch(slot,w);
        }
      }
      if(dirty>=5&&!saving){
        dirty=0;saving=true;launch(persistOptional(run,null,save),()=>{saving=false;});
      }
      snapshot();
      if(!tasks.size&&!events.length){
        if(jobs.some(w=>stage(w).done)||run.pending.length)continue;
        if(!run.frozen&&!sourceError&&!jobs.length)continue;
        throw sourceError||Error('Неполная сохранённая выборка.');
      }
      let timer;
      if(!events.length)await new Promise(resolve=>{
        notify=resolve;
        const helper=slots[1];
        if(pool.stats.speed===1.5&&!helper.running&&!helper.disabled&&jobs.some(available)){
          const delay=pool.restMs(helper);
          if(delay>0)timer=setTimeout(resolve,Math.ceil(delay));
        }
      });
      clearTimeout(timer);notify=null;
    }
  }catch(e){cancel();throw e;}finally{
    await Promise.allSettled([...tasks]);
    for(const slot of slots){slot.job=null;slot.running=false;}
  }
}
