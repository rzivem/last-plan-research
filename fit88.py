"""python fit88.py study31.json study32.json study4.json > style-reference88.js
Weighted marginal maximum likelihood. Player and player x opening random intercepts.
Only Lichess 10+0 position exports V8.5 through V8.7. No validation inputs."""
import os
os.environ['OPENBLAS_NUM_THREADS']='1'
import numpy as np, json, sys, collections
from scipy.optimize import minimize

def read(paths):
    data=[]; players=set(); ids=set()
    for cohort,path in enumerate(paths):
        r=json.load(open(path))
        names=collections.Counter()
        for g in r['games']:
            assert len(g['sides'])==1 and g['clock']=='600+0' and g['lichess']['id'] not in ids
            ids.add(g['lichess']['id'])
            s=g['sides'][0]; j=s['j'];p=g['players'][j];name=p['name'].lower()
            names[name]+=1
            band=p['rating']//100
            assert name not in players and (18<=band<=21 if cohort<2 else 11<=band<=14)
            op=s['opportunity'];v={}
            for i in range(0,len(op),6):
                ch,k,n,y,e,_=op[i:i+6]
                if ch==0:v[k]=((y-e)/n,min(3,n)**.5)
            if not v:continue
            def size(a):return a[1] if a and a[0]==0 else 0
            m,z=map(size,s['phases'][1:])
            t=(p['rating']-1650)/550
            o=s['opening']
            data.append((name,band,j,' '.join(g['prefix'][:4]),[1,t,t*t,j,z/max(1,m+z),o['pawns']/10,o['flank']/10,int(o['castle'])],v))
        assert len(names)==40 and set(names.values())=={40}
        players.update(names)
    return data,r['axes'][:17]

def fit(data,k,prefix):
    subset=[d for d in data if k in d[-1]]
    X=np.array([d[-2]+[int(d[3]==p) for p in prefix] for d in subset])
    y,b=np.array([d[-1][k] for d in subset]).T
    # Extra opportunity counts reduce noise sublinearly, capped at three.
    _,pid=np.unique([d[0] for d in subset],return_inverse=True)
    _,gid,gi=np.unique([str(d[2])+d[3]+'/'+d[0] for d in subset],return_index=True,return_inverse=True)
    owners=pid[gid]
    _,first=np.unique(pid,return_index=True)
    weight=np.array([.5 if subset[i][1]>=18 else 1 for i in first])
    def by(idx,w):return np.bincount(idx,weights=w)
    total=by(pid,b*0+1)@weight
    def objective(param,output=False):
        a,c=param
        g=by(gi,b)
        u=b/(1+c*g[gi])
        h=by(pid,u)
        det=(weight[owners]@np.log1p(c*g)+weight@np.log1p(a*h))
        def inv(column):
            v=b*column
            z=v-c*u*by(gi,v)[gi]
            return weight[pid]*(z-a*u*(by(pid,z)/(1+a*h))[pid])
        WX=np.array([inv(col) for col in X.T]).T
        beta=np.linalg.lstsq(WX.T@X,WX.T@y,rcond=1e-10)[0]
        resid=y-X@beta
        sigma=resid@inv(resid)/total
        if output:return dict(beta=beta.round(9).tolist(),player=float(a*sigma),opening=float(c*sigma),noise=float(sigma),
          icc=float(a/(1+a+c)),games=len(y),players=len(first))
        return total*np.log(sigma)+det
    result=minimize(objective,[.02,.02],bounds=[(0,5),(0,5)],method='L-BFGS-B')
    if not result.success:raise RuntimeError(result.message)
    return objective(result.x,True)

if __name__=='__main__':
    data,keys=read(sys.argv[1:])
    prefix=sorted(p for p,n in collections.Counter(d[3] for d in data).items() if n>=40)
    ref=dict(id='lichess-local-88-1',players=120,training=['3.1','3.2','4'],prefix=prefix,
      models={key:fit(data,k,prefix) for k,key in enumerate(keys)})
    print('export const reference88='+json.dumps(ref,separators=(',',':'))+';')
