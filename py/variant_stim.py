"""Render the 60 listening-test words with a parameter variant, prepared exactly like the stimuli.
python3 py/variant_stim.py TAG params.json  -> out/natural/TAG/{ii}V.wav  (then: py/natural_compare.py out/natural/TAG)
"""
import sys, os, json, numpy as np, soundfile as sf
sys.path.insert(0, os.path.dirname(__file__))
from frontend import text_to_utt
from pool import Pool
from listening_stimuli import prep

tag, pf = sys.argv[1], sys.argv[2]
P = json.load(open(pf))
words = json.load(open('web/listen/manifest.json'))['words']
out = f'out/natural/{tag}'; os.makedirs(out, exist_ok=True)
pool = Pool(8)
for i, x in enumerate(pool.render([(P, text_to_utt(w['w'])) for w in words])):
    sf.write(f'{out}/{i:02d}V.wav', prep(np.asarray(x)).astype(np.float32), 24000, subtype='PCM_16')
pool.close()
