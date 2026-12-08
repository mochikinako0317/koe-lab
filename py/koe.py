"""Python side helpers: node server client, formant measurement."""
import json, subprocess, os, base64, numpy as np
from scipy.signal import find_peaks
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SR = 48000

class Synth:
    def __init__(self):
        self.p = subprocess.Popen(['node', os.path.join(ROOT, 'tools/server.mjs')], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, text=True, bufsize=1)
    def call(self, **req):
        self.p.stdin.write(json.dumps(req) + '\n'); self.p.stdin.flush()
        res = json.loads(self.p.stdout.readline())
        if 'error' in res: raise RuntimeError(res['error'])
        return res
    def irs(self, areas, velum=0.0, n=4800):
        r = self.call(cmd='ir', areas=[list(map(float, a)) for a in areas], velum=velum, n=n)
        return np.frombuffer(base64.b64decode(r['irs']), dtype=np.float32).reshape(len(areas), n)
    def render(self, items, params=None, seed=1234):
        return self.call(cmd='render', items=items, params=params or {}, seed=seed)
    def area(self, params, vowel):
        return np.array(self.call(cmd='area', params=params, vowel=vowel)['area'])
    def close(self):
        self.p.stdin.close(); self.p.wait()

NFFT = 1 << 15
FREQ = np.fft.rfftfreq(NFFT, 1 / SR)
def formants(ir, nf=4, fmax=5000):
    Y = np.abs(np.fft.rfft(ir, NFFT)); db = 20 * np.log10(Y + 1e-12)
    m = FREQ < fmax
    pk, _ = find_peaks(db[m], prominence=1.0)
    f = FREQ[pk]
    f = f[f > 150]
    out = list(f[:nf]) + [np.nan] * max(0, nf - len(f))
    return np.array(out[:nf])
