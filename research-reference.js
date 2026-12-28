import {Chess} from './vendor/chess.js';
const positions=[
 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7',
 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5',
 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6',
 'c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2 Nb6',
 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O',
 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6',
 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 Bg4 Bd2 c6 Be2 e6',
 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6',
 '8/5pk1/3r2p1/2pP3p/2P4P/1R3KP1/5P2/8 w - - 0 42',
 '8/1p3pp1/p3k2p/3p4/3P1P2/P3K1P1/1P5P/8 b - - 0 39',
 '3r2k1/5pp1/1p2p2p/p2n4/3P4/2P1B2P/PP3PP1/3R2K1 w - - 0 30',
 '6k1/4rppp/1p6/p2p4/3P4/1P2R1P1/P4P1P/6K1 b - - 0 35'
];
const key=l=>'lp-sf19-ref-v1-'+l.d+'-'+l.t;
export async function calibrate(configs,search,now,active,report,refs,storage){
  let cold=true;
  for(const l of configs.filter(Boolean)){
    const id=key(l);
    if(refs.has(id))continue;
    let saved;
    try{saved=Number((storage??globalThis.localStorage)?.getItem(id));}catch{}
    if(saved>0&&saved<l.t*3){refs.set(id,saved);continue;}
    const times=[];
    for(let i=cold?-1:0;i<positions.length;i++){
      if(!active())throw Error('Пауза');
      report(l,i+1,positions.length);
      const b=new Chess(),p=positions[i];
      if(p?.includes('/'))b.load(p);
      else if(p)for(const san of p.split(' '))b.move(san);
      const start=now(),result=await search(b.fen(),l,0),elapsed=now()-start;
      if(!active()||!result)throw Error('Калибровка прервана');
      if(i>=0)times.push(elapsed);
      cold=false;
    }
    const sorted=times.sort((a,b)=>a-b).slice(1,-1);
    const mean=sorted.reduce((a,b)=>a+b,0)/sorted.length;
    if(mean>0){
      refs.set(id,mean);
      try{(storage??globalThis.localStorage)?.setItem(id,String(mean));}catch{}
    }
  }
}
export function liveMeter(refs,load){
  const window=[];
  let total=0,count=0;
  return (l,time)=>{
    const ms=refs.get(key(l));
    if(!ms&&load!==1)return {rate:null,factor:null,current:null};
    count++;total+=ms||0;
    window.push({time,total});
    while(window.length>2&&window[1].time<=time-10000)window.shift();
    const first=window[0],span=time-first.time;
    return {rate:time>0?count*1000/time:null,factor:load===1?1:time>0?total/time:null,
      current:load===1?1:span>=1000?(total-first.total)/span:null};
  };
}
