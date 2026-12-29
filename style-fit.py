"""Reproduce the V5 benchmark with Python, SciPy and a full V5 offline export."""
import sys
import json

with open(sys.argv[1], encoding="utf-8") as file:
    report = json.load(file)
assert report["detector"] == "STYLE_V5" and report["run"]["done"] == 700
rows = [dict(r, n=n, w=r['reliability']) for n,g in enumerate(report["games"])
        for side in g["sides"] for r in side["rows"]]
import numpy as np
from scipy.optimize import minimize
from scipy.special import softmax
keys=['aggr','risk','press','simpl','greed','stub']
X=np.zeros((len(rows),5,11));valid=np.zeros(X.shape[:2]);Y=valid.copy();W=[];train=[]
for i,r in enumerate(rows):
 a=np.array(r['features']);n=len(a);X[i,:n,:5]=a[:,:5];X[i,:n,5+keys.index(r['k'])]=a[:,5]
 valid[i,n:]=-100;Y[i,r['index']]=1;W.append(r['w']/(max(a[:,5])-min(a[:,5])));train.append(r['n']%5!=0)
W=np.array(W);train=np.array(train)
def loss(b):
 p=softmax(X@b+valid,axis=1);w=(W*train)[:,None]
 return -(w*Y*np.log(p)).sum()+2*b@b,(((p-Y)*w)[:,:,None]*X).sum((0,1))+4*b
b=minimize(loss,np.zeros(11),jac=True,method='BFGS').x.round(6)
print(b)
for mask in [train,~train,np.ones_like(train)]:
 p=softmax(X@b+valid,axis=1)
 for j,k in enumerate(keys):
  v=X[:,:,j+5]; mu=(v*p).sum(1);sd=np.sqrt(((v-mu[:,None])**2*p).sum(1))
  span=np.maximum(1,v.max(1)-v.min(1))
  w=W*mask*2*sd/span
  print(k,round(5+5*sum(w*((v*Y).sum(1)-mu))/(sum(w*span)+6),3),sum(w>0),round(sum(w*span),1))
