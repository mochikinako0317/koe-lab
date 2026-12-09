"""Draw geo-model configurations and their area functions / formants.
python3 py/geo_view.py out/geo.png '{"jaw":6}' '{"by":8}' ..."""
import sys, os, json, subprocess, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from koe import Synth, formants

def dump(arts):
    out = subprocess.run(['node', 'tools/geo_dump.mjs', *arts], capture_output=True, text=True, check=True).stdout
    return [json.loads(l) for l in out.splitlines()]

if __name__ == '__main__':
    png, arts = sys.argv[1], sys.argv[2:] or ['{}']
    D = dump(arts); s = Synth()
    fig, ax = plt.subplots(2, len(D), figsize=(4 * len(D), 7), squeeze=False)
    for k, d in enumerate(D):
        F = np.nan_to_num(formants(s.irs([d['A']])[0], 3), nan=-1)
        o = np.array(d['outer']); t = np.array(d['tongue'])
        a = ax[0, k]; a.plot(o[:, 0], o[:, 1], 'k-'); a.fill(t[:, 0], t[:, 1], color='#cfb3a7', alpha=0.8)
        for i, o2 in d['lines']: a.plot([i[0], o2[0]], [i[1], o2[1]], color='#8a949e', lw=0.5)
        a.set_aspect('equal'); a.set_xlim(-1, 10); a.set_ylim(-1, 12)
        a.set_title(f"{arts[k][:40]}\nL={d['L']:.1f}cm F={tuple(int(f) for f in F)}", fontsize=8)
        ax[1, k].plot(np.arange(48) * d['L'] / 48, d['A']); ax[1, k].set_ylim(0, 10); ax[1, k].set_xlabel('cm')
        print(arts[k], 'L', round(d['L'], 2), 'F', [int(f) for f in F], 'Amin', round(min(d['A']), 2))
    plt.tight_layout(); plt.savefig(png, dpi=70); s.close()
