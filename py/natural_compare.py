"""Acoustic differences between voices that might explain naturalness ratings.

Compares the listening-test stimuli (web/listen/stim/{ii}{A,B,C}.wav, same 60 words, same loudness)
on simple measures: active duration, f0 level / range / micro-variation, spectral balance,
noise in the voiced part, and how fast the word starts and ends.
python3 py/natural_compare.py [dir]   (or a directory of {ii}{X}.wav files from another variant)
"""
import sys, os, json, glob, collections
import numpy as np, soundfile as sf

def frames(x, sr, win=0.04, hop=0.005):
    n, h = int(win * sr), int(hop * sr)
    idx = np.arange(0, len(x) - n, h)
    return np.stack([x[i:i + n] for i in idx]), h

def f0_track(x, sr, fmin=60, fmax=400):
    """normalised-autocorrelation pitch per 5 ms frame; 0 where unvoiced"""
    F, h = frames(x, sr)
    F = F - F.mean(1, keepdims=True)
    out, vstr = [], []
    lo, hi = int(sr / fmax), int(sr / fmin)
    for f in F:
        e = np.dot(f, f)
        if e < 1e-8: out.append(0); vstr.append(0); continue
        ac = np.correlate(f, f, 'full')[len(f) - 1:]
        ac = ac / (e + 1e-12)
        k = lo + np.argmax(ac[lo:hi])
        # parabolic refinement
        if 1 <= k < len(ac) - 1:
            a, b, c = ac[k - 1], ac[k], ac[k + 1]; d = 0.5 * (a - c) / (a - 2 * b + c + 1e-12)
        else: d = 0
        out.append(sr / (k + d) if ac[k] > 0.5 else 0); vstr.append(ac[k])
    return np.array(out), np.array(vstr)

def measures(path):
    x, sr = sf.read(path)
    if x.ndim > 1: x = x.mean(1)
    F, h = frames(x, sr, 0.02, 0.005)
    db = 10 * np.log10((F ** 2).mean(1) + 1e-12); pk = db.max()
    act = np.where(db > pk - 35)[0]
    t0, t1 = act[0], act[-1]
    dur = (t1 - t0) * 0.005
    # onset / offset: -30 dB -> -6 dB below peak
    def rise(seq):
        a = np.argmax(seq > pk - 30); b = np.argmax(seq > pk - 6); return max(0, b - a) * 0.005
    on, off = rise(db), rise(db[::-1])
    f0, vs = f0_track(x, sr)
    v = f0 > 0
    st = 12 * np.log2(f0[v] / 100) if v.sum() > 5 else np.array([0.0])
    rng = np.percentile(st, 90) - np.percentile(st, 10)
    # micro-variation: residual of f0 (semitones) around a 50 ms moving average, voiced runs only
    resid = []
    run = []
    for k in range(len(f0)):
        if f0[k] > 0: run.append(12 * np.log2(f0[k] / 100))
        if (f0[k] == 0 or k == len(f0) - 1) and len(run) > 12:
            r = np.array(run); sm = np.convolve(r, np.ones(10) / 10, 'same'); resid += list((r - sm)[5:-5])
        if f0[k] == 0: run = []
    micro = float(np.std(resid)) if resid else 0.0
    # spectral balance in voiced frames
    Fv, _ = frames(x, sr, 0.04, 0.005)
    Fv = Fv[:len(v)][v[:len(Fv)]] if v.any() else Fv
    S = np.abs(np.fft.rfft(Fv * np.hanning(Fv.shape[1]), axis=1)) ** 2
    fr = np.fft.rfftfreq(Fv.shape[1], 1 / sr)
    band = lambda a, b: S[:, (fr >= a) & (fr < b)].sum(1).mean() + 1e-12
    tilt = 10 * np.log10(band(1000, 4000) / band(0, 1000))
    hf = 10 * np.log10(band(4000, 8000) / band(0, 1000))
    return dict(dur=dur, f0med=float(np.median(f0[v])) if v.any() else 0, f0rng=float(rng), micro=micro,
                tilt=float(tilt), hf=float(hf), voiced=float(v.mean()), onset=on, offset=off, vstr=float(np.median(vs[v])) if v.any() else 0)

if __name__ == '__main__':
    d = sys.argv[1] if len(sys.argv) > 1 else 'web/listen/stim'
    rows = collections.defaultdict(list)
    for p in sorted(glob.glob(os.path.join(d, '*.wav'))):
        c = os.path.basename(p)[2]
        rows[c].append(measures(p))
    keys = ['dur', 'f0med', 'f0rng', 'micro', 'tilt', 'hf', 'voiced', 'vstr', 'onset', 'offset']
    unit = dict(dur='s', f0med='Hz', f0rng='st', micro='st', tilt='dB', hf='dB', voiced='', vstr='', onset='s', offset='s')
    print('voice ' + ''.join(f'{k}({unit[k]})'.rjust(12) for k in keys))
    out = {}
    for c in sorted(rows):
        m = {k: float(np.median([r[k] for r in rows[c]])) for k in keys}
        out[c] = {'median': m, 'items': rows[c]}
        print(c.ljust(6) + ''.join(f'{m[k]:12.3f}' for k in keys))
    os.makedirs('out/natural', exist_ok=True)
    json.dump(out, open('out/natural/' + os.path.basename(os.path.normpath(d)) + '.json', 'w'))
