"""Mora-level confusion analysis of evaluation results.

python3 py/confusion.py out/eval/base_dev.json [out/eval/learned_dev.json ...]
Prints per-consonant-class error rates (mora substitutions + deletions on the reference side).
"""
import sys, json, collections

SMALL = set('ゃゅょぁぃぅぇぉ')
ROWS = {
    '': 'あいうえお', 'k': 'かきくけこ', 'g': 'がぎぐげご', 's': 'さすせそ', 'sh': 'し', 'z': 'ざずぜぞ', 'j': 'じぢ',
    't': 'たてと', 'ch': 'ち', 'ts': 'つ', 'd': 'だでど', 'n': 'なにぬねの', 'h': 'はひへほ', 'f': 'ふ',
    'b': 'ばびぶべぼ', 'p': 'ぱぴぷぺぽ', 'm': 'まみむめも', 'y': 'やゆよ', 'r': 'らりるれろ', 'w': 'わを',
    'N': 'ん', 'Q': 'っ',
}
CLS = {ch: c for c, s in ROWS.items() for ch in s}


def moras(s):
    out = []
    for ch in s:
        if ch in SMALL and out: out[-1] += ch
        else: out.append(ch)
    return out


def cls(m):
    c = CLS.get(m[0], '?')
    if len(m) > 1 and m[1] in 'ゃゅょ':
        c = {'k': 'ky', 'g': 'gy', 'n': 'ny', 'h': 'hy', 'b': 'by', 'p': 'py', 'm': 'my', 'r': 'ry'}.get(c, c)
    return c


def align(a, b):
    n, m = len(a), len(b)
    D = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1): D[i][0] = i
    for j in range(m + 1): D[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            D[i][j] = min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1] != b[j - 1]))
    i, j, pairs = n, m, []
    while i > 0 or j > 0:
        if i > 0 and j > 0 and D[i][j] == D[i - 1][j - 1] + (a[i - 1] != b[j - 1]):
            pairs.append((a[i - 1], b[j - 1])); i -= 1; j -= 1
        elif i > 0 and D[i][j] == D[i - 1][j] + 1:
            pairs.append((a[i - 1], None)); i -= 1
        else:
            pairs.append((None, b[j - 1])); j -= 1
    return pairs[::-1]


def analyse(path):
    rows = json.load(open(path))['rows']
    tot, err = collections.Counter(), collections.Counter()
    subs = collections.defaultdict(collections.Counter)
    for r in rows:
        for a, b in align(moras(r['ref']), moras(r['hyp_r'])):
            if a is None: continue
            c = cls(a); tot[c] += 1
            if a != b:
                err[c] += 1; subs[c][b or '∅'] += 1
    return tot, err, subs


if __name__ == '__main__':
    res = [analyse(p) for p in sys.argv[1:]]
    tot = res[0][0]
    print('class  n    ' + '  '.join(p.split('/')[-1][:14].ljust(14) for p in sys.argv[1:]))
    for c, n in tot.most_common():
        line = f'{c:5s} {n:4d}  '
        for t, e, s in res:
            top = ','.join(f'{k}{v}' for k, v in s[c].most_common(3))
            line += f'{e[c] / max(1, t[c]):5.0%} {top:9s}'[:16].ljust(16)
        print(line)
