import {finishGame,replay} from './research-core.js?v=15';
import {readyBook} from './research-engine.js?v=6';
import {openingCatalog} from './openings.js?v=3';

self.onmessage=async({data:{g,a}})=>{
  try{
    const [catalog]=await Promise.all([openingCatalog(),readyBook()]);
    if(!catalog)throw Error('Не загрузился справочник дебютов.');
    const game=await finishGame(g,a,replay(g),catalog);
    if(!game)throw Error('Разбор не завершён.');
    self.postMessage({game});
  }catch(e){self.postMessage({error:e.message});}
};
