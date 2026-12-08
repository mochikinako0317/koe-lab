"""Stimuli for the human listening test (fixed, reproducible).

60 test-set words x 3 voices (textbook physics, learned r4, OpenJTalk HTS).
Trimmed (−45 dB re peak, 60 ms margins), loudness-matched (active RMS), 24 kHz 16-bit mono.
python3 py/listening_stimuli.py  -> web/listen/stim/*.wav + web/listen/manifest.json
"""
import sys, os, json, random, numpy as np, soundfile as sf, pyopenjtalk
sys.path.insert(0, os.path.dirname(__file__))
from frontend import text_to_utt
from pool import Pool
from scipy.signal import resample_poly

N_WORDS, SEED = 60, 2026
CONDS = {'A': ('textbook', {}), 'B': ('r4', json.load(open('params/r4.json'))), 'C': ('openjtalk', None)}
OUT = 'web/listen/stim'


def prep(x):
    x = x.astype(np.float64)
    env = np.sqrt(np.convolve(x * x, np.ones(480) / 480, 'same'))
    on = np.where(env > env.max() * 10 ** (-45 / 20))[0]
    a, b = max(0, on[0] - 1440), min(len(x), on[-1] + 1440)
    x = x[a:b]
    act = env[a:b] > env.max() * 10 ** (-30 / 20)
    x = x / (np.sqrt(np.mean(x[act] ** 2)) + 1e-12) * 10 ** (-24 / 20)
    pk = np.abs(x).max()
    if pk > 0.95: x *= 0.95 / pk
    x = resample_poly(x, 1, 2)
    fade = np.linspace(0, 1, 240); x[:240] *= fade; x[-240:] *= fade[::-1]
    return x


if __name__ == '__main__':
    words = json.load(open('data/words_test.json'))
    rng = random.Random(SEED)
    sel = rng.sample(words, N_WORDS)
    os.makedirs(OUT, exist_ok=True)
    pool = Pool(8)
    for key, (name, P) in CONDS.items():
        if P is None:
            wavs = []
            for w in sel:
                x, sr = pyopenjtalk.tts(w['w'])
                wavs.append(resample_poly(x / 32768.0, 48000, sr))
        else:
            wavs = pool.render([(P, text_to_utt(w['w'])) for w in sel])
        for i, x in enumerate(wavs):
            sf.write(f'{OUT}/{i:02d}{key}.wav', prep(np.asarray(x)).astype(np.float32), 24000, subtype='PCM_16')
        print(name, 'done', flush=True)
    pool.close()
    json.dump({'seed': SEED, 'conds': {k: v[0] for k, v in CONDS.items()},
               'words': [{'i': i, 'w': w['w'], 'r': w['r']} for i, w in enumerate(sel)]},
              open('web/listen/manifest.json', 'w'), ensure_ascii=False, indent=0)
    print('ok', len(sel))
