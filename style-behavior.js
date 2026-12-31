import {events,record} from './style-events.js?v=8.6';
export const habitLabels={
  minors:'Конь при выборе между конём и слоном',
  again:'Повторный ход той же фигурой',
  captures:'Взятие при наличии тихого хода',
  wing:'Ход на вертикали f–h при выборе фланга',
  queen:'Ход ферзём',
  rooks:'Ладья на открытой вертикали',
  queenSwap:'Взятие ферзя ферзём',
  king:'Ход королём в эндшпиле'
};
export const openingLabels={
  earlyQueen:'Ферзь в первые шесть ходов',
  repeat:'Повторный ход фигурой в дебюте',
  shortCastle:'Короткая рокировка к десятому ходу',
  longCastle:'Длинная рокировка к десятому ходу',
  center:'Пешки на вертикалях d и e в дебюте'
};
function visit({c,j,i,m,legal,choices,opening,previous,bin}){
  if(opening){
    if(i===18+j){
      // Own c–f pawn squares immediately before the tenth move.
      const fields=[];
      for(let q=0;q<120;q++){
        const t=c._board[q];
        if(t?.color===m.color&&t.type==='p'&&(q&7)>=2&&(q&7)<=5)
          fields.push('abcdefgh'[q&7]+(8-(q>>4)));
      }
      bin.shape=fields.join(' ')||'-';
    }
    const flags=bin.flags??=0;
    bin.flags=flags|(m.piece==='q'&&i<12?1:0)|(previous?.to===m.from&&m.piece!=='p'?2:0)|
      (m.flags&32?4:0)|(m.flags&64?8:0);
    if(m.piece==='p'&&[3,4].includes(m.from&7))bin.central=(bin.central||0)+1;
    return;
  }
  if(!choices)return;
  const choose=(key,fn,allowed=()=>true)=>{
    if(!allowed(m))return;
    const played=!!fn(m);
    record(bin,key,legal.some(x=>allowed(x)&&!!fn(x)!==played),played);
  };
  choose('minors',x=>x.piece==='n',x=>'nb'.includes(x.piece));
  choose('again',x=>x.from===previous?.to);
  choose('captures',x=>x.captured);
  choose('wing',x=>(x.to&7)>=5,x=>(x.to&7)<3||(x.to&7)>=5);
  choose('queen',x=>x.piece==='q');
  choose('queenSwap',x=>x.piece==='q'&&x.captured==='q');
  let files=0,heavy=0;
  for(let q=0;q<120;q++){
    const p=c._board[q];if(!p)continue;
    if(p.type==='p')files|=1<<(q&7);
    else heavy+=({n:3,b:3,r:5,q:9,k:0})[p.type];
  }
  choose('rooks',x=>x.piece==='r'&&!(files&(1<<(x.to&7))));
  if(heavy<=26)choose('king',x=>x.piece==='k');
}
export function behavior(g){
  const out=events(g,visit);
  for(const j of g.targets){
    const bin=out[j];
    if(g.moves.length>=19+j){
      for(const [i,k] of Object.keys(openingLabels).slice(0,4).entries())
        record(bin,k,true,bin.flags&(1<<i));
      bin.center=[10,bin.central||0];
      // Only own moves, not the opponent's responses. This signature is used
      // exclusively in the repertoire layer.
      bin.line=g.moves.filter((_,i)=>i%2===j).slice(0,3).join(' ');
    }
    delete bin.flags;delete bin.central;
  }
  return out;
}
