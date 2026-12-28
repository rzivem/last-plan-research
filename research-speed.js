// Device-local, per-limits reference. Only actual engine work counts;
// cache hits, terminal positions, archive search and detector work do not.
export function speedMeter(load,now=()=>performance.now()){
  const records=new Map();
  let current=null,reading=null,warmed=false;
  function record(limits){
    const key=`${limits.d}:${limits.t}`;
    if(!records.has(key))records.set(key,{reference:[],since:0,windows:[]});
    return records.get(key);
  }
  function calibrationSize(limits){
    if(load===1)return 0;
    const r=record(limits);
    if(r.reference.length<8)return 10;
    return r.since>=240?8:0;
  }
  function untilCalibration(limits){
    return load===1?Infinity:Math.max(1,240-record(limits).since);
  }
  function begin(limits,reference){
    const start=now();
    current={r:record(limits),reference,start,lastFresh:start,count:0,ms:0};
    if(reference)reading={calibrating:true,referenceCount:current.r.reference.length,factor:null,rate:null};
    else reading=current.r.reading??null;
  }
  function fresh(){
    if(!current)return;
    const c=current,r=c.r;
    c.count++;
    const at=now(),elapsed=at-c.lastFresh;
    c.lastFresh=at;c.ms=Math.max(0,at-c.start);
    if(c.reference){
      if(warmed&&Number.isFinite(elapsed)&&elapsed>0){
        r.reference.push(elapsed);
        if(r.reference.length>24)r.reference.shift();
      }
      warmed=true;
      reading={calibrating:true,referenceCount:r.reference.length,factor:null,rate:c.ms?1000*c.count/c.ms:null};
      return;
    }
    r.since++;
    update(false);
  }
  function update(end){
    if(!current||current.reference)return;
    const {r,count,ms}=current;
    if(!count||!ms)return;
    // Keep a short recent history for stability between games; limit each
    // window to a pass and compare only equal depth/time settings.
    const windows=[...r.windows,{count,ms}];
    const totals=windows.reduce((a,b)=>({count:a.count+b.count,ms:a.ms+b.ms}),{count:0,ms:0});
    const rate=1000*totals.count/totals.ms;
    const base=r.reference.length?r.reference.reduce((a,b)=>a+b,0)/r.reference.length:null;
    r.reading=reading={calibrating:false,rate,factor:load===1?1:base==null?null:base*totals.count/totals.ms};
    if(end){
      r.windows.push({count,ms});
      while(r.windows.length>4||r.windows.length>1&&r.windows.reduce((a,b)=>a+b.count,0)>160)r.windows.shift();
    }
  }
  function end(){
    if(!current)return;
    // Include time to commit results when evaluating the wall-clock pass.
    // Outside the pass the meter is stopped.
    current.ms=Math.max(current.ms,now()-current.start);
    if(current.reference){
      if(current.count)current.r.since=0;
      // A fully cached pass may have nothing to calibrate.
      if(!current.count&&reading?.calibrating)reading=current.r.reading??null;
    }else update(true);
    current=null;
  }
  return {calibrationSize,untilCalibration,begin,fresh,end,get reading(){return reading;}};
}
