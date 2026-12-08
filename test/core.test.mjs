import test from 'node:test';
import assert from 'node:assert';
import { Voice, OVERSAMPLE, SR, N_ORAL } from '../src/core/synth.js';
import { kanaToUtt } from '../src/core/kana.js';
import { speak, mergeParams } from '../src/core/speak.js';

function ir(A, velum = 0, n = 9600) {
  const v = new Voice(); v.setAreas(A); v.updateNose(velum);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let o = 0; o < OVERSAMPLE; o++) s += v.step(i === 0 && o === 0 ? 1 : 0, 0.98, -1, 0, 0, -1, 0); y[i] = s; }
  return y;
}
function peaks(y, fmax = 3000) {
  const out = [];
  let prev = 0, prev2 = 0;
  for (let f = 100; f < fmax; f += 5) {
    let re = 0, im = 0;
    for (let i = 0; i < y.length; i++) { const a = -2 * Math.PI * f * i / SR; re += y[i] * Math.cos(a); im += y[i] * Math.sin(a); }
    const m = Math.hypot(re, im);
    if (prev > prev2 && prev > m) out.push(f - 5);
    prev2 = prev; prev = m;
  }
  return out;
}

test('uniform 17.5 cm closed-open tube resonates near c/4L odd multiples', () => {
  const p = peaks(ir(new Array(N_ORAL).fill(3)));
  // 500/1500/2500 Hz minus a small lip end correction
  assert.ok(Math.abs(p[0] - 480) < 25, `F1 ${p[0]}`);
  assert.ok(Math.abs(p[1] - 1440) < 50, `F2 ${p[1]}`);
  assert.ok(Math.abs(p[2] - 2405) < 70, `F3 ${p[2]}`);
});

test('waveguide is passive: impulse response decays', () => {
  const y = ir(new Array(N_ORAL).fill(3), 0.4, 48000);
  const e = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += y[i] * y[i]; return s; };
  assert.ok(e(40000, 48000) < 1e-6 * e(0, 8000));
});

test('kana frontend: accent mark, devoicing, special morae', () => {
  const u = kanaToUtt('は＼し、がっこう です');
  assert.strictEqual(u.groups.length, 2);
  assert.strictEqual(u.groups[0][0].accent, 1);
  const m = u.groups[1].flatMap((p) => p.moras).map((x) => (x.c || '') + x.v + (x.dv ? '*' : ''));
  assert.deepStrictEqual(m, ['ga', 'cl', 'ko', 'o', 'de', 'su*']);
});

test('voiceless stop closure builds intraoral pressure to lung pressure', () => {
  const P = mergeParams();
  const r = speak(kanaToUtt('あた'), P, { diag: true });
  let mx = 0; for (const p of r.diag.Po) mx = Math.max(mx, p);
  assert.ok(mx > 0.9 * P.glottis.Pl * 980, `Po max ${mx}`);
  assert.ok(r.audio.every(Number.isFinite));
});
