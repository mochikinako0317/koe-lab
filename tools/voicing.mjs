// Voicing through obstruent constrictions: fraction of the constriction interval with vocal-fold vibration.
// node tools/voicing.mjs params.json [expandU...]
import fs from 'fs';
import { speak, mergeParams } from '../src/core/speak.js';
import { kanaToUtt } from '../src/core/kana.js';
const base = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2])) : {};
const Us = process.argv.slice(3).map(Number); if (!Us.length) Us.push(0);
const words = (process.env.WORDS || 'あばあ,あだあ,あがあ,あざあ,あじあ,あぱあ,あたあ,あかあ').split(',');
console.log('word   expandU  constriction_ms  voiced_frac  Po_max(cmH2O)');
for (const w of words) for (const U of Us) {
  const o = JSON.parse(JSON.stringify(base)); o.synth = { ...(o.synth || {}), expandU: U };
  const P = mergeParams(o);
  const r = speak(kanaToUtt(w), P, { diag: true });
  // constriction interval: frames where the oral minimum area < 0.05 cm^2
  const fr = P.frameRate, spf = 48000 / fr;
  let n = 0, nv = 0, po = 0; const vs = [];
  r.frames.forEach((f, i) => {
    let m = 1e9; for (let k = 26; k < 48; k++) m = Math.min(m, f.area[k]);
    if (m >= 0.05) return;
    for (let s = i * spf; s < (i + 1) * spf && s < r.diag.vib.length; s++) { n++; nv += r.diag.vib[s] > 0.05; vs.push(r.diag.vib[s] > 0.05); po = Math.max(po, r.diag.Po[s]); }
  });
  let last = vs.length; while (last > 0 && !vs[last - 1]) last--; let firstOff = vs.indexOf(false); if (firstOff < 0) firstOff = vs.length;
  console.log(`${w}  ${String(U).padStart(5)}  voiced_until_ms ${(firstOff / 48).toFixed(0).padStart(4)}  ${(n / 48).toFixed(0).padStart(8)}  ${(nv / Math.max(1, n)).toFixed(2).padStart(10)}  ${(po / 980).toFixed(1).padStart(10)}`);
}
