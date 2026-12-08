// Impulse response of a static tract: node tools/impulse.mjs <areasJSON|uniform> <velum> <out.f32>
import { Voice, N_ORAL, SR, OVERSAMPLE } from '../src/core/synth.js';
import fs from 'fs';
const spec = process.argv[2] || 'uniform';
const velum = parseFloat(process.argv[3] || '0');
const out = process.argv[4] || 'out/ir.f32';
let A = spec === 'uniform' ? new Array(N_ORAL).fill(3) : JSON.parse(fs.readFileSync(spec, 'utf8'));
const v = new Voice();
v.setAreas(A); v.updateNose(velum);
const n = Math.floor(SR * 0.5);
const y = new Float32Array(n);
for (let i = 0; i < n; i++) {
  let s = 0;
  for (let o = 0; o < OVERSAMPLE; o++) s += v.step(i === 0 && o === 0 ? 1 : 0, 0.98, -1, 0, 0, -1, 0);
  y[i] = s * 0.5;
}
fs.writeFileSync(out, Buffer.from(y.buffer));
console.log('wrote', out);
