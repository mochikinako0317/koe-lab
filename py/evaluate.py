"""Independent evaluation: free transcription with faster-whisper large-v3-turbo, kana CER.

python3 py/evaluate.py --params params/learned.json --set test --tag learned
"""
import sys, os, json, argparse, glob, re, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from ear import ensure_cuda_env
ensure_cuda_env()
import pyopenjtalk
from frontend import text_to_utt, norm_reading
from pool import Pool
import soundfile as sf
from scipy.signal import resample_poly

ap = argparse.ArgumentParser()
ap.add_argument('--params', default='')
ap.add_argument('--set', default='dev')
ap.add_argument('--tag', default='eval')
ap.add_argument('--limit', type=int, default=0)
ap.add_argument('--model', default='mobiuslabsgmbh/faster-whisper-large-v3-turbo')
ap.add_argument('--wavdir', default='')
ap.add_argument('--device', default='auto')
ap.add_argument('--realizations', type=int, default=1,
                help='>1: also render with inaudible f0 offsets (±0.02, ±0.04 st, ...) and report the mean CER; '
                     'a single rendering can be lucky, and dev was used for selection (REPORT 7.8)')
args = ap.parse_args()


def kata2hira(s):
    return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


def reading(text):
    text = re.sub(r'[\s、。,.!?！？「」]', '', text)
    if not text: return ''
    return norm_reading(kata2hira(pyopenjtalk.g2p(text, kana=True)))


def lev(a, b):
    d = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, cb in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (ca != cb))
    return d[len(b)]


def load_set(name):
    if name in ('train', 'dev', 'test'):
        return [{'text': w['w'], 'r': w['r']} for w in json.load(open(f'data/words_{name}.json'))]
    return [{'text': t.strip(), 'r': reading(t.strip())} for t in open(name) if t.strip()]


if __name__ == '__main__':
    items = load_set(args.set)
    if args.limit: items = items[:args.limit]
    OFFS = [0.0, 0.02, -0.02, 0.04, -0.04, 0.06, -0.06, 0.08, -0.08][:max(1, args.realizations)]
    if args.wavdir:
        wavsets = [[sf.read(os.path.join(args.wavdir, f'{i:04d}.wav'), dtype='float32')[0] for i in range(len(items))]]
    else:
        P = json.load(open(args.params)) if args.params else {}
        pool = Pool(8)
        wavsets = []
        for off in OFFS:
            Q = json.loads(json.dumps(P))
            if off:
                Q.setdefault('f0', {})['base'] = Q.get('f0', {}).get('base', 95) * 2 ** (off / 12)
            wavsets.append(pool.render([(Q, text_to_utt(it['text'])) for it in items]))
        pool.close()
    from faster_whisper import WhisperModel
    dev = args.device
    if dev == 'auto':
        try:
            import ctranslate2; dev = 'cuda' if ctranslate2.get_cuda_device_count() > 0 else 'cpu'
        except Exception: dev = 'cpu'
    m = WhisperModel(args.model, device=dev, compute_type='float16' if dev == 'cuda' else 'int8', cpu_threads=8)
    os.makedirs('out/eval', exist_ok=True)
    runs = []
    for k, wavs in enumerate(wavsets):
        rows, E, T, exact = [], 0, 0, 0
        for it, w in zip(items, wavs):
            x16 = resample_poly(w, 1, 3).astype(np.float32)
            segs, _ = m.transcribe(x16, language='ja', beam_size=5, vad_filter=False,
                                   condition_on_previous_text=False, without_timestamps=True)
            hyp = ''.join(s.text for s in segs).strip()
            hr = reading(hyp)
            e = lev(it['r'], hr)
            E += e; T += len(it['r']); exact += (hr == it['r'])
            rows.append({'text': it['text'], 'ref': it['r'], 'hyp': hyp, 'hyp_r': hr, 'err': e})
        runs.append((rows, E / T, exact / len(items)))
    rows, cer, ex = runs[0]
    res = {'tag': args.tag, 'set': args.set, 'n': len(items), 'cer': cer, 'exact': ex, 'device': dev}
    if len(runs) > 1:
        cs = [r[1] for r in runs]
        res.update({'cer_mean': float(np.mean(cs)), 'cer_sd': float(np.std(cs, ddof=1)), 'cer_runs': cs,
                    'exact_mean': float(np.mean([r[2] for r in runs])), 'f0_offsets_st': OFFS})
    print(json.dumps(res, ensure_ascii=False))
    json.dump({'summary': res, 'rows': rows}, open(f'out/eval/{args.tag}_{os.path.basename(args.set)}.json', 'w'),
              ensure_ascii=False, indent=0)
