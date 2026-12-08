"""python3 py/spec.py "テキスト" out.png [params.json] : spectrogram + aerodynamic traces"""
import sys, os, json, subprocess, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from frontend import text_to_utt
u = text_to_utt(sys.argv[1]); json.dump(u, open('/dev/shm/koe_u.json', 'w'))
cmd = ['node', 'tools/diag.mjs', '/dev/shm/koe_u.json', '/dev/shm/koe_d.f32'] + sys.argv[3:4]
subprocess.run(cmd, check=True)
d = np.fromfile('/dev/shm/koe_d.f32', dtype=np.float32).reshape(-1, 5); sr = 48000
spans = json.load(open('/dev/shm/koe_d.f32.json'))
t = np.arange(len(d)) / sr
fig, ax = plt.subplots(4, 1, figsize=(12, 9), sharex=True, gridspec_kw={'height_ratios': [3, 1, 1, 1]})
ax[0].specgram(d[:, 0], NFFT=512, Fs=sr, noverlap=448, cmap='magma', vmin=-110)
ax[0].set_ylim(0, 8000)
for s in spans:
    ax[0].axvline(s['t0'], color='c', lw=0.5); ax[0].text(s['t0'], 7500, s['label'], color='w')
ax[1].plot(t, d[:, 0], lw=0.3); ax[1].set_ylabel('audio')
ax[2].plot(t, d[:, 1] / 980, label='Po cmH2O'); ax[2].plot(t, d[:, 4] * 8, label='vib*8'); ax[2].legend(loc='upper right')
ax[3].plot(t, d[:, 2], label='Ug'); ax[3].plot(t, np.abs(d[:, 3]) * 50, lw=0.3, label='|fric|*50'); ax[3].legend(loc='upper right')
plt.tight_layout(); plt.savefig(sys.argv[2], dpi=80)
