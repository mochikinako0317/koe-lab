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
    return {'groups': groups, 'text': text}

def utt_kana(utt):
    return ' / '.join(' '.join(''.join((m['c'] or '') + m['v'] for m in ph['moras']) + f"[{ph['accent']}]" for ph in g) for g in utt['groups'])

if __name__ == '__main__':
    for t in sys.argv[1:]:
        u = text_to_utt(t); print(utt_kana(u))
