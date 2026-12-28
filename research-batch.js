import {importCollection,fromCollection} from './research-sample.js?v=15';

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

// ZIP32, UTF-8 filenames. Compress each report separately when supported.
const table=Uint32Array.from({length:256},(_,x)=>{
  for(let i=0;i<8;i++)x=x&1?0xedb88320^(x>>>1):x>>>1;
  return x;
});
function crc32(bytes){
  let x=0xffffffff;
  for(const b of bytes)x=table[(x^b)&255]^(x>>>8);
  return (x^0xffffffff)>>>0;
}
function header(...fields){
  const a=new Uint8Array(fields.reduce((n,f)=>n+(Array.isArray(f)?4:2),0));
  const view=new DataView(a.buffer);
  let i=0;
  for(const f of fields){
    if(Array.isArray(f)){view.setUint32(i,f[0],true);i+=4;}
    else{view.setUint16(i,f,true);i+=2;}
  }
  return a;
}
export async function reportsZip(batch,getReport,suffix='report'){
  const parts=[],directory=[],encoder=new TextEncoder();
  let offset=0,size=0;
  if(batch.length>=65535)throw Error('Слишком много отчётов для ZIP.');
  for(const [i,item] of batch.entries()){
    const data=await getReport(item,i);
    if(data.games.length!==item.count)throw Error('Не все партии разобраны.');
    const stem=Array.from(item.name.replace(/\.json$/i,'').replace(/[^\p{L}\p{N}_. -]/gu,'_')).slice(0,100).join('');
    const name=encoder.encode(String(i+1).padStart(3,'0')+'-'+stem+'-'+suffix+'.json');
    const bytes=encoder.encode(JSON.stringify(data));
    let payload=bytes,method=0;
    try{
      const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      payload=new Uint8Array(await new Response(stream).arrayBuffer());method=8;
    }catch{/* Stored entries also work without CompressionStream. */}
    const common=[20,0x800,method,0,33,[crc32(bytes)],[payload.length],[bytes.length],name.length,0];
    const local=header([0x04034b50],...common);
    const central=header([0x02014b50],20,...common,0,0,0,[0],[offset]);
    parts.push(local,name,payload);directory.push(central,name);
    offset+=local.length+name.length+payload.length;
    size+=central.length+name.length;
    if(offset+size>=0xffffffff)throw Error('Архив превышает лимит ZIP 4 ГБ.');
  }
  return new Blob([...parts,...directory,header([0x06054b50],0,0,batch.length,batch.length,[size],[offset],0)],{type:'application/zip'});
}

// ZIP32, no disk extraction. Check declared sizes before inflating and enforce
// them on the stream too. A malformed queue must not be partially installed.
const limit=240*1024*1024;
async function inflate(bytes,size){
  let stream;
  try{stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}
  catch{throw Error('Распакуй ZIP и выбери JSON отдельно в этом браузере.');}
  const out=new Uint8Array(size),reader=stream.getReader();
  let at=0;
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if(at+value.length>size){await reader.cancel();throw Error('Превышен размер ZIP.');}
    out.set(value,at);at+=value.length;
  }
  if(at!==size)throw Error('Неполный файл в ZIP.');
  return out;
}
async function* documents(file,budget){
  if(file.size>limit)throw Error('Файл больше 240 МБ.');
  const reserve=size=>{
    if(size>limit||(budget.bytes+=size)>limit||++budget.count>200)
      throw Error('Выбери до 200 отчётов общим размером до 240 МБ после распаковки.');
  };
  if(!/\.zip$/i.test(file.name)){
    reserve(file.size);yield [file.name,await file.text()];return;
  }
  const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer);
  const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const bad=()=>{throw Error('Повреждённый или неподдерживаемый ZIP. Нужен ZIP32 без пароля.');};
  let end=bytes.length-22;
  for(;end>=Math.max(0,bytes.length-65557);end--)
    if(u32(end)===0x06054b50&&end+22+u16(end+20)===bytes.length)break;
  if(end<Math.max(0,bytes.length-65557)||u32(end+4)||u16(end+8)!==u16(end+10))bad();
  let p=u32(end+16),found=0;
  const dir=p;
  if(p+u32(end+12)!==end||u16(end+10)>1000)bad();
  for(let i=0;i<u16(end+10);i++){
    if(p+46>end||u32(p)!==0x02014b50)bad();
    const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),packed=u32(p+20),size=u32(p+24);
    const n=u16(p+28),offset=u32(p+42),name=decoder.decode(bytes.subarray(p+46,p+46+n));
    p+=46+n+u16(p+30)+u16(p+32);
    if(p>end)bad();
    if(!/\.json$/i.test(name)||name.startsWith('__MACOSX/')||/(^|\/)\._/.test(name))continue;
    if(flags&1||![0,8].includes(method)||offset+30>dir||u32(offset)!==0x04034b50||
       u16(offset+8)!==method||u16(offset+6)&1)bad();
    reserve(size);
    const start=offset+30+u16(offset+26)+u16(offset+28);
    if(start+packed>dir||!method&&packed!==size)bad();
    const data=bytes.subarray(start,start+packed),raw=method?await inflate(data,size):data;
    if(crc32(raw)!==crc)bad();
    found++;yield [name.split('/').pop(),decoder.decode(raw)];
  }
  if(!found)throw Error('В архиве нет отчётов JSON.');
}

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
        }
        runs.push(r);
      }
    }catch(e){throw Error(label+' — '+e.message);}
  }
  if(!runs.length)throw Error('Выбери отчёт JSON или ZIP.');
  return link(runs);
}
