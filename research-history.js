// Device-local registry of game IDs. Import and reanalysis may deliberately
// reuse games; only new sampling uses the atomic claims below.
export const HISTORY='used-games';
export function studyIds(run){
  return new Set([...(run.collection||[]),...(run.pending||[]),run.work?.g,...(run.jobs||[]).map(w=>w.g)]
    .map(g=>g?.id).filter(id=>typeof id==='string'&&id));
}
export function recordIds(tx,ids){
  const store=tx.objectStore(HISTORY);
  for(const id of ids)store.put(1,id);
}
export function upgradeHistory(db,tx){
  if(db.objectStoreNames.contains(HISTORY))return;
  db.createObjectStore(HISTORY);
  // Only game keys are needed. Do not deserialize the old engine analyses.
  const keys=tx.objectStore('games').openKeyCursor();
  keys.onsuccess=()=>{
    const c=keys.result;
    if(c){recordIds(tx,[c.primaryKey[1]]);c.continue();}
  };
  const runs=tx.objectStore('runs').openCursor();
  runs.onsuccess=()=>{
    const c=runs.result;
    if(c){recordIds(tx,studyIds(c.value));c.continue();}
  };
}
export function gameHistory(db){
  return {
    seen(){
      return new Promise((ok,no)=>{
        const req=db.transaction(HISTORY).objectStore(HISTORY).getAllKeys();
        req.onsuccess=()=>ok(new Set(req.result));
        req.onerror=()=>no(req.error);
      });
    },
    // Concurrent tabs are serialized by a readwrite transaction. The new
    // pending queue and its reservations are persisted together.
    claim(run,candidates,patchFor){
      return new Promise((ok,no)=>{
        const tx=db.transaction([HISTORY,'runs'],'readwrite'),store=tx.objectStore(HISTORY);
        let patch;
        tx.oncomplete=()=>{Object.assign(run,patch);ok();};
        tx.onabort=()=>no(tx.error||Error('Не удалось сохранить историю партий.'));
        const conflicts=new Set(),ids=[...new Set(candidates.map(g=>g.id))];
        let left=ids.length;
        function commit(){
          try{
            const seen=new Set(conflicts);
            const accepted=candidates.filter(g=>{
              if(seen.has(g.id))return false;
              seen.add(g.id);return true;
            });
            patch=patchFor(accepted);
            recordIds(tx,patch.pending.map(g=>g.id));
            tx.objectStore('runs').put({...run,...patch});
          }catch(e){tx.abort();no(e);}
        }
        for(const id of ids){
          const q=store.getKey(id);
          q.onsuccess=()=>{
            if(q.result!==undefined)conflicts.add(id);
            if(!--left)commit();
          };
        }
        if(!left)commit();
      });
    }
  };
}
