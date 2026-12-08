"""Reference ceiling: OpenJTalk HTS (recorded-speech statistical model) for the same items -> wavdir."""
import sys, os, json, numpy as np, soundfile as sf, pyopenjtalk
from scipy.signal import resample_poly
sys.path.insert(0, 'py')
setname, outdir = sys.argv[1], sys.argv[2]
os.makedirs(outdir, exist_ok=True)
items = [w['w'] for w in json.load(open(f'data/words_{setname}.json'))] if setname in ('train', 'dev', 'test') else [l.strip() for l in open(setname) if l.strip()]
for i, t in enumerate(items):
    x, sr = pyopenjtalk.tts(t)
    x = x / (np.abs(x).max() + 1e-9) * 0.8
    if sr != 48000: x = resample_poly(x, 48000, sr)
    sf.write(f'{outdir}/{i:04d}.wav', x.astype(np.float32), 48000)
print('ok', len(items))
