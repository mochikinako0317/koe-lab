// Kana text -> utterance (breath groups / accent phrases / moras) for the browser.
//
// Notation:
//   ・ hiragana or katakana
//   ・ space = accent-phrase boundary, 、。,. = pause (new breath group)
//   ・ accent nucleus: put ＼ or ' or ’ right after the mora where the pitch falls
//     (no mark = flat / heiban)
//   e.g. "は＼し" (箸), "はし＼" (橋), "はし" (端), "こんにちは、せ＼かい"

const BASE = {
  'あ': [null, 'a'], 'い': [null, 'i'], 'う': [null, 'u'], 'え': [null, 'e'], 'お': [null, 'o'],
  'か': ['k', 'a'], 'き': ['k', 'i'], 'く': ['k', 'u'], 'け': ['k', 'e'], 'こ': ['k', 'o'],
  'が': ['g', 'a'], 'ぎ': ['g', 'i'], 'ぐ': ['g', 'u'], 'げ': ['g', 'e'], 'ご': ['g', 'o'],
  'さ': ['s', 'a'], 'し': ['sh', 'i'], 'す': ['s', 'u'], 'せ': ['s', 'e'], 'そ': ['s', 'o'],
  'ざ': ['z', 'a'], 'じ': ['j', 'i'], 'ず': ['z', 'u'], 'ぜ': ['z', 'e'], 'ぞ': ['z', 'o'],
  'た': ['t', 'a'], 'ち': ['ch', 'i'], 'つ': ['ts', 'u'], 'て': ['t', 'e'], 'と': ['t', 'o'],
  'だ': ['d', 'a'], 'ぢ': ['j', 'i'], 'づ': ['z', 'u'], 'で': ['d', 'e'], 'ど': ['d', 'o'],
  'な': ['n', 'a'], 'に': ['n', 'i'], 'ぬ': ['n', 'u'], 'ね': ['n', 'e'], 'の': ['n', 'o'],
  'は': ['h', 'a'], 'ひ': ['h', 'i'], 'ふ': ['f', 'u'], 'へ': ['h', 'e'], 'ほ': ['h', 'o'],
  'ば': ['b', 'a'], 'び': ['b', 'i'], 'ぶ': ['b', 'u'], 'べ': ['b', 'e'], 'ぼ': ['b', 'o'],
  'ぱ': ['p', 'a'], 'ぴ': ['p', 'i'], 'ぷ': ['p', 'u'], 'ぺ': ['p', 'e'], 'ぽ': ['p', 'o'],
  'ま': ['m', 'a'], 'み': ['m', 'i'], 'む': ['m', 'u'], 'め': ['m', 'e'], 'も': ['m', 'o'],
  'や': ['y', 'a'], 'ゆ': ['y', 'u'], 'よ': ['y', 'o'],
  'ら': ['r', 'a'], 'り': ['r', 'i'], 'る': ['r', 'u'], 'れ': ['r', 'e'], 'ろ': ['r', 'o'],
  'わ': ['w', 'a'], 'を': [null, 'o'], 'ゔ': ['v', 'u'],
};
// two-kana combinations
const COMBO = {
  'きゃ': ['ky', 'a'], 'きゅ': ['ky', 'u'], 'きょ': ['ky', 'o'], 'きぇ': ['ky', 'e'],
  'ぎゃ': ['gy', 'a'], 'ぎゅ': ['gy', 'u'], 'ぎょ': ['gy', 'o'],
  'しゃ': ['sh', 'a'], 'しゅ': ['sh', 'u'], 'しょ': ['sh', 'o'], 'しぇ': ['sh', 'e'],
  'じゃ': ['j', 'a'], 'じゅ': ['j', 'u'], 'じょ': ['j', 'o'], 'じぇ': ['j', 'e'],
  'ちゃ': ['ch', 'a'], 'ちゅ': ['ch', 'u'], 'ちょ': ['ch', 'o'], 'ちぇ': ['ch', 'e'],
  'ぢゃ': ['j', 'a'], 'ぢゅ': ['j', 'u'], 'ぢょ': ['j', 'o'],
  'にゃ': ['ny', 'a'], 'にゅ': ['ny', 'u'], 'にょ': ['ny', 'o'],
  'ひゃ': ['hy', 'a'], 'ひゅ': ['hy', 'u'], 'ひょ': ['hy', 'o'],
  'びゃ': ['by', 'a'], 'びゅ': ['by', 'u'], 'びょ': ['by', 'o'],
  'ぴゃ': ['py', 'a'], 'ぴゅ': ['py', 'u'], 'ぴょ': ['py', 'o'],
  'みゃ': ['my', 'a'], 'みゅ': ['my', 'u'], 'みょ': ['my', 'o'],
  'りゃ': ['ry', 'a'], 'りゅ': ['ry', 'u'], 'りょ': ['ry', 'o'],
  'ふぁ': ['f', 'a'], 'ふぃ': ['f', 'i'], 'ふぇ': ['f', 'e'], 'ふぉ': ['f', 'o'],
  'てぃ': ['t', 'i'], 'でぃ': ['d', 'i'], 'とぅ': ['t', 'u'], 'どぅ': ['d', 'u'],
  'でゅ': ['dy', 'u'], 'てゅ': ['ty', 'u'],
  'うぃ': ['w', 'i'], 'うぇ': ['w', 'e'], 'うぉ': ['w', 'o'],
  'つぁ': ['ts', 'a'], 'つぃ': ['ts', 'i'], 'つぇ': ['ts', 'e'], 'つぉ': ['ts', 'o'],
  'ゔぁ': ['v', 'a'], 'ゔぃ': ['v', 'i'], 'ゔぇ': ['v', 'e'], 'ゔぉ': ['v', 'o'],
  'いぇ': ['y', 'e'],
};
const SMALL = { 'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o', 'ゃ': 'a', 'ゅ': 'u', 'ょ': 'o', 'ゎ': 'a' };
const VOICELESS = new Set(['k', 'ky', 's', 'sh', 't', 'ch', 'ts', 'h', 'hy', 'f', 'p', 'py', 'ty']);
const ACCENT_MARKS = new Set(['＼', '\\', "'", '’', 'ꜜ']);
const PAUSES = new Set(['、', '。', ',', '.', '，', '．', '！', '？', '!', '?', '\n']);

export function toHira(s) {
  return s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

// parse one accent phrase (string without spaces/pauses)
function parsePhrase(str) {
  const moras = [];
  let accent = 0;
  let i = 0;
  while (i < str.length) {
    const ch = str[i];
    if (ACCENT_MARKS.has(ch)) { accent = moras.length; i++; continue; }
    const two = str.slice(i, i + 2);
    if (COMBO[two]) { const [c, v] = COMBO[two]; moras.push({ c, v }); i += 2; continue; }
    if (ch === 'ん') { moras.push({ c: null, v: 'N' }); i++; continue; }
    if (ch === 'っ') { moras.push({ c: null, v: 'cl' }); i++; continue; }
    if (ch === 'ー' || ch === '〜') {
      const last = [...moras].reverse().find((m) => 'aiueo'.includes(m.v));
      if (last) moras.push({ c: null, v: last.v });
      i++; continue;
    }
    if (BASE[ch]) {
      let [c, v] = BASE[ch];
      // long vowels as pronounced: おう -> おお, えい -> ええ
      const prev = moras[moras.length - 1];
      let lv = false;
      if (c === null && prev && !prev.lv && ((v === 'u' && prev.v === 'o') || (v === 'i' && prev.v === 'e'))) { v = prev.v; lv = true; }
      moras.push(lv ? { c, v, lv } : { c, v }); i++; continue;
    }
    if (SMALL[ch]) { moras.push({ c: null, v: SMALL[ch] }); i++; continue; }
    i++; // ignore anything else
  }
  return { moras, accent };
}

// high-vowel devoicing between voiceless consonants (and phrase-finally after one)
function devoice(groups) {
  for (const g of groups) {
    const flat = g.flatMap((p) => p.moras);
    flat.forEach((m, k) => {
      m.dv = false;
      if (!(m.v === 'i' || m.v === 'u') || !m.c || !VOICELESS.has(m.c)) return;
      const nx = flat[k + 1];
      if (nx && nx.c && VOICELESS.has(nx.c)) m.dv = true;
      else if (!nx && m.c === 's' && m.v === 'u') m.dv = true; // 〜です, 〜ます
      if (k > 0 && flat[k - 1].dv) m.dv = false; // avoid consecutive devoicing
    });
  }
  return groups;
}

export function kanaToUtt(text) {
  const t = toHira(text.normalize('NFKC').replace(/ｰ/g, 'ー'));
  const groups = [];
  let cur = [];
  let buf = '';
  const flushPhrase = () => {
    if (buf) { const p = parsePhrase(buf); if (p.moras.length) cur.push(p); buf = ''; }
  };
  for (const ch of t) {
    if (PAUSES.has(ch)) { flushPhrase(); if (cur.length) groups.push(cur); cur = []; }
    else if (ch === ' ' || ch === '　' || ch === '/' || ch === '／') flushPhrase();
    else buf += ch;
  }
  flushPhrase(); if (cur.length) groups.push(cur);
  return { groups: devoice(groups), text };
}
