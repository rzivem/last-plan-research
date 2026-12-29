"""Fit the frozen V6 conditional choice reference on the 700-game offline cohort."""
import json
import sys
import numpy as np
from scipy.optimize import minimize
from scipy.special import softmax

with open(sys.argv[1], encoding="utf-8") as file:
    report = json.load(file)
assert report["detector"] == "STYLE_V6" and len(report["games"]) == report["run"]["done"] == 700
keys = ["aggr", "risk", "press", "simpl", "greed", "stub"]
rows = [(n, r) for n, game in enumerate(report["games"]) for side in game["sides"] for r in side["rows"]]
X = np.zeros((len(rows), 5, 11))
valid = np.zeros(X.shape[:2])
chosen = valid.copy()
weights = []
for i, (n, r) in enumerate(rows):
    a = np.array(r["features"])
    X[i, :len(a), :5] = a[:, :5]
    X[i, :len(a), 5 + keys.index(r["k"])] = a[:, 5]
    valid[i, len(a):] = -100
    chosen[i, r["index"]] = 1
    weights.append(r["w"] if n % 5 else 0)
w = np.array(weights)[:, None]

def loss(b):
    p = softmax(X @ b + valid, axis=1)
    cost = -(w * chosen * np.log(p)).sum() + 2 * b @ b
    grad = (((p - chosen) * w)[:, :, None] * X).sum((0, 1)) + 4 * b
    return cost, grad

fit = minimize(loss, np.zeros(11), jac=True, method="BFGS")
assert np.max(np.abs(fit.jac)) < 1e-4
print(fit.x.round(6))
