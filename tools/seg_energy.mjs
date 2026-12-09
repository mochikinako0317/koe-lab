// Energy of the consonant interval in a-C-a, relative to the following vowel (dB). node tools/seg_energy.mjs p1.json p2.json ...
import fs from 'fs';
import { speak, mergeParams } from '../src/core/speak.js';
import { kanaToUtt } from '../src/core/kana.js';
const C = { k: 'か', g: 'が', s: 'さ', sh: 'しゃ', t: 'た', d: 'だ', n: 'な', h: 'は', m: 'ま', r: 'ら', ch: 'ちゃ', ts: 'つ', z: 'ざ', j: 'じゃ', b: 'ば', p: 'ぱ', y: 'や', w: 'わ', f: 'ふ', N: 'ん' };
const files = process.argv.slice(2);
const rows = {};
for (const f of files) {
  const P = mergeParams(f === '-' ? {} : JSON.parse(fs.readFileSync(f)));
  for (const [c, kana] of Object.entries(C)) {
    const w = c === 'N' ? 'あんあ' : 'あ' + kana + (kana.length > 1 || kana === 'つ' || kana === 'ふ' ? '' : '');
    const r = speak(kanaToUtt(c === 'N' ? 'あん' : 'あ' + kana), P);
    const sp = r.score.moraSpans, m = sp[1];
    const seg = (t0, t1) => { let e = 0, n = 0; for (let i = Math.round(t0 * 48000); i < Math.round(t1 * 48000) && i < r.audio.length; i++) { e += r.audio[i] ** 2; n++; } return e / Math.max(1, n); };
    const cons = c === 'N' ? seg(m.t0, m.t1) : seg(m.t0, m.t0 + 0.05);
    const vow = seg(sp[0].t0 + 0.03, sp[0].t1 - 0.02);
    (rows[c] ||= []).push((10 * Math.log10(cons / vow)).toFixed(1));
  }
}
console.log('cons ' + files.map((f) => f.split('/').pop().replace('.json', '').padStart(10)).join(''));
for (const [c, v] of Object.entries(rows)) console.log(c.padEnd(5) + v.map((x) => x.padStart(10)).join(''));
