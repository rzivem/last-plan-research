import {HISTORY,studyIds,recordIds} from '../research-history.js?v=2';
export function saveRecord(db,run,game,register=false,finished=null){
  return new Promise((ok,no)=>{
    const tx=db.transaction(register||game?['runs','games',HISTORY]:['runs','games'],'readwrite');
    tx.oncomplete=ok;tx.onabort=()=>no(tx.error||Error('Ошибка сохранения'));
    tx.objectStore('runs').put(finished?{...run,jobs:run.jobs.filter(w=>w!==finished)}:run);
    if(register)recordIds(tx,studyIds(run));
    if(game){tx.objectStore('games').put({study:run.id,id:game.id,data:game});recordIds(tx,[game.id]);}
  });
}
