import {select,analyze,start} from './lichess-core.js?v=1';
self.onmessage=async({data:{files,options,puzzles,engine,setup}})=>{
  try{
    if(files){
      const result=await select(files,options,progress=>postMessage({progress}));
      postMessage({result});return;
    }
    const result=puzzles.map(p=>{
      try{return setup?start(p):analyze(p,engine);}
      catch(e){return {id:p.id,error:e.message};}
    });
    postMessage({result});
  }catch(e){postMessage({error:e.message||String(e)});}
};
