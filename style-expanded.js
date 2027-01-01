import {riskStudy93} from './style-risk93.js?v=9.3';
import {createPool} from './research-pool.js?v=5';
import {stopEngine} from './research-engine.js?v=6';
import {collect9} from './style-risk9.js?v=9.2';
import {assemble9} from './style-v9.js?v=9';
import {report91} from './style-bot9.js?v=9.1';
import {motifs92,observe92,summarize92} from './style-neutral92.js?v=9.2';

export async function expanded(base,games,pilot,active,status,version,probe=false){
  const latest=version==='V9.3',risk=latest?riskStudy93(probe?8:0):null;
  const observe=e=>{
    const tags=observe92(e);
    risk?.observe(e,tags);
  };
  const data=await collect9(base,games,pilot,active,status,observe);
  if(!data||!active())return null;
  const control=report91(assemble9(base,data));
  const neutral92={...summarize92(data.rows,motifs92),rules:motifs92};
  if(latest){
    let risk93;
    try{
      risk93=await risk.finish(data.rows,active,status,probe?createPool(1,active):null);
    }finally{if(probe)stopEngine();}
    if(!risk93||!active())return null;
    return {...control,neutral92,risk93,detector:'STYLE_V9.3',schema:'last-plan.position.v9.3'};
  }
  return {...control,neutral92,detector:'STYLE_V9.2',schema:'last-plan.position.v9.2'};
}
export function drawLayer(body,layer,name,title,line,section){
  const box=section(body,title,true);
  if(layer.audit){
    const a=layer.audit;
    line(box,'small','Вся выборка · '+a.positions+' сравнений · линий до 6 полуходов '+a.lines+' · без незавершённых взятий '+a.settled);
    line(box,'p',a.followups.length?'Следующее решение проверено во всех ветвях · '+a.selected+' из '+a.followups.length:
      'Цена неточности не измерена. Подходящих позиций для отдельной проверки · '+a.complete+'.');
    if(a.matched.n&&!name)line(box,'small','На одних и тех же '+a.matched.n+' позициях высокий размах выбран '+a.matched.swing+' раз по полуходам и '+a.matched.paired+' раз по парам ходов.');
    if(!a.lines)line(box,'small','Вариантов с продолжениями недостаточно. Для проверки материальной компенсации добавь готовый JSON №6.');
    if(a.followups.length){
      const samples=section(box,'Разрывы на следующем решении');
      for(const row of a.followups)line(samples,'p','Полуход '+(row.ply+1)+' · '+row.moves.map((u,j)=>
        (u===row.played?'★ ':'')+u+' → '+(row.gaps[j]?row.gaps[j].gap.toFixed(1)+' п.п.':'—')).join(' · '));
    }
  }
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
