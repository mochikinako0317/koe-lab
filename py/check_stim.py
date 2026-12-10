"""Audio for the researcher's blind same/different check (web/check/): is a change audible at all?

Before any change goes into a listening test, the researcher must hear it (REPORT 7.9).
O = r4, V/W = variants. Words are from the training list (not in dev, test or either listening test).
python3 py/check_stim.py -> web/check/stim/{ii}{O,V,W}.wav + web/check/manifest.json
"""
import sys, os, json, random, numpy as np, soundfile as sf
sys.path.insert(0, os.path.dirname(__file__))
from frontend import text_to_utt
from pool import Pool
from listening_stimuli import prep

VOICES = {'O': ('元の声（r4）', 'params/r4.json'),
          'V': ('文末で下げる', 'params/hv_aend.json'),
          'W': ('アクセントを強く＋文末で下げる', 'params/hv_range.json')}
used = set()
for f in ('web/listen/manifest.json',):
    used |= {w['w'] for w in json.load(open(f))['words']}
used |= {w['w'] for w in json.load(open('web/listen2/manifest.json'))['items']}
train = [w for w in json.load(open('data/words_train.json')) if w['w'] not in used]
words = [w['w'] for w in random.Random(11).sample(train, 6)]
sentences = ['あしたは あめが ふるそうです。', 'この みちを まっすぐ いってください。']
items = words + sentences
os.makedirs('web/check/stim', exist_ok=True)
pool = Pool(8)
for code, (label, p) in VOICES.items():
    wavs = pool.render([(json.load(open(p)), text_to_utt(t)) for t in items])
    for i, x in enumerate(wavs):
        sf.write(f'web/check/stim/{i:02d}{code}.wav', prep(np.asarray(x)).astype(np.float32), 24000, subtype='PCM_16')
pool.close()
json.dump({'voices': {k: v[0] for k, v in VOICES.items()}, 'items': [{'i': i, 't': t, 'sentence': i >= len(words)} for i, t in enumerate(items)]},
          open('web/check/manifest.json', 'w'), ensure_ascii=False, indent=1)
print(items)
