import { Voice, SR } from './synth.js';
import { plan } from './planner.js';
import { DEFAULT_PARAMS, clone } from './params.js';

export function mergeParams(over) {
  const P = clone(DEFAULT_PARAMS);
  const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]); else a[k] = b[k]; } };
  if (over) merge(P, over);
  return P;
}

export function speak(utt, P, opts = {}) {
  const { score, frames } = plan(utt, P);
  const v = new Voice({ seed: opts.seed ?? 1234, k: P.synth || {} });
  const res = v.render(frames, P.frameRate, { diag: opts.diag });
  return { audio: res.audio || res, diag: res.diag, score, frames, sr: SR };
}
