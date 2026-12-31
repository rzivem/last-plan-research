"""Fit frozen STYLE_V8.3 coefficients. Run python fit83.py full1.json full2.json > style-reference83.js"""
import sys,json,collections,subprocess,numpy as np
from pathlib import Path
def load(path):
    games=json.load(open(path))['games']
    rows=json.loads(subprocess.check_output(['node','extract83.mjs',path]))
    return [(games[i],x,y) for i,x,y in rows]
def name(g):return g['players'][g['targets'][0]]['name'].lower()
def prefix(g):return ' '.join(g['moves'][:4])
def fit(data):
    counts=collections.Counter(prefix(g) for g in {g['lichess']['id']:g for g,x,y in data}.values())
    openings=sorted(p for p,n in counts.items() if n>=20)
    X=np.array([x+[int(prefix(g)==p) for p in openings] for g,x,y in data])
    Y=np.array([y for g,x,y in data],dtype=float)
    coeff=[]
    for y in Y.T:
        mask=np.isfinite(y)
        selected=[(name(g),g['lichess']['id']) for (g,x,v),ok in zip(data,mask) if ok]
        moves=collections.Counter(selected)
        games=collections.Counter(n for n,i in moves)
        weights=np.array([1/(games[n]*moves[n,i]) for n,i in selected])
        x=X[mask];xt=x.T*weights
        penalty=np.diag([0]+[1]*(len(x[0])-1-len(openings))+[10]*len(openings))
        coeff.append(np.linalg.solve(xt@x+penalty,xt@y[mask]).round(10).tolist())
    return dict(openings=openings,coeff=coeff,positions=len(data),players=len(set(name(g) for g,x,y in data)))
if __name__=='__main__':
    a,b=sys.argv[1:]
    result=fit(load(a)+load(b))
    assert result['players']==1495 and result['positions']==26143
    print('export const reference83='+json.dumps(result,separators=(',',':'))+';')
