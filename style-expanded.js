import {collect9} from './style-risk9.js?v=9.2';
import {assemble9} from './style-v9.js?v=9';
import {report91} from './style-bot9.js?v=9.1';
import {motifs92,observe92,summarize92} from './style-neutral92.js?v=9.2';

export async function expanded(base,games,pilot,active,status){
  const data=await collect9(base,games,pilot,active,status,observe92);
  if(!data||!active())return null;
  const control=report91(assemble9(base,data));
  const neutral92={...summarize92(data.rows,motifs92),rules:motifs92};
  return {...control,neutral92,detector:'STYLE_V9.2',schema:'last-plan.position.v9.2'};
}
export function drawLayer(body,layer,name,title,line,section){
  const box=section(body,title,true);
  const rows=name?layer.players[name.trim().toLowerCase()]?.metrics:layer.overall;
  if(!rows||!Object.values(rows).some(t=>t.n)){
    line(box,'p','Нет подтверждённых сравнений. Нужны различающиеся близкие ходы MultiPV глубины от 12.');
    return;
  }
  line(box,'small','Выбрано из доступных решений · ожидание при равномерном выборе ходов. Одна позиция может дать несколько разных признаков.');
  for(const [k,t] of Object.entries(rows).sort((a,b)=>b[1].n-a[1].n)){
    if(!t.n)continue;
    const test=layer.tests[k];
    line(box,'p',layer.rules[k][0]+' · '+t.chosen+' из '+t.n+' · ожидание '+t.expected.toFixed(1));
    line(box,'small',name?t.games+' партий · '+(t.delta==null?'мало данных':'отклонение по партиям '+(100*t.delta).toFixed(1)+' п.п.'):
      t.players+' игроков · пар для проверки '+test.players+(test.p==null?'':' · r '+test.r.toFixed(2)+' · q '+test.q.toFixed(3)));
  }
}
