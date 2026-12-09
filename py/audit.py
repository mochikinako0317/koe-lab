"""Judge-side audit of learned blocks (dev set, never test).

For every block that differs between OLD and NEW params, revert just that block in NEW and
re-transcribe the dev words that contain the block's sound with the independent judge.
A block whose reversion lowers the error is one the training ear liked but the judge does not.

python3 py/audit.py params/r1.json params/learned.json [--apply out.json]
"""
import sys, os, json, copy, argparse, random, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from ear import ensure_cuda_env
ensure_cuda_env()
import pyopenjtalk
from frontend import text_to_utt, norm_reading
from pool import Pool
from confusion import moras, cls
from scipy.signal import resample_poly

ap = argparse.ArgumentParser()
ap.add_argument('old'); ap.add_argument('new')
ap.add_argument('--apply', default='', help='write NEW with harmful blocks reverted')
ap.add_argument('--min-gain', type=int, default=2, help='revert if reverting removes at least this many kana errors')
ap.add_argument('--model', default='mobiuslabsgmbh/faster-whisper-large-v3-turbo')
args = ap.parse_args()


def reading(text):
    import re
    text = re.sub(r'[\s、。,.!?！？「」]', '', text)
    if not text: return ''
    k = pyopenjtalk.g2p(text, kana=True)
    return norm_reading(''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in k))


def lev(a, b):
    d = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, cb in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (ca != cb))
    return d[len(b)]


def blocks(old, new):
    """(name, path) for each sub-dict that differs."""
    out = []
    for grp in ('vowels', 'cons'):
        for k in sorted(set(old.get(grp, {})) | set(new.get(grp, {}))):
            if old.get(grp, {}).get(k) != new.get(grp, {}).get(k): out.append((k if grp == 'cons' else 'V' + k, (grp, k)))
    og, ng = old.get('geo', {}).get('vowels', {}), new.get('geo', {}).get('vowels', {})
    for v in sorted(set(og) | set(ng)):
        if og.get(v) != ng.get(v): out.append(('V' + v, ('geo', v)))
    if old.get('N') != new.get('N'): out.append(('N', ('N',)))
    rest = [k for k in set(old) | set(new) if k not in ('vowels', 'cons', 'N', 'geo', 'model') and old.get(k) != new.get(k)]
    if rest: out.append(('global', tuple(rest)))
    return out


def revert(new, old, path):
    P = copy.deepcopy(new)
    if path[0] == 'geo':
        P['geo']['vowels'][path[1]] = copy.deepcopy(old.get('geo', {}).get('vowels', {}).get(path[1], P['geo']['vowels'][path[1]]))
        return P
    if path[0] in ('vowels', 'cons'):
        g, k = path
        if k in old.get(g, {}): P.setdefault(g, {})[k] = copy.deepcopy(old[g][k])
        else: P.get(g, {}).pop(k, None)
    else:
        for k in path:
            if k in old: P[k] = copy.deepcopy(old[k])
            else: P.pop(k, None)
    return P


def has(name, r):
    ms = moras(r)
    if name.startswith('V'):  # vowel: words whose moras end in that vowel (via romaji of the reading)
        rom = pyopenjtalk.g2p(r)  # phonemes, space separated
        return name[1] in rom.split()
    if name == 'global': return True
    return any(cls(m) == name or cls(m) == name + 'y' for m in ms) or (name == 'N' and 'ん' in r)


if __name__ == '__main__':
    old, new = json.load(open(args.old)), json.load(open(args.new))
    words = [{'text': w['w'], 'r': w['r']} for w in json.load(open('data/words_dev.json'))]
    bl = blocks(old, new)
    print('blocks changed:', ' '.join(b for b, _ in bl), flush=True)
    from faster_whisper import WhisperModel
    m = WhisperModel(args.model, device='cuda', compute_type='float16')
    pool = Pool(8)

    def errs(P, items):
        wavs = pool.render([(P, text_to_utt(it['text'])) for it in items])
        out = []
        for it, w in zip(items, wavs):
            segs, _ = m.transcribe(resample_poly(w, 1, 3).astype(np.float32), language='ja', beam_size=5,
                                   vad_filter=False, condition_on_previous_text=False, without_timestamps=True)
            # cap per word: one hallucinated sentence must not outweigh many words
            out.append(min(len(it['r']), lev(it['r'], reading(''.join(s.text for s in segs).strip()))))
        return out, wavs

    eN, wN = errs(new, words)
    eNew = dict(zip([w['text'] for w in words], eN)); wavNew = dict(zip([w['text'] for w in words], wN))
    T = sum(len(w['r']) for w in words)
    print(f'new: dev capped CER {sum(eNew.values()) / T:.3f}', flush=True)
    rng = random.Random(0)
    harmful, report = [], []
    for name, path in bl:
        sub = [w for w in words if has(name, w['r'])]
        if len(sub) > 80: sub = rng.sample(sub, 80)
        Pr = revert(new, old, path)
        same = all(np.array_equal(a, wavNew[w['text']]) for a, w in zip(pool.render([(Pr, text_to_utt(w['text'])) for w in sub[:5]]), sub[:5]))
        if same:
            print(f'{name:6s} reverting changes nothing audible, skip', flush=True); continue
        eRev, _ = errs(Pr, sub)
        dNew = sum(eNew[w['text']] for w in sub)
        gain = dNew - sum(eRev)
        better = sum(r < eNew[w['text']] for w, r in zip(sub, eRev)); worse = sum(r > eNew[w['text']] for w, r in zip(sub, eRev))
        verdict = 'REVERT' if gain >= args.min_gain and better - worse >= 3 else 'keep'
        if verdict == 'REVERT': harmful.append(path)
        report.append({'block': name, 'n': len(sub), 'err_new': dNew, 'err_reverted': sum(eRev), 'better': better, 'worse': worse, 'verdict': verdict})
        print(f'{name:6s} n={len(sub):3d} errors new {dNew:3d} reverted {sum(eRev):3d}  words better {better:2d} worse {worse:2d}  {verdict}', flush=True)
    pool.close()
    os.makedirs('out/audit', exist_ok=True)
    tag = os.path.basename(args.new).replace('.json', '')
    json.dump(report, open(f'out/audit/{tag}.json', 'w'), indent=1)
    if args.apply:
        P = new
        for path in harmful: P = revert(P, old, path)
        json.dump(P, open(args.apply, 'w'), indent=1)
        print('wrote', args.apply, 'reverted', [p[-1] for p in harmful])
