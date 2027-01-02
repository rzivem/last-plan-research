import {importCollection,fromCollection} from './research-sample.js?v=15';
import {readContinuations} from './core/read-continuations.js';

export async function readFiles(files,progress=()=>{}){
  const sources=[];
  for(const file of files){
    progress(file.name,sources.length+1,files.length);
    try{
      if(file.size>100*1024*1024)throw Error('Файл больше 100 МБ.');
      const source=importCollection(JSON.parse(await file.text()));
      source.fileName=file.name;
      sources.push(source);
    }catch(error){throw Error(file.name+' — '+error.message);}
  }
  return link(sources);
}
function link(rows){
  if(rows.length>1){
    const batch=rows.map(r=>({id:r.id,name:r.fileName,count:r.options.count}));
    for(const row of rows)row.batch=batch;
  }
  return rows;
}
export function batchRuns(sources,depth){
  return link(sources.map(source=>({...fromCollection(source,depth),fileName:source.fileName})));
}
export function nextIndex(batch,counts){
  return batch.findIndex((entry,i)=>counts[i]!==entry.count);
}

import {documents} from './research-zip.js';
export {reportsZip} from './research-zip.js';

export async function savedRuns(files,progress=()=>{}){
  const runs=[],budget={count:0,bytes:0};
  for(const file of files){
    let label=file.name;
    try{
      for await(const [name,text] of documents(file,budget)){
        label=name;progress(name,runs.length+1);
        await new Promise(resolve=>setTimeout(resolve,0));
        const data=JSON.parse(text.replace(/^\uFEFF/,''));
        if(!/^last-plan\.research\.v(?:[2-9]|1[01])$/.test(data?.schema))
          throw Error('Для пересчёта нужен отчёт исследования с оценками Stockfish. Для исходных партий выбери обычный анализ.');
        const src=importCollection(data),r=fromCollection(src,{smart:false});
        r.reuse=true;r.fileName=name;r.options.sourceSchema=data.schema;
        r.options.sourceDepth=data.parameters.sourceDepth??{limits:data.parameters.limits,deep:data.parameters.deep,smart:data.parameters.smart};
        for(const [i,g] of r.pending.entries()){
          const a=data.games[i].analysis,n=g.moves.length+1;
          if(!(a?.v>=3)||![a.whiteCp,a.best,a.mpv].every(l=>Array.isArray(l)&&l.length===n)||
             a.whiteCp.some(x=>!Number.isFinite(x)||Math.abs(x)>100000)||
             a.mpv.some((l,j)=>!Array.isArray(l)||l.length>5||l.some(x=>!Array.isArray(x)||typeof x[0]!=='string'||!Number.isFinite(x[1]))||
              (l.length?l[0][0]!==a.best[j]||l[0][1]!==a.whiteCp[j]*(j%2?-1:1):a.best[j]!=null))||
             (a.pv!=null&&(!Array.isArray(a.pv)||a.pv.length!==n||a.pv.some(l=>l!=null&&(!Array.isArray(l)||l.length>7||l.some(u=>typeof u!=='string'))))))
            throw Error('Неполные или некорректные оценки в партии '+(i+1)+'.');
          g.savedAnalysis=Object.fromEntries(['v','whiteCp','best','mpv','pv','depth','milliseconds','refined','workerLoad','mpvDepths','engineBest','audit']
            .filter(k=>a[k]!=null).map(k=>[k,a[k]]));
          const continuations=readContinuations(g,a);
          if(continuations!==null)g.savedAnalysis.continuations=continuations;
        }
        runs.push(r);
      }
    }catch(e){throw Error(label+' — '+e.message);}
  }
  if(!runs.length)throw Error('Выбери отчёт JSON или ZIP.');
  return link(runs);
}
