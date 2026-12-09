"""Analyse the human listening test against the Whisper judge.

Input: a JSON list of response docs exported from the listening-test artifact
(db collection `responses`, each {order, rot, trials:[{i, c, text, nat, plays, ms}]}).
python3 py/listen_analyze.py out/listen/responses.json
or a folder of results that listeners sent back (one listener per file):
  *.json  "JSONでダウンロード" files (listening-test-result-YYYYMMDD-HHMM.json)
  *.txt   the text from "結果をテキストでコピー", pasted into a file
python3 py/listen_analyze.py data/listen_results/

Reports, per voice: human word accuracy, human kana CER, mean naturalness (MOS),
Whisper turbo word accuracy on the same audio files; and per item the agreement
between human and Whisper correctness.
"""
import sys, os, json, re, collections, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from ear import ensure_cuda_env
ensure_cuda_env()
import pyopenjtalk, soundfile as sf
from frontend import norm_reading
from scipy.signal import resample_poly

NAMES = {'A': 'textbook', 'B': 'learned r4', 'C': 'OpenJTalk'}


def kata2hira(s): return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


def reading(t):
    t = re.sub(r'[\s、。,.!?！？「」]', '', t)
    if not t: return ''
    if re.fullmatch(r'[ぁ-ゖァ-ヶー]+', t): return norm_reading(kata2hira(t))
    return norm_reading(kata2hira(pyopenjtalk.g2p(t, kana=True)))


def lev(a, b):
    d = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, cb in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (ca != cb))
    return d[len(b)]


def whisper_on_stimuli(man):
    cache = 'out/listen/whisper.json'
    if os.path.exists(cache): return json.load(open(cache))
    from faster_whisper import WhisperModel
    m = WhisperModel('mobiuslabsgmbh/faster-whisper-large-v3-turbo', device='cuda', compute_type='float16')
    out = {}
    for w in man['words']:
        for c in 'ABC':
            x, sr = sf.read(f"web/listen/stim/{w['i']:02d}{c}.wav", dtype='float32')
            segs, _ = m.transcribe(resample_poly(x, 2, 3).astype(np.float32), language='ja', beam_size=5, vad_filter=False,
                                   condition_on_previous_text=False, without_timestamps=True)
            out[f"{w['i']}{c}"] = ''.join(s.text for s in segs).strip()
    os.makedirs('out/listen', exist_ok=True)
    json.dump(out, open(cache, 'w'), ensure_ascii=False, indent=0)
    return out


COND = {'物理の管（学習前）': 'A', '物理の管（学習後）': 'B', '録音から作った合成音': 'C'}

def parse_text(txt, man):
    """the copied result text -> {trials:[{i, c, text, nat}]}"""
    byword = {w['w']: w['i'] for w in man['words']}
    trials, c = [], None
    for line in txt.splitlines():
        line = line.strip()
        m = re.fullmatch(r'\[(.+)\]', line)
        if m: c = COND.get(m.group(1)); continue
        m = re.fullmatch(r'(.+?) → (.*)（[○×]）\s*人らしさ\s*(\S+)', line)
        if m and c:
            heard = '' if m.group(2) == '聞き取れない' else m.group(2)
            nat = int(m.group(3)) if m.group(3).isdigit() else 0
            trials.append({'i': byword[m.group(1)], 'c': c, 'text': heard, 'nat': nat})
    return {'trials': trials}

def load_docs(src, man):
    if not os.path.isdir(src): return json.load(open(src))
    docs = []
    for f in sorted(os.listdir(src)):
        fp = os.path.join(src, f)
        if f.endswith('.json'):
            d = json.load(open(fp))
            if isinstance(d, list): docs += d; continue
            if 'items' in d:   # downloaded result file
                d = {'trials': [{'i': it['i'], 'c': it['code'], 'text': it['heard'], 'nat': it['naturalness'] or 0} for it in d['items']]}
            docs.append(d)
        elif f.endswith('.txt'):
            docs.append(parse_text(open(fp, encoding='utf-8').read(), man))
        else: continue
        print(f'{f}: {len(docs[-1]["trials"])} answers')
    return docs

if __name__ == '__main__':
    man = json.load(open('web/listen/manifest.json'))
    W = {w['i']: w for w in man['words']}
    docs = load_docs(sys.argv[1], man)
    wh = whisper_on_stimuli(man)
    H = collections.defaultdict(list)    # (i, c) -> [(ok, err, len, nat)]
    for d in docs:
        for t in d.get('trials', []):
            w = W[t['i']]; hr = reading(t['text'])
            e = min(len(w['r']), lev(w['r'], hr))
            H[(t['i'], t['c'])].append((hr == w['r'] or t['text'] == w['w'], e, len(w['r']), t.get('nat') or None))
    print(f"listeners {len(docs)}, judgements {sum(len(v) for v in H.values())}")
    print('voice        n   human_acc  human_cer  MOS   whisper_acc(same items)')
    agree = []
    for c in 'ABC':
        rows = [(k, v) for k, v in H.items() if k[1] == c]
        hs = [x for _, v in rows for x in v]
        if not hs: continue
        acc = np.mean([x[0] for x in hs]); cer = sum(x[1] for x in hs) / sum(x[2] for x in hs)
        nats = [x[3] for x in hs if x[3]]
        wacc = np.mean([reading(wh[f'{i}{c}']) == W[i]['r'] for (i, _), _ in rows])
        print(f"{NAMES[c]:11s} {len(hs):4d}   {acc:7.2f}   {cer:7.3f}   {np.mean(nats) if nats else float('nan'):4.2f}   {wacc:7.2f}")
        for (i, _), v in rows:
            agree.append((np.mean([x[0] for x in v]), reading(wh[f'{i}{c}']) == W[i]['r'], c))
    a = np.array([(h, w) for h, w, _ in agree], float)
    if len(a) > 2:
        hb = a[:, 0] >= 0.5
        print(f"item agreement (human majority vs whisper): {np.mean(hb == a[:, 1].astype(bool)):.2f} over {len(a)} items;"
              f" whisper right & humans wrong {int(np.sum(~hb & (a[:, 1] > 0)))}, humans right & whisper wrong {int(np.sum(hb & (a[:, 1] == 0)))}")
