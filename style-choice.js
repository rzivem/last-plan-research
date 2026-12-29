// Penalized conditional logit. One unit of theta is a log odds shift
// between adjacent signs. Reliability is independent of which move was played.
export const priorPrecision=2;
export function preference(rows){
  const repeats=new Map();
  for(const r of rows)if(r.opening)repeats.set(r.opening,1+(repeats.get(r.opening)||0));
  let weight=0,information=0;
  const terms=rows.map(r=>{
    const w=r.w/Math.sqrt(repeats.get(r.opening)||1);
    weight+=w;
    information+=w*r.variance;
    // Recover masses at -1, 0 and 1 from the first two moments.
    const m2=Math.min(1,r.variance+r.mean*r.mean);
    return {w,x:r.sign,minus:Math.max(0,(m2-r.mean)/2),zero:1-m2,plus:Math.max(0,(m2+r.mean)/2)};
  });
  let theta=0,lo=-24,hi=24;
  for(let n=0;n<28;n++){
    let grad=-priorPrecision*theta,curvature=priorPrecision;
    const exp=Math.exp(theta);
    for(const t of terms){
      const p=t.plus*exp,m=t.minus/exp,z=p+m+t.zero;
      const mu=(p-m)/z;
      grad+=t.w*(t.x-mu);
      curvature+=t.w*((p+m)/z-mu*mu);
    }
    if(Math.abs(grad)<1e-9)break;
    if(grad>0)lo=theta;else hi=theta;
    const next=theta+grad/curvature;
    theta=next>lo&&next<hi?next:(lo+hi)/2;
  }
  return {theta,weight,information,score:10/(1+Math.exp(-theta))};
}
