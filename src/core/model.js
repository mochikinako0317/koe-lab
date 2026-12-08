// Area-function model (Story-style): neutral tract x exp(modes) for vowels,
// then multiplicative constriction gestures and a lip aperture.
import { N_ORAL, SECTION_CM } from './synth.js';

export const N = N_ORAL;
export const N_LIP = 2;           // last sections controlled by lip aperture
export const K_MODES = 5;
export const X = Float64Array.from({ length: N }, (_, i) => (i + 0.5) * SECTION_CM); // cm from glottis
export const LEN = N * SECTION_CM;
const LARYNX_CM = 2.2;

// neutral area function (cm^2)
export const OMEGA = Float64Array.from(X, (x) => {
  if (x < LARYNX_CM) return 0.6 + 1.4 * (x / LARYNX_CM) ** 1.5;   // epilarynx tube
  return 3.0;
});
// mode weighting: modes act on pharynx + oral cavity, not on the larynx tube
export const MODE_W = Float64Array.from(X, (x) => {
  const t = Math.min(1, Math.max(0, (x - 1.0) / (LARYNX_CM + 1.0 - 1.0)));
  return t * t * (3 - 2 * t);
});
export const PHI = Array.from({ length: K_MODES }, (_, k) =>
  Float64Array.from(X, (x) => Math.cos((k + 1) * Math.PI * x / LEN)));

export function vowelArea(q, lip, out = new Float64Array(N)) {
  for (let i = 0; i < N; i++) {
    let s = 0;
    for (let k = 0; k < K_MODES; k++) s += (q[k] || 0) * PHI[k][i];
    out[i] = Math.min(12, OMEGA[i] * Math.exp(MODE_W[i] * s));
  }
  setLips(out, lip);
  return out;
}

export function setLips(A, lip) {
  for (let i = N - N_LIP; i < N; i++) A[i] = Math.max(0, lip);
  return A;
}

// Constriction gesture: around x (cm) with half-width w (cm) the area is
// pulled toward ac (cm^2). act in 0..1.
export function constrict(A, x, w, ac, act) {
  if (act <= 0) return A;
  for (let i = 0; i < N - N_LIP; i++) {
    const d = Math.abs(X[i] - x) / w;
    if (d >= 1) continue;
    const dd = Math.max(0, (d - 0.3) / 0.7);     // flat top (|d|<0.3) + raised cosine flanks
    const b = 0.5 + 0.5 * Math.cos(Math.PI * dd);
    const target = Math.min(A[i], ac + (A[i] - ac) * (1 - b));
    A[i] = A[i] + act * (target - A[i]);
  }
  return A;
}
