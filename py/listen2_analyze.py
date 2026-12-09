"""Analyse listening test 2 (paired naturalness preference: base r4 vs variant).

Input: a folder of results sent back by listeners: *.json ("JSONでダウンロード") or *.txt (copied text).
python3 py/listen2_analyze.py data/listen2_results/
Per variant: how often the variant was chosen as more human-like, pooled over listeners, with an exact
two-sided binomial test against 50% and the per-listener counts.
"""
import sys, os, re, json, collections
from scipy.stats import binomtest

man = json.load(open('web/listen2/manifest.json'))
LABEL2V = {v['label']: k for k, v in man['variants'].items()}

def load(src):
    out = []
    for f in sorted(os.listdir(src)):
        fp = os.path.join(src, f)
        if f.endswith('.json'):
            d = json.load(open(fp)); out.append((f, [(it['variant'], it['pick'] == 'variant') for it in d['items']]))
        elif f.endswith('.txt'):
            picks, v = [], None
            for line in open(fp, encoding='utf-8'):
                line = line.strip()
                m = re.fullmatch(r'\[(.+)\]', line)
                if m: v = LABEL2V.get(m.group(1)); continue
                m = re.fullmatch(r'(.+?) → (手を加えた声|もとの声)', line)
                if m and v: picks.append((v, m.group(2) == '手を加えた声'))
            out.append((f, picks))
    return out

if __name__ == '__main__':
    L = load(sys.argv[1])
    print(f'listeners {len(L)}')
    tot = collections.defaultdict(lambda: [0, 0]); per = collections.defaultdict(list)
    for f, picks in L:
        c = collections.defaultdict(lambda: [0, 0])
        for v, y in picks: c[v][0] += y; c[v][1] += 1; tot[v][0] += y; tot[v][1] += 1
        for v in man['variants']: per[v].append(f'{c[v][0]}/{c[v][1]}')
    print('variant    label                       chose_variant   rate    p(two-sided)  per listener')
    for v, meta in man['variants'].items():
        k, n = tot[v]
        p = binomtest(k, n, 0.5).pvalue if n else float('nan')
        print(f'{v:10s} {meta["label"]:<22s} {k:5d}/{n:<5d}   {k / max(1, n):5.2f}   {p:8.3f}      {" ".join(per[v])}')
