"""Fit geo-model articulations (jaw, tongue body, tip, lips) to Japanese male vowel formants.

python3 py/fit_geo_vowels.py out/geo_vowels.json
Small pull toward the neutral posture keeps the solutions anatomically modest.
"""
import sys, os, json, subprocess, numpy as np, cma
sys.path.insert(0, os.path.dirname(__file__))
from koe import Synth, formants

TARGET = {'a': (750, 1200, 2500), 'i': (300, 2250, 3050), 'u': (350, 1350, 2350), 'e': (480, 1900, 2550), 'o': (480, 850, 2500)}
KEYS = ['jaw', 'bx', 'by', 'tx', 'ty', 'lipH', 'lipW']
LO = np.array([0, 2.5, 5.5, 5.0, 6.5, 0.05, 1.0]); HI = np.array([20, 6.4, 9.8, 7.4, 9.6, 2.5, 3.5])
NEUTRAL = np.array([6, 3.3, 7.0, 6.3, 8.2, 1.0, 2.6])
# typical jaw opening order for Japanese vowels (approximate incisor gaps a ~15 mm > e, o ~9-10 > i, u ~5-6 mm;
# ~1 cm of incisor gap ~ 7 deg about the condyle). Formants alone cannot fix the jaw (jaw and tongue trade off).
JAW_REF = {'a': 13, 'e': 9, 'o': 8, 'i': 5, 'u': 5}


def arts(X):
    return [{k: float(v) for k, v in zip(KEYS, LO + np.clip(x, 0, 1) * (HI - LO))} for x in X]


def areas(A):
    out = subprocess.run(['node', 'tools/geo_dump.mjs', *[json.dumps(a) for a in A]], capture_output=True, text=True, check=True).stdout
    return [json.loads(l) for l in out.splitlines()]


if __name__ == '__main__':
    s = Synth(); res = {}
    x0 = (NEUTRAL - LO) / (HI - LO)
    for v, T in TARGET.items():
        es = cma.CMAEvolutionStrategy(x0, 0.25, {'bounds': [0, 1], 'popsize': 16, 'seed': 3, 'verbose': -9, 'maxiter': 60})
        while not es.stop():
            X = es.ask(); D = areas(arts(X))
            F = [np.nan_to_num(formants(ir, 3), nan=50.0) for ir in s.irs([d['A'] for d in D])]
            loss = [float(np.sum(np.log(np.maximum(f, 50) / T) ** 2)) + 0.015 * float(np.sum(((x - x0)) ** 2)) + 5 * d['pen'] + 4 * max(0.0, 0.3 - min(d['A'])) + 0.003 * (d['art']['jaw'] - JAW_REF[v]) ** 2 for f, x, d in zip(F, X, D)]
            es.tell(X, loss)
        a = arts([es.result.xbest])[0]; d = areas([a])[0]; f = formants(s.irs([d['A']])[0], 3)
        res[v] = {'art': a, 'F': [int(x) for x in f], 'L': d['L'], 'Amin': float(min(d['A'])), 'pen': d['pen']}
        print(v, 'target', T, 'got', tuple(int(x) for x in f), 'L %.1f pen %.2f Amin %.2f' % (d['L'], d['pen'], min(d['A'])), {k: round(x, 2) for k, x in a.items()}, flush=True)
    json.dump(res, open(sys.argv[1], 'w'), indent=1)
    s.close()
