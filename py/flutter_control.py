"""Control for REPORT 7.6: is Whisper hurt by f0 flutter itself, or only by the way our synth makes it?

Adds the same flutter (sum of 12.7, 7.1, 4.7 Hz sines, `--st` semitones, as planner.js) to finished audio
with Praat's PSOLA, so the vocal tract is untouched and only f0 moves. Also writes a PSOLA copy with no
change, to separate resynthesis damage from the flutter.

PYTHONPATH=.praat-lib python3 py/flutter_control.py --src out/ref_dev --out out/fl_ctl/ojt
PYTHONPATH=.praat-lib python3 py/flutter_control.py --params params/r4.json --out out/fl_ctl/r4
then: python3 py/evaluate.py --set dev --wavdir out/fl_ctl/ojt/pf --tag ctl_ojt_pf   (and p0, r4)
"""
import sys, os, json, argparse, numpy as np, soundfile as sf
sys.path.insert(0, os.path.dirname(__file__))
import parselmouth
from parselmouth.praat import call

ap = argparse.ArgumentParser()
ap.add_argument('--src', default='', help='folder of 0000.wav ... (48 kHz)')
ap.add_argument('--params', default='', help='render the dev set with these params instead')
ap.add_argument('--out', required=True)
ap.add_argument('--st', type=float, default=0.5)
ap.add_argument('--fmin', type=float, default=75)
ap.add_argument('--fmax', type=float, default=600)
args = ap.parse_args()
SR = 48000


def flutter(t, st):
    s = (np.sin(2 * np.pi * 12.7 * t) + np.sin(2 * np.pi * 7.1 * t) + np.sin(2 * np.pi * 4.7 * t)) / 3
    return 2 ** (st / 12 * s)


def psola(x, st):
    snd = parselmouth.Sound(x.astype(np.float64), SR)
    man = call(snd, 'To Manipulation', 0.01, args.fmin, args.fmax)
    tier = call(man, 'Extract pitch tier')
    if st:
        n = call(tier, 'Get number of points')
        pts = [(call(tier, 'Get time from index', i), call(tier, 'Get value at index', i)) for i in range(1, n + 1)]
        new = call('Create PitchTier', 'f', snd.xmin, snd.xmax)
        for t, f in pts:
            call(new, 'Add point', t, f * flutter(t, st))
        call([new, man], 'Replace pitch tier')
    y = call(man, 'Get resynthesis (overlap-add)').values[0]
    return y.astype(np.float32)


if __name__ == '__main__':
    items = json.load(open('data/words_dev.json'))
    if args.params:
        from frontend import text_to_utt
        from pool import Pool
        P = json.load(open(args.params))
        pool = Pool(8)
        wavs = pool.render([(P, text_to_utt(w['w'])) for w in items]); pool.close()
    else:
        wavs = [sf.read(os.path.join(args.src, f'{i:04d}.wav'), dtype='float32')[0] for i in range(len(items))]
    for cond, st in (('p0', 0.0), ('pf', args.st)):
        d = os.path.join(args.out, cond); os.makedirs(d, exist_ok=True)
        for i, x in enumerate(wavs):
            sf.write(os.path.join(d, f'{i:04d}.wav'), psola(np.asarray(x, dtype=np.float32), st), SR)
        print(cond, len(wavs), 'files ->', d)
