import {importCollection,fromCollection} from './research-sample.js?v=10';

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
