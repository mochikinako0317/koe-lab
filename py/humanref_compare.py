"""Where does the physical voice differ most from a human saying the same words?

Human: Lingua Libre recordings (py/humanref_fetch.py). The same words are rendered with our synth
(params given with --voice name=params.json, any number) and with OpenJTalk, then measured with Praat.
Output: per measure, the median of each voice and its distance from the human in human-IQR units.

PYTHONPATH=.praat-lib python3 py/humanref_compare.py --voice r4=params/r4.json --voice textbook=params/textbook.json
"""
import sys, os, json, argparse, numpy as np, soundfile as sf
sys.path.insert(0, os.path.dirname(__file__))
import parselmouth
from parselmouth.praat import call

ap = argparse.ArgumentParser()
ap.add_argument('--voice', action='append', default=[], help='name=params.json')
ap.add_argument('--no-openjtalk', action='store_true')
ap.add_argument('--limit', type=int, default=0)
ap.add_argument('--out', default='out/humanref_compare.json')
args = ap.parse_args()
SR = 48000


def active(x, sr):
    """samples between the first and last frame within 30 dB of the peak (10 ms frames)"""
    h = sr // 100
    e = np.array([np.sum(x[i:i + h] ** 2) + 1e-12 for i in range(0, len(x) - h, h)])
    db = 10 * np.log10(e); on = np.where(db > db.max() - 30)[0]
    return on[0] * h, (on[-1] + 1) * h, db


def measures(x, sr=SR):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim > 1: x = x.mean(1)
    x = x - x.mean(); x = x / (np.abs(x).max() + 1e-9) * 0.5
    a, b, db = active(x, sr)
    seg = x[max(0, a - sr // 50):min(len(x), b + sr // 50)]
    snd = parselmouth.Sound(seg, sr)
    m = {'dur': (b - a) / sr}
    # intensity envelope: onset/offset (-30 -> -6 dB below peak, 10 ms frames) and dynamics
    d = db[a // (sr // 100):b // (sr // 100)]
    pk = d.argmax()
    up = d[:pk + 1]; dn = d[pk:][::-1]
    def rise(s):
        top = s.max()
        i30 = np.argmax(s > top - 30); i6 = np.argmax(s > top - 6)
        return (i6 - i30) * 10.0
    m['onset_ms'], m['offset_ms'] = rise(up), rise(dn)
    m['int_sd_db'] = float(np.std(d))
    # f0
    pitch = snd.to_pitch_ac(0.005, 70, 500)
    f = pitch.selected_array['frequency']; v = f > 0
    if v.sum() < 10: return None
    st = 12 * np.log2(f[v] / np.median(f[v]))
    m['f0_med'] = float(np.median(f[v]))
    m['f0_range_st'] = float(np.percentile(st, 95) - np.percentile(st, 5))
    m['f0_end_st'] = float(np.mean(st[-max(3, len(st) // 8):]) - np.mean(st))  # final fall (negative) or rise
    # micro-variation: residual of f0 after 50 ms smoothing, semitones RMS
    k = 10; sm = np.convolve(st, np.ones(k) / k, mode='same')
    m['f0_micro_st'] = float(np.sqrt(np.mean((st - sm)[k:-k] ** 2))) if len(st) > 3 * k else np.nan
    m['voiced_frac'] = float(v.mean())
    pp = call([snd, pitch], 'To PointProcess (cc)')
    m['jitter_pct'] = 100 * call(pp, 'Get jitter (local)', 0, 0, 0.0001, 0.02, 1.3)
    m['shimmer_pct'] = 100 * call([snd, pp], 'Get shimmer (local)', 0, 0, 0.0001, 0.02, 1.3, 1.6)
    hn = snd.to_harmonicity_cc(0.01, 70, 0.1, 1.0).values[0]
    m['hnr_db'] = float(np.median(hn[hn > -100])) if (hn > -100).any() else np.nan
    # spectral balance of voiced frames (LTAS-like): band levels relative to 0-1 kHz
    spec = snd.to_spectrogram(0.03, 8000, 0.005, 20)
    S = spec.values; fr = np.linspace(0, spec.ymax, S.shape[0]); tt = spec.xs()
    vt = np.interp(tt, pitch.xs(), (f > 0).astype(float)) > 0.5
    if vt.sum() < 5: return None
    P = S[:, vt].mean(1)
    band = lambda lo, hi: 10 * np.log10(P[(fr >= lo) & (fr < hi)].sum() + 1e-20)
    m['b1_4k_db'] = band(1000, 4000) - band(0, 1000)
    m['b4_8k_db'] = band(4000, 8000) - band(0, 1000)
    # H1-H2 (source): harmonic amplitudes in voiced frames
    h12 = []
    for j in np.where(vt)[0][::3]:
        f0 = np.interp(tt[j], pitch.xs(), f)
        if f0 <= 0: continue
        col = 10 * np.log10(S[:, j] + 1e-20)
        pick = lambda c: col[(fr > c * 0.85) & (fr < c * 1.15)].max()
        h12.append(pick(f0) - pick(2 * f0))
    m['h1_h2_db'] = float(np.median(h12)) if h12 else np.nan
    # formant bandwidths in voiced frames (Burg, 5 formants up to 5.5 kHz)
    fm = snd.to_formant_burg(0.005, 5, 5500, 0.025, 50)
    bw1, bw2 = [], []
    for t in tt[vt][::3]:
        b1, b2 = fm.get_bandwidth_at_time(1, t), fm.get_bandwidth_at_time(2, t)
        if b1 == b1: bw1.append(b1)
        if b2 == b2: bw2.append(b2)
    m['B1_hz'] = float(np.median(bw1)) if bw1 else np.nan
    m['B2_hz'] = float(np.median(bw2)) if bw2 else np.nan
    return m


if __name__ == '__main__':
    meta = json.load(open('data/humanref/meta.json'))
    meta = [r for r in meta if os.path.exists(r['file'])]
    if args.limit: meta = meta[:args.limit]
    words = [r['w'] for r in meta]
    voices = {'human': [sf.read(r['file'])[0] for r in meta]}
    if args.voice:
        from frontend import text_to_utt
        from pool import Pool
        pool = Pool(8)
        for v in args.voice:
            name, p = v.split('=', 1)
            voices[name] = pool.render([(json.load(open(p)), text_to_utt(w)) for w in words])
        pool.close()
    if not args.no_openjtalk:
        import pyopenjtalk
        voices['openjtalk'] = []
        for w in words:
            x, sr = pyopenjtalk.tts(w)
            voices['openjtalk'].append(parselmouth.Sound(x.astype(np.float64), sr).resample(SR).values[0])
    res = {}
    for name, wavs in voices.items():
        rows = []
        for x in wavs:
            try: rows.append(measures(x))
            except Exception: rows.append(None)
        res[name] = rows
    keys = [k for k in res['human'][next(i for i, r in enumerate(res['human']) if r)]]
    H = {k: np.array([r[k] for r in res['human'] if r], dtype=float) for k in keys}
    print(f'{len(words)} words; median per voice; (voice - human) / human IQR in brackets')
    print(f"{'measure':14s}" + ''.join(f'{n:>20s}' for n in res))
    for k in keys:
        h = H[k][~np.isnan(H[k])]; iqr = np.subtract(*np.percentile(h, [75, 25])) or 1
        line = f'{k:14s}'
        for n, rows in res.items():
            a = np.array([r[k] for r in rows if r], dtype=float); a = a[~np.isnan(a)]
            med = np.median(a)
            line += f'{med:12.2f}' + (f' [{(med - np.median(h)) / iqr:+5.1f}]' if n != 'human' else ' ' * 8)
        print(line)
    json.dump({'words': words, 'rows': res}, open(args.out, 'w'), ensure_ascii=False)
