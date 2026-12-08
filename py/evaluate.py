"""Independent evaluation: free transcription with faster-whisper large-v3-turbo, kana CER.

python3 py/evaluate.py --params params/learned.json --set test --tag learned
"""
import sys, os, json, argparse, glob, re, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
TORCH_DIR = os.path.expanduser('~/.local/opt/koe-torch')
libs = glob.glob(os.path.join(TORCH_DIR, 'nvidia', '*', 'lib'))
if libs and 'KOE_LD' not in os.environ:
    os.environ['LD_LIBRARY_PATH'] = ':'.join(libs + [os.environ.get('LD_LIBRARY_PATH', '')])
    os.environ['KOE_LD'] = '1'
    os.execv(sys.executable, [sys.executable] + sys.argv)
import pyopenjtalk
from frontend import text_to_utt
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
args = ap.parse_args()


def kata2hira(s):
    return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


def reading(text):
    text = re.sub(r'[\s、。,.!?！？「」]', '', text)
    if not text: return ''
    return kata2hira(pyopenjtalk.g2p(text, kana=True)).replace('ー', '')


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
    if args.wavdir:
        wavs = [sf.read(os.path.join(args.wavdir, f'{i:04d}.wav'), dtype='float32')[0] for i in range(len(items))]
        sr = 48000
    else:
        P = json.load(open(args.params)) if args.params else {}
        pool = Pool(8)
        wavs = pool.render([(P, text_to_utt(it['text'])) for it in items]); pool.close()
        sr = 48000
    from faster_whisper import WhisperModel
    dev = args.device
    if dev == 'auto':
        try:
            import ctranslate2; dev = 'cuda' if ctranslate2.get_cuda_device_count() > 0 else 'cpu'
        except Exception: dev = 'cpu'
    m = WhisperModel(args.model, device=dev, compute_type='float16' if dev == 'cuda' else 'int8', cpu_threads=8)
    rows, E, T, exact = [], 0, 0, 0
    os.makedirs('out/eval', exist_ok=True)
    for it, w in zip(items, wavs):
        x16 = resample_poly(w, 1, 3).astype(np.float32)
        segs, _ = m.transcribe(x16, language='ja', beam_size=5, vad_filter=False,
                               condition_on_previous_text=False, without_timestamps=True)
        hyp = ''.join(s.text for s in segs).strip()
        hr = reading(hyp)
        e = lev(it['r'], hr)
        E += e; T += len(it['r']); exact += (hr == it['r'])
        rows.append({'text': it['text'], 'ref': it['r'], 'hyp': hyp, 'hyp_r': hr, 'err': e})
    res = {'tag': args.tag, 'set': args.set, 'n': len(items), 'cer': E / T, 'exact': exact / len(items), 'device': dev}
    print(json.dumps(res, ensure_ascii=False))
    json.dump({'summary': res, 'rows': rows}, open(f'out/eval/{args.tag}_{os.path.basename(args.set)}.json', 'w'),
              ensure_ascii=False, indent=0)
