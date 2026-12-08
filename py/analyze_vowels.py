"""Compare vowel tract shapes / formants before and after learning.

python3 py/analyze_vowels.py params/learned.json out/vowels.png
"""
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from koe import Synth, formants

TARGET = {'a': (750, 1200, 2500), 'i': (300, 2250, 3050), 'u': (350, 1350, 2350), 'e': (480, 1900, 2550), 'o': (480, 850, 2500)}
over = json.load(open(sys.argv[1])) if len(sys.argv) > 1 and os.path.exists(sys.argv[1]) else {}
s = Synth()
rows = []
fig, ax = plt.subplots(1, 6, figsize=(18, 3.2))
X = (np.arange(48) + 0.5) * 35000 / 96000
for k, v in enumerate('aiueo'):
    A0 = s.area({}, v); A1 = s.area(over, v)
    f0 = formants(s.irs([A0])[0], 3); f1 = formants(s.irs([A1])[0], 3)
    rows.append((v, f0, f1))
    ax[k].plot(X, A0, color='#8a949e', label='textbook')
    ax[k].plot(X, A1, color='#b3302a', label='learned')
    ax[k].set_title(v); ax[k].set_xlabel('cm from glottis')
    c = ['#8a949e', '#b3302a']
    ax[5].scatter([f0[1]], [f0[0]], color=c[0]); ax[5].scatter([f1[1]], [f1[0]], color=c[1])
    ax[5].annotate(v, (f1[1], f1[0])); ax[5].plot([f0[1], f1[1]], [f0[0], f1[0]], color='#ccc')
ax[0].set_ylabel('area cm²'); ax[0].legend(fontsize=8)
ax[5].invert_xaxis(); ax[5].invert_yaxis(); ax[5].set_xlabel('F2'); ax[5].set_ylabel('F1')
plt.tight_layout()
if len(sys.argv) > 2: plt.savefig(sys.argv[2], dpi=80)
print('vowel  target(F1,F2,F3)     before              after')
for v, f0, f1 in rows:
    print(f'{v}     {TARGET[v]}   {tuple(int(x) for x in f0)}   {tuple(int(x) for x in f1)}')
s.close()
