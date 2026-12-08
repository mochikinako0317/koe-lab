"""Text -> utterance JSON (breath groups / accent phrases / moras) via OpenJTalk full-context labels."""
import re, json, sys
import pyopenjtalk

VOW = set('aiueo')

def text_to_utt(text):
    labels = pyopenjtalk.extract_fullcontext(text)
    groups, group, phrase = [], [], None
    pend_c = None
    for lab in labels:
        p3 = re.search(r'-(.+?)\+', lab).group(1)
        if p3 == 'sil':
            continue
        if p3 == 'pau':
            if phrase: group.append(phrase); phrase = None
            if group: groups.append(group); group = []
            pend_c = None
            continue
        a = re.search(r'/A:([\-\d]+)\+(\d+)\+(\d+)', lab)
        f = re.search(r'/F:(\d+)_(\d+)', lab)
        a2 = int(a.group(2)); acc = int(f.group(2))
        if p3.lower() in VOW or p3 in ('N', 'cl'):
            if a2 == 1 and (phrase is None or phrase['moras']):
                if phrase: group.append(phrase)
                phrase = {'moras': [], 'accent': acc}
            if p3 in ('N', 'cl'):
                m = {'c': None, 'v': p3}
            else:
                m = {'c': pend_c, 'v': p3.lower(), 'dv': p3.isupper()}
            phrase['moras'].append(m); pend_c = None
        else:
            pend_c = p3
    if phrase: group.append(phrase)
    if group: groups.append(group)
    devoice(groups)
    return {'groups': groups, 'text': text}

VOICELESS = {'k', 'ky', 's', 'sh', 't', 'ch', 'ts', 'h', 'hy', 'f', 'p', 'py', 'ty'}
def devoice(groups):
    """Same rule as src/core/kana.js: i/u between voiceless consonants; final 'su'."""
    for g in groups:
        flat = [m for ph in g for m in ph['moras']]
        for k, m in enumerate(flat):
            m['dv'] = False
            if m['v'] not in ('i', 'u') or not m['c'] or m['c'] not in VOICELESS: continue
            nx = flat[k + 1] if k + 1 < len(flat) else None
            if nx and nx['c'] and nx['c'] in VOICELESS: m['dv'] = True
            elif nx is None and m['c'] == 's' and m['v'] == 'u': m['dv'] = True
            if k > 0 and flat[k - 1]['dv']: m['dv'] = False

# --- reading normalisation shared by data prep and evaluation (ー expanded, おう->おお, えい->ええ)
ROW = {}
for v, row in zip('aiueo', ['あかがさざただなはばぱまやらわゃぁ', 'いきぎしじちぢにひびぴみりぃ', 'うくぐすずつづぬふぶぷむゆるゅぅ', 'えけげせぜてでねへべぺめれぇ', 'おこごそぞとどのほぼぽもよろをょぉ']):
    for ch in row: ROW[ch] = v
VK = dict(zip('aiueo', 'あいうえお'))
def norm_reading(s):
    out = []; conv = False
    for ch in s:
        prev = ROW.get(out[-1]) if out else None
        c2 = False
        if ch == 'ー' and prev: ch = VK[prev]
        elif ch == 'う' and prev == 'o' and not conv: ch = 'お'; c2 = True
        elif ch == 'い' and prev == 'e' and not conv: ch = 'え'; c2 = True
        out.append(ch); conv = c2
    return ''.join(out)

def utt_kana(utt):
    return ' / '.join(' '.join(''.join((m['c'] or '') + m['v'] for m in ph['moras']) + f"[{ph['accent']}]" for ph in g) for g in utt['groups'])

if __name__ == '__main__':
    for t in sys.argv[1:]:
        u = text_to_utt(t); print(utt_kana(u))
