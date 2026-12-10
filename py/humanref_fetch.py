"""Download human single-word recordings (Lingua Libre, speaker Fukujinzuke, CC BY 4.0) as an acoustic reference.

Words in dev/test are skipped so those sets stay untouched. Audio goes to data/humanref/ (not in git).
python3 py/humanref_fetch.py --n 300
"""
import json, re, random, subprocess, time, urllib.parse, os, argparse
ap = argparse.ArgumentParser(); ap.add_argument('--n', type=int, default=300); ap.add_argument('--seed', type=int, default=7)
args = ap.parse_args()
UA = 'koe-lab-research/0.1 (speech synthesis research)'
def get(url, out=None):
    for a in range(8):  # Wikimedia answers 429 with Retry-After: 600 when we go too fast; wait it out
        r = subprocess.run(['curl', '-sf', '-A', UA] + (['-o', out] if out else []) + [url], capture_output=True, text=not out)
        if r.returncode == 0: return r.stdout
        time.sleep(620)
    raise RuntimeError(url)
T = json.load(open('data/humanref/ll_titles.json'))
avoid = {w['w'] for n in ('dev', 'test') for w in json.load(open(f'data/words_{n}.json'))}
cand = []
for t in T:
    m = re.match(r'File:LL-Q5287 \(jpn\)-Fukujinzuke-(.+)\.wav$', t)
    if m and re.fullmatch(r'[ぁ-んァ-ヶー一-龥々]{2,8}', m.group(1)) and m.group(1) not in avoid: cand.append((m.group(1), t))
random.Random(args.seed).shuffle(cand)
os.makedirs('data/humanref/wav', exist_ok=True)
meta = []
for i in range(0, args.n, 50):
    chunk = cand[i:i + 50]
    q = {'action': 'query', 'titles': '|'.join(t for _, t in chunk), 'prop': 'imageinfo', 'iiprop': 'url', 'format': 'json'}
    pages = json.loads(get('https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode(q)))['query']['pages']
    url = {p['title']: p['imageinfo'][0]['url'].split('?')[0] for p in pages.values() if 'imageinfo' in p}
    norm = {t.replace('_', ' '): t for t in url}
    for w, t in chunk:
        u = url.get(t) or url.get(t.replace('_', ' '))
        if not u: continue
        f = f'data/humanref/wav/{len(meta):04d}.wav'
        if not os.path.exists(f): get(u, f); time.sleep(5.0)
        meta.append({'w': w, 'file': f, 'title': t, 'license': 'CC BY 4.0', 'speaker': 'Fukujinzuke (Lingua Libre)'})
    json.dump(meta, open('data/humanref/meta.json', 'w'), ensure_ascii=False, indent=0)
print(len(meta), 'files')
