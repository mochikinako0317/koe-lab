"""Fit vowel mode coefficients (q) + lip area to target formants with CMA-ES (time-domain IR)."""
import sys, json, numpy as np, cma
sys.path.insert(0, 'py'); from koe import Synth, formants
# approximate adult male Japanese (Tokyo) formants
TARGET = {'a': (750, 1200, 2500), 'i': (300, 2250, 3050), 'u': (350, 1350, 2350),
          'e': (480, 1900, 2550), 'o': (480, 850, 2500)}
N, K = 48, 5
X = (np.arange(N) + 0.5) * 35000 / 96000; LEN = N * 35000 / 96000
OM = np.where(X < 2.2, 0.6 + 1.4 * (X / 2.2) ** 1.5, 3.0)
t = np.clip((X - 1.0) / 2.2, 0, 1); W = t * t * (3 - 2 * t)
PHI = np.array([np.cos((k + 1) * np.pi * X / LEN) for k in range(K)])
def area(q, lip):
    A = np.minimum(12, OM * np.exp(W * (q @ PHI))); A[-2:] = lip; return A
LIP0 = {'a': 4.5, 'i': 2.2, 'u': 1.0, 'e': 3.2, 'o': 1.4}
s = Synth()
out = {}
for v, tg in TARGET.items():
    tg = np.array(tg, float)
    def cost_batch(X_):
        As = [area(np.array(x[:K]), float(np.clip(x[K], 0.2, 6))) for x in X_]
        irs = s.irs(As, n=4800)
        cs = []
        for x, A, ir in zip(X_, As, irs):
            f = formants(ir, 3)
            if np.any(np.isnan(f)): cs.append(10.0); continue
            e = np.log(f / tg); c = e[0]**2 + e[1]**2 + 0.5 * e[2]**2
            c += 0.002 * np.sum(np.array(x[:K])**2) + 0.03 * np.log(np.clip(x[K],0.2,6) / LIP0[v])**2
            c += 2.0 * np.sum(np.maximum(0, 0.3 - A[:-2])**2) + (1.0 if x[K] < 0.2 or x[K] > 6 else 0)
            cs.append(c)
        return cs
    best = None
    for seed in range(2):
        es = cma.CMAEvolutionStrategy([0]*K + [2.5], 0.6, {'seed': seed + 1, 'popsize': 16, 'maxiter': 150, 'verbose': -9})
        while not es.stop():
            X_ = es.ask(); es.tell(X_, cost_batch(X_))
        if best is None or es.result.fbest < best[1]: best = (es.result.xbest, es.result.fbest)
    x = best[0]; q = list(map(float, x[:K])); lip = float(np.clip(x[K], 0.2, 6))
    f = formants(s.irs([area(np.array(q), lip)])[0], 4)
    print(v, 'cost %.4f' % best[1], 'F=', np.round(f).astype(int), 'target', tg.astype(int), 'lip %.2f' % lip,
          'minA %.2f' % area(np.array(q), lip)[:-2].min())
    print('   A:', ' '.join('%.1f' % a for a in area(np.array(q), lip)[::3]))
    out[v] = {'q': q, 'lip': lip}
json.dump({'vowels': out}, open('params/vowels_formant.json', 'w'), indent=1)
s.close()
