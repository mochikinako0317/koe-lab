// Long-lived JSON-lines server for Python orchestration.
//  {cmd:'ir', areas:[[48]...], velum, n}   -> {irs: base64(Float32 concat)}
//  {cmd:'render', params, items:[{utt, out}], seed} -> {ok, durs}
//  {cmd:'area', params, vowel} -> {area}
import readline from 'readline';
import fs from 'fs';
import { Voice, OVERSAMPLE } from '../src/core/synth.js';
import { speak, mergeParams } from '../src/core/speak.js';
import { encodeWav, normalize } from '../src/core/wav.js';
import { vowelArea } from '../src/core/model.js';

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let req; try { req = JSON.parse(line); } catch (e) { return; }
  let res;
  try {
    if (req.cmd === 'ir') {
      const n = req.n || 4800;
      const all = new Float32Array(n * req.areas.length);
      req.areas.forEach((A, j) => {
        const v = new Voice({ k: req.k || {} });
        v.setAreas(A); v.updateNose(req.velum || 0);
        for (let i = 0; i < n; i++) {
          let s = 0;
          for (let o = 0; o < OVERSAMPLE; o++) s += v.step(i === 0 && o === 0 ? 1 : 0, 0.98, -1, 0, 0, -1, 0);
          all[j * n + i] = s * 0.5;
        }
      });
      res = { irs: Buffer.from(all.buffer).toString('base64') };
    } else if (req.cmd === 'render') {
      const P = mergeParams(req.params);
      const durs = [];
      for (const it of req.items) {
        const { audio, sr } = speak(it.utt, P, { seed: req.seed ?? 1234 });
        normalize(audio, 0.8);
        fs.writeFileSync(it.out, encodeWav(audio, sr));
        durs.push(audio.length / sr);
      }
      res = { ok: true, durs };
    } else if (req.cmd === 'area') {
      const P = mergeParams(req.params);
      const V = P.vowels[req.vowel];
      res = { area: Array.from(vowelArea(V.q, V.lip)) };
    } else if (req.cmd === 'params') {
      res = { params: mergeParams(req.params) };
    } else res = { error: 'unknown cmd' };
  } catch (e) { res = { error: String(e.stack || e) }; }
  process.stdout.write(JSON.stringify(res) + '\n');
});
