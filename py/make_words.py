"""Build train/dev/test word lists from JMdict common nouns (via shiritori-lab/data/words.json).
Keep words whose OpenJTalk reading equals the JMdict reading (so accent/phones are trustworthy)."""
import json, os, random, re, sys
import pyopenjtalk
sys.path.insert(0, 'py'); from frontend import text_to_utt, norm_reading as norm
src = json.load(open(os.environ.get('SHIRITORI_WORDS', '../shiritori-lab/data/words.json')))
def kata2hira(s): return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)
out = []
for d in src:
    if d.get('s', 99) > 16: continue
    w, r = d['w'], d['r']
    n = len(re.sub('[ゃゅょぁぃぅぇぉ]', '', r))
    if not (2 <= n <= 5): continue
    if w == r and len(w) > 1 and False: pass
    rd = norm(kata2hira(pyopenjtalk.g2p(w, kana=True)))
    if rd != norm(r): continue
    u = text_to_utt(w)
    if len(u['groups']) != 1: continue
    out.append({'w': w, 'r': norm(r), 'n': n})
random.seed(7); random.shuffle(out)
print('usable', len(out))
splits = {'train': out[:800], 'dev': out[800:1000], 'test': out[1000:1400]}
for k, v in splits.items():
    json.dump(v, open(f'data/words_{k}.json', 'w'), ensure_ascii=False, indent=0)
    print(k, len(v), ' '.join(x['w'] for x in v[:12]))
