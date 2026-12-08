// Streaming wrapper around Voice for real-time use (AudioWorklet or ScriptProcessor).
import { Voice, N_ORAL } from './synth.js';

export class LiveTube {
  constructor(k = {}) {
    this.v = new Voice({ k });
    const area = new Float64Array(N_ORAL).fill(3);
    const mk = () => ({ area: Float64Array.from(area), velum: 0, f0: 110, Rd: 1.3, voice: 1, abd: 0, Pl: 0 });
    this.target = mk(); this.cur = mk(); this.next = mk();
    this.peak = 1e-3;
  }
  set(d) {
    if (d.area) this.target.area.set(d.area);
    for (const key of ['velum', 'f0', 'Rd', 'voice', 'abd', 'Pl']) if (d[key] !== undefined) this.target[key] = d[key];
  }
  // fill `out` (any length); parameters glide toward the target (~20 ms per 128 samples)
  process(out) {
    for (let o = 0; o < out.length; o += 128) {
      const seg = out.subarray(o, Math.min(out.length, o + 128));
      const a = 0.12 * seg.length / 128;
      const c = this.cur, n = this.next, t = this.target;
      for (let i = 0; i < N_ORAL; i++) n.area[i] = c.area[i] + a * (t.area[i] - c.area[i]);
      for (const key of ['velum', 'f0', 'Rd', 'voice', 'abd']) n[key] = c[key] + a * (t[key] - c[key]);
      n.Pl = c.Pl + 0.05 * (t.Pl - c.Pl);
      this.v.stream(seg, c, n);
      this.cur = n; this.next = c;
    }
    let m = 0; for (let i = 0; i < out.length; i++) m = Math.max(m, Math.abs(out[i]));
    this.peak = Math.max(m, this.peak * Math.pow(0.995, out.length / 128), 1e-4);
    const g = 0.5 / this.peak;
    for (let i = 0; i < out.length; i++) out[i] *= g;
  }
  status() { return { Po: this.v.Po, vib: this.v.lastVib || 0 }; }
}
