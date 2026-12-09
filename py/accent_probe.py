"""Does Whisper hear Japanese pitch accent?

Homophone sets whose kanji differ in isolation accent pattern (e.g. 箸 は＼し vs 橋 はし).
For every set, synthesize the same reading once with each pattern and ask the ear for the
teacher-forced log-probability of every kanji spelling. If accent matters to the ear, the
spelling whose accent matches the audio should gain relative to the others.

python3 py/accent_probe.py [--voice ojt|koe] [--ear turbo|small] [--params params/r4.json]
"""
import sys, os, json, re, argparse, itertools, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from ear import ensure_cuda_env, Ear
ensure_cuda_env()
import pyopenjtalk
from frontend import text_to_utt, norm_reading
from scipy.signal import resample_poly

ap = argparse.ArgumentParser()
ap.add_argument('--voice', default='ojt')
ap.add_argument('--ear', default='turbo')
ap.add_argument('--params', default='params/r4.json')
ap.add_argument('--maxfreq', type=int, default=30)
ap.add_argument('--f0', default='', help='override f0 params, e.g. Aa=0.2,accentLead=0.04')
ap.add_argument('--tag', default='')
args = ap.parse_args()


def kata2hira(s): return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


def pattern(u):
    """Isolation pitch pattern: 'flat' for heiban/odaka (identical without a particle), else the drop position."""
    ph = u['groups'][0][0]; n = len(ph['moras']); a = ph['accent']
    return 'flat' if a in (0, n) else str(a)


def jmdict_common():
    """(kanji, reading, rank) for common JMdict entries (ke_pri news1/ichi1/spec1/nfXX), read-only."""
    import gzip, xml.etree.ElementTree as ET
    out = []
    with gzip.open(os.environ.get('JMDICT', '../shiritori-lab/data/raw/JMdict_e.gz')) as f:
        for ev, e in ET.iterparse(f):
            if e.tag != 'entry': continue
            rebs = [r.findtext('reb') for r in e.findall('r_ele')]
            for k in e.findall('k_ele'):
                pri = [p.text for p in k.findall('ke_pri')]
                if not pri: continue
                nf = [int(p[2:]) for p in pri if p.startswith('nf')]
                rank = min(nf) if nf else (1 if any(p in ('news1', 'ichi1', 'spec1') for p in pri) else 40)
                if rebs: out.append((k.findtext('keb'), rebs[0], rank))
            e.clear()
    return out


def build_sets():
    byr, seen = {}, set()
    for w, r, s in jmdict_common():
        if s > args.maxfreq or w in seen: continue
        seen.add(w)
        if not re.search(r'[\u4e00-\u9fff]', w): continue
        n = len(re.sub('[ゃゅょぁぃぅぇぉ]', '', r))
        if not (2 <= n <= 3): continue
        if norm_reading(kata2hira(pyopenjtalk.g2p(w, kana=True))) != norm_reading(r): continue
        u = text_to_utt(w)
        if len(u['groups']) != 1 or len(u['groups'][0]) != 1: continue
        byr.setdefault(norm_reading(r), []).append((s, w, u))
    sets = []
    for r, L in byr.items():
        L.sort(key=lambda x: x[0])
        pats = {}
        for s, w, u in L:
            pats.setdefault(pattern(u), (w, u))   # most frequent word per pattern
        if len(pats) >= 2: sets.append({'r': r, 'items': [(p, w, u) for p, (w, u) in pats.items()]})
    return sets


def synth_ojt(w):
    x, sr = pyopenjtalk.tts(w)
    x = x / (np.abs(x).max() + 1e-9) * 0.8
    return resample_poly(x, 1, 3).astype(np.float32) if sr == 48000 else resample_poly(x, 16000, sr).astype(np.float32)


if __name__ == '__main__':
    cache = 'out/accent/sets.json'
    if os.path.exists(cache): sets = json.load(open(cache))
    else:
        sets = build_sets(); os.makedirs('out/accent', exist_ok=True); json.dump(sets, open(cache, 'w'), ensure_ascii=False)
    print('homophone sets with different isolation accents:', len(sets), flush=True)
    jobs = []  # (set index, audio pattern, word, utt)
    for i, S in enumerate(sets):
        for p, w, u in S['items']: jobs.append((i, p, w, u))
    if args.voice == 'ojt':
        wavs = [synth_ojt(w) for _, _, w, _ in jobs]
    else:
        from pool import Pool
        P = json.load(open(args.params)) if args.params else {}
        if args.f0:
            P.setdefault('f0', {}).update({k: float(v) for k, v in (kv.split('=') for kv in args.f0.split(','))})
        pool = Pool(8)
        wavs = [resample_poly(x, 1, 3).astype(np.float32) for x in pool.render([(P, u) for _, _, _, u in jobs])]
        pool.close()
    ear = Ear(args.ear, ctx=1500 if args.ear == 'turbo' else 500)
    # log P(spelling | audio) for every spelling in the set
    LP = []
    for (i, p, w, u), x in zip(jobs, wavs):
        sp = [ww for _, ww, _ in sets[i]['items']]
        LP.append(dict(zip(sp, [float(ear.score16([x], [[s]], [1.0])[0]) for s in sp])))
    # pairwise test: for patterns A,B in a set, d = [lp(A|aA) - lp(B|aA)] - [lp(A|aB) - lp(B|aB)]
    byset = {}
    for (i, p, w, u), lp in zip(jobs, LP): byset.setdefault(i, {})[w] = (p, lp)
    ds, rows, correct, total = [], [], 0, 0
    for i, D in byset.items():
        for (wa, (pa, la)), (wb, (pb, lb)) in itertools.combinations(D.items(), 2):
            d = (la[wa] - la[wb]) - (lb[wa] - lb[wb])
            ds.append(d); rows.append({'r': sets[i]['r'], 'A': wa, 'pA': pa, 'B': wb, 'pB': pb, 'd': d})
        for w, (p, lp) in D.items():
            total += 1; correct += max(lp, key=lp.get) == w
    ds = np.array(ds)
    k = int((ds > 0).sum()); n = len(ds)
    from scipy.stats import binomtest, wilcoxon
    res = {'voice': args.voice, 'ear': args.ear, 'f0': args.f0, 'sets': len(sets), 'pairs': n, 'd_mean': float(ds.mean()), 'd_median': float(np.median(ds)),
           'frac_positive': k / n, 'sign_p': binomtest(k, n).pvalue, 'wilcoxon_p': float(wilcoxon(ds).pvalue),
           'top1_matches_audio_accent': correct / total}
    print(json.dumps(res, ensure_ascii=False))
    os.makedirs('out/accent', exist_ok=True)
    json.dump({'summary': res, 'pairs': rows}, open(f'out/accent/probe_{args.voice}_{args.ear}{args.tag}.json', 'w'), ensure_ascii=False, indent=0)
    for r in sorted(rows, key=lambda r: -abs(r['d']))[:12]:
        print(f"{r['r']}: {r['A']}({r['pA']}) vs {r['B']}({r['pB']})  d={r['d']:+.2f}")
