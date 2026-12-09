"""Stimuli for listening test 2: which of two renderings of the same word sounds more like a human voice?

30 test-set words not used in test 1 (seed 2027); each paired as r4 (base) vs one naturalness variant,
6 words per variant. Prepared like test 1 (trim, loudness match, 24 kHz).
python3 py/pair_stimuli.py -> web/listen2/stim/{ii}{X,Y}.wav (X = base r4, Y = variant) + web/listen2/manifest.json
"""
import sys, os, json, random, numpy as np, soundfile as sf
sys.path.insert(0, os.path.dirname(__file__))
from frontend import text_to_utt
from pool import Pool
from listening_stimuli import prep

SEED = 2027
VARIANTS = {  # name: (label for listeners' results, params file)
    'flutter': ('声の高さのゆらぎ', 'params/nat_flut05.json'),
    'micro': ('子音による声の高さの変化', 'params/nat_micro1.json'),
    'source': ('息の少ない声', 'params/nat_rd09.json'),
    'rate': ('速く話す', 'params/nat_rate125.json'),
    'all': ('全部', 'params/nat_all.json'),
}
OUT = 'web/listen2/stim'

if __name__ == '__main__':
    used = {w['w'] for w in json.load(open('web/listen/manifest.json'))['words']}
    words = [w for w in json.load(open('data/words_test.json')) if w['w'] not in used]
    rng = random.Random(SEED)
    sel = rng.sample(words, 6 * len(VARIANTS))
    names = [v for v in VARIANTS for _ in range(6)]
    rng.shuffle(names)
    base = json.load(open('params/r4.json'))
    os.makedirs(OUT, exist_ok=True)
    pool = Pool(8)
    jobs = [(base, text_to_utt(w['w'])) for w in sel] + [(json.load(open(VARIANTS[v][1])), text_to_utt(w['w'])) for w, v in zip(sel, names)]
    wavs = pool.render(jobs)
    pool.close()
    n = len(sel)
    for i in range(n):
        sf.write(f'{OUT}/{i:02d}X.wav', prep(np.asarray(wavs[i])).astype(np.float32), 24000, subtype='PCM_16')
        sf.write(f'{OUT}/{i:02d}Y.wav', prep(np.asarray(wavs[n + i])).astype(np.float32), 24000, subtype='PCM_16')
    json.dump({'seed': SEED, 'base': 'params/r4.json', 'variants': {k: {'label': v[0], 'params': v[1]} for k, v in VARIANTS.items()},
               'items': [{'i': i, 'w': w['w'], 'r': w['r'], 'v': v} for i, (w, v) in enumerate(zip(sel, names))]},
              open('web/listen2/manifest.json', 'w'), ensure_ascii=False, indent=0)
    print('ok', n)
