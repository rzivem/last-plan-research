// One retry loop per operation. Cancellation also interrupts the cooldown.
export function retryTime(value,now=Date.now()){
  const time=Number.isFinite(Number(value))?now+Number(value)*1000:Date.parse(value);
  return Math.max(now+60000,time||0);
}
export function delayFor(error,attempt,until=0,now=Date.now()){
  const m=String(error?.message||error);
  if(error?.permanent||error instanceof SyntaxError||['QuotaExceededError','SecurityError','NotAllowedError','DataError','ConstraintError','NotFoundError','DataCloneError'].includes(error?.name)||
    /не совпал|нелегальный ход|нет совпадений|неверный формат|неверная позиция|нет подходящих позиций|исчерпан|не нашлось|нет больше полных|закончились|в другой вкладке|не найден|нет готовых оценок|не хватает серий|проверь формат|неполная сохранённая|неполная запись|нужен |нужны |выбери |HTTP 4(?!08|25|29)|не удалось сохранить|запись изменилась|все серии собраны/i.test(m))return null;
  const network=/HTTP (408|425|429|5\d\d)|лимит |нет ответа|failed to fetch|load failed|network|тайм-аут|пауза после серии запросов|соединени/i.test(m)||error?.transient||until>now;
  // Unknown deterministic failures must not trap a device in an engine loop.
  if(!network&&attempt>5)return null;
  return Math.max(0,until-now,(error?.retryAt||0)-now,Math.min(120000,3000*2**Math.min(6,attempt-1)));
}
export async function cooldown(ms,signal,show,reason){
  const end=Date.now()+ms;
  while(!signal.aborted){
    const left=end-Date.now();
    if(left<=0)return true;
    show(reason+' · автоматический повтор через '+Math.ceil(left/1000)+' с');
    await new Promise(resolve=>{
      const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};
      const timer=setTimeout(done,Math.min(1000,left));
      signal.addEventListener('abort',done,{once:true});
    });
  }
  return false;
}
export async function recover(work,{signal,show,progress=()=>0,until=()=>0,wait=cooldown}){
  let failures=0,mark=progress();
  while(!signal.aborted){
    try{return await work();}
    catch(error){
      if(signal.aborted)return;
      const current=progress();
      if(mark!==current){failures=0;mark=current;}
      const ms=delayFor(error,++failures,until());
      if(ms===null)throw error;
      if(!await wait(ms,signal,show,error.message))return;
    }
  }
}
