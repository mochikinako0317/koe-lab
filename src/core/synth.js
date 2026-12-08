// koe-lab synthesis core: a time-domain physical model of the voice.
//
//  - Kelly-Lochbaum pressure-wave waveguide for the oral tract (glottis -> lips)
//    with a side branch for the nasal tract (three-way junction at the velum).
//  - LF-model glottal flow derivative as the voiced source.
//  - Quasi-static aerodynamics: lung pressure -> glottis -> supraglottal cavity
//    (with wall compliance) -> narrowest constriction. Gives intraoral pressure,
//    flow, voicing cessation in closures and bursts on release.
//  - Turbulence noise from Reynolds number at the glottis and the oral
//    constriction (+ an obstacle source at the teeth), injected as pressure
//    dipoles in the waveguide.
//
// Units: cm, s, g, dyn. Areas in cm^2, pressures in dyn/cm^2.
// Pure JS (no deps): runs in Node and in an AudioWorklet.

export const SR = 48000;          // output sample rate
export const OVERSAMPLE = 2;      // waveguide steps per output sample
export const C_SOUND = 35000;     // cm/s
export const SECTION_CM = C_SOUND / (SR * OVERSAMPLE); // ~0.3646 cm
export const N_ORAL = 48;         // ~17.5 cm
export const N_NOSE = 30;         // ~10.9 cm
export const VELUM_IDX = 26;      // junction index (between section 25 and 26), ~9.5 cm from glottis
export const TEETH_IDX = 45;      // section index of the upper incisors
export const WALL_IDX = 10;       // pharyngeal section used for wall radiation
const RHO = 1.14e-3;              // air density g/cm^3
const NU = 0.15;                  // kinematic viscosity cm^2/s
const CMH2O = 980.0;              // dyn/cm^2
const SQ2R = Math.sqrt(2 / RHO);

// Small deterministic PRNG so renders are reproducible.
export function makeRng(seed = 12345) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------- glottis (LF)
// Returns a function phase(0..1) -> normalised flow derivative (Ee = 1).
export function lfShape(Rd) {
  Rd = Math.min(2.7, Math.max(0.5, Rd));
  const Ra = 0.048 * Rd - 0.01;
  const Rk = 0.224 + 0.118 * Rd;
  const Rg = (Rk / 4) * (0.5 + 1.2 * Rk) / (0.11 * Rd - Ra * (0.5 + 1.2 * Rk));
  const Ta = Ra, Tp = 1 / (2 * Rg), Te = Tp + Tp * Rk;
  const eps = 1 / Ta;
  const shift = Math.exp(-eps * (1 - Te));
  const delta = 1 - shift;
  let rhs = (1 / eps) * (shift - 1) + (1 - Te) * shift;
  rhs /= delta;
  const lower = -(Te - Tp) / 2 + rhs;
  const upper = -lower;
  const omega = Math.PI / Tp;
  const s = Math.sin(omega * Te);
  const y = -Math.PI * s * upper / (Tp * 2);
  const z = Math.log(y);
  const alpha = z / (Tp / 2 - Te);
  const E0 = -1 / (s * Math.exp(alpha * Te));
  return { Te, Tp, fn: (t) => (t > Te ? (-Math.exp(-eps * (t - Te)) + shift) / delta
                                      : E0 * Math.exp(alpha * t) * Math.sin(omega * t)) };
}

// ---------------------------------------------------------------- nasal tract shape
export function noseShape(n = N_NOSE) {
  const a = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const d = i / (n - 1);
    // narrow nasopharynx -> wide main cavity -> narrow nostrils
    let A = 0.6 + 2.6 * Math.sin(Math.PI * Math.min(1, d / 0.85)) ** 0.8;
    if (d > 0.85) A = 0.9 + (A - 0.9) * (1 - (d - 0.85) / 0.15);
    a[i] = Math.max(0.5, A);
  }
  return a;
}

// ---------------------------------------------------------------- synthesiser state
export class Voice {
  constructor(opts = {}) {
    this.N = N_ORAL; this.NN = N_NOSE;
    const N = this.N, NN = this.NN;
    this.R = new Float64Array(N); this.L = new Float64Array(N);
    this.outR = new Float64Array(N + 1); this.outL = new Float64Array(N + 1);
    this.refl = new Float64Array(N + 1);
    this.att = new Float64Array(N);
    this.A = new Float64Array(N).fill(3);
    this.nR = new Float64Array(NN); this.nL = new Float64Array(NN);
    this.nOutR = new Float64Array(NN + 1); this.nOutL = new Float64Array(NN + 1);
    this.nRefl = new Float64Array(NN + 1);
    this.nAtt = new Float64Array(NN);
    this.nA = noseShape(NN);
    this.rng = makeRng(opts.seed ?? 12345);
    this.k = Object.assign({
      lossK: 0.0035,       // wall/viscous loss per step ~ lossK/sqrt(A)
      noseLossK: 0.0045,
      lipLowRefl: 0.985,   // low-frequency lip reflection magnitude
      radFc: 0.55,         // radiation cutoff scale (x c / (2 pi r))
      glotRefl: 0.92,
      compliance: 1.0e-3,  // supraglottal wall compliance cm^3/(dyn/cm^2)
      expandU: 0,          // active cavity expansion rate (cm^3/s) at expand=1 (voiced obstruents)
      Ag0: 0.05,           // mean glottal area when phonating, cm^2
      Pth: 2.5 * CMH2O,    // phonation threshold pressure
      Pnom: 8 * CMH2O,
      voiceGain: 1.0,
      aspGain: 0.015,
      fricGain: 0.08,
      teethGain: 0.12,
      Rec: 1600,           // critical Reynolds number
      burstGain: 0.0015,
      jitter: 0.004, shimmer: 0.03,
      wallGain: 0.25,      // radiation through the pharyngeal/cheek walls (voice bar in closures)
      wallFc: 300,
    }, opts.k || {});
    // dynamic state
    this.phase = 0; this.f0Cur = 120; this.lf = lfShape(1.2); this.lfRd = 1.2;
    this.periodAmp = 1; this.periodF0 = 120;
    this.Po = 0; this.lipLP = 0; this.noseLP = 0;
    this.noiseLPa = 0; this.noiseLPf = 0; this.noiseHPf = 0;
    this.prevOut = 0; this.dcX = 0; this.dcY = 0;
    this.lastGlot = 0; this.wallLP = 0; this.wallLP2 = 0;
    this.diag = null; // optional diagnostics arrays
    this.velum = -1; this.lipB = radCoef(this.k.radFc, 3);
    this.updateNose(0);
  }

  setAreas(A) {
    const N = this.N, k = this.k;
    for (let i = 0; i < N; i++) {
      const a = Math.max(1e-6, A[i]);
      this.A[i] = a;
      this.att[i] = 1 - k.lossK / Math.sqrt(Math.max(a, 0.08));
    }
    for (let i = 1; i < N; i++) {
      const a1 = this.A[i - 1], a2 = this.A[i];
      this.refl[i] = (a1 - a2) / (a1 + a2);
    }
    this.lipB = radCoef(this.k.radFc, this.A[N - 1]);
  }

  updateNose(velum) {
    const NN = this.NN, k = this.k;
    velum = Math.max(1e-6, velum);
    if (velum === this.velum) return;
    this.velum = velum;
    for (let i = 0; i < NN; i++) {
      // the first sections taper into the velopharyngeal port
      const base = noseShapeCache[i];
      let a = base;
      if (i < 3) a = Math.min(base, this.velum * (1 + i * 0.8) + 1e-6);
      this.nA[i] = a;
      this.nAtt[i] = 1 - k.noseLossK / Math.sqrt(Math.max(a, 0.08));
    }
    for (let i = 1; i < NN; i++) {
      const a1 = this.nA[i - 1], a2 = this.nA[i];
      this.nRefl[i] = (a1 - a2) / (a1 + a2);
    }
    this.noseB = radCoef(this.k.radFc, this.nA[NN - 1]);
  }

  // One waveguide step. src: glottal input (pressure-wave units).
  // fricIdx/fricP: dipole pressure source at a junction; teethP at TEETH_IDX.
  step(src, glotRefl, fricIdx, fricP, teethP, burstIdx, burstP) {
    const N = this.N, NN = this.NN;
    const R = this.R, L = this.L, rf = this.refl, att = this.att, A = this.A;
    // lip boundary: frequency dependent reflection (one-pole lowpass of incident wave)
    const lipLP = this.lipLP + this.lipB * (R[N - 1] - this.lipLP);
    this.lipLP = lipLP;
    const lipRefl = -this.k.lipLowRefl * lipLP;
    const lipU = A[N - 1] * (R[N - 1] - lipRefl);
    // velum three-way junction (old values)
    const V = VELUM_IDX;
    const nR = this.nR, nL = this.nL, nrf = this.nRefl, natt = this.nAtt;
    const al = A[V - 1], ar = A[V], an = this.nA[0];
    const pj = 2 * (al * R[V - 1] + ar * L[V] + an * nL[0]) / (al + ar + an);
    const noseIn = pj - nL[0];
    const L0 = L[0];
    // fused scatter + propagate, descending; carry = wave entering section i from the right
    let carry = lipRefl;
    for (let i = N - 1; i >= 1; i--) {
      let outR, outL;
      if (i === V) { outR = pj - L[i]; outL = pj - R[i - 1]; }
      else { const w = rf[i] * (R[i - 1] - L[i]); outR = R[i - 1] + w; outL = L[i] + w; }
      if (i === fricIdx) { outR += 0.5 * fricP; outL -= 0.5 * fricP; }
      if (i === burstIdx) { outR += 0.5 * burstP; outL -= 0.5 * burstP; }
      if (i === TEETH_IDX && teethP !== 0) { outR += 0.5 * teethP; outL -= 0.5 * teethP; }
      L[i] = carry * att[i];
      R[i] = outR * att[i];
      carry = outL;
    }
    L[0] = carry * att[0];
    R[0] = (L0 * glotRefl + src) * att[0];
    // nose tract
    const noseLP = this.noseLP + this.noseB * (nR[NN - 1] - this.noseLP);
    this.noseLP = noseLP;
    const noseRefl = -this.k.lipLowRefl * noseLP;
    const noseU = this.nA[NN - 1] * (nR[NN - 1] - noseRefl);
    carry = noseRefl;
    for (let i = NN - 1; i >= 1; i--) {
      const w = nrf[i] * (nR[i - 1] - nL[i]);
      const outL = nL[i] + w;
      nL[i] = carry * natt[i];
      nR[i] = (nR[i - 1] + w) * natt[i];
      carry = outL;
    }
    nL[0] = carry * natt[0];
    nR[0] = noseIn * natt[0];
    return lipU + noseU;
  }

  // Render a parameter track.
  //   frames: array of {area: Float64Array(N) | number[], velum, f0, Rd, voice, abd, Pl,
  //                     fric (scale, default 1), asp (scale, default 1)}
  //   frameRate: frames per second; parameters are linearly interpolated.
  // Interpolate control parameters between two frames (t in 0..1) and update the tube.
  _setBlock(fA, fB, t) {
    const N = this.N;
    const A = this._A || (this._A = new Float64Array(N));
    for (let i = 0; i < N; i++) A[i] = fA.area[i] + t * (fB.area[i] - fA.area[i]);
    this.setAreas(A);
    const c = this.cur || (this.cur = {});
    c.velum = lerp(fA.velum, fB.velum, t);
    this.updateNose(c.velum);
    c.f0 = lerp(fA.f0, fB.f0, t); c.Rd = lerp(fA.Rd, fB.Rd, t);
    c.voice = lerp(fA.voice, fB.voice, t); c.abd = lerp(fA.abd, fB.abd, t);
    c.Pl = lerp(fA.Pl, fB.Pl, t); c.expand = lerp(fA.expand ?? 0, fB.expand ?? 0, t);
    c.fricS = lerp(fA.fric ?? 1, fB.fric ?? 1, t); c.aspS = lerp(fA.asp ?? 1, fB.asp ?? 1, t);
    // constrictions
    let oralMin = 1e9, oralMinIdx = N - 1;
    for (let i = VELUM_IDX; i < N; i++) if (this.A[i] < oralMin) { oralMin = this.A[i]; oralMinIdx = i; }
    let AphMin = 1e9;
    for (let i = 2; i < VELUM_IDX; i++) if (this.A[i] < AphMin) AphMin = this.A[i];
    c.oralMin = oralMin; c.oralMinIdx = oralMinIdx; c.AphMin = AphMin;
    c.Aout = oralMin + (c.velum > 1e-4 ? c.velum : 0);
  }

  // One output sample with the current block parameters.
  _sample(diag, n) {
    const k = this.k, N = this.N, c = this.cur;
    const { velum, f0, Rd, voice, abd, Pl, fricS, aspS, oralMin, oralMinIdx, AphMin, Aout } = c;
    void velum;
    const dt = 1 / SR;
    const sq2r = SQ2R;
    // ---- aerodynamics (quasi-static orifices + compliant cavity)
    const Ag = Math.max(1e-5, k.Ag0 * Math.min(1, voice + 0.0) + abd);
    const AgEff = 1 / Math.sqrt(1 / (Ag * Ag) + 1 / (AphMin * AphMin));
    const Aout2 = Aout > 1e-5 ? Aout : 0;
    const PoSS = Pl * AgEff * AgEff / (AgEff * AgEff + Aout2 * Aout2);
    const dP1 = Math.max(Pl - this.Po, 1), dP2 = Math.max(this.Po, 1);
    const g1 = AgEff * sq2r / (2 * Math.sqrt(dP1)), g2 = Aout2 * sq2r / (2 * Math.sqrt(dP2));
    const tau = k.compliance / (g1 + g2 + 1e-9);
    const PoPrev = this.Po;
    this.Po += (PoSS - this.Po) * (1 - Math.exp(-dt / tau));
    const PoRel = this.Po;
    // active enlargement of the cavity (pharynx/cheeks) drains volume -> keeps Po below Pl so voicing survives
    if (c.expand > 0 && k.expandU > 0) this.Po = Math.max(0, this.Po - c.expand * k.expandU * dt / k.compliance);
    const dPg = Math.max(0, Pl - this.Po);
    const Ug = AgEff * sq2r * Math.sqrt(dPg);
    const Uc = Aout2 * sq2r * Math.sqrt(Math.max(0, this.Po));
    const UcOral = Aout2 > 0 ? Uc * oralMin / Aout2 : 0;
    // ---- voicing
    let vib = 0;
    if (voice > 0 && dPg > k.Pth) {
      vib = voice * Math.min(1, (dPg - k.Pth) / (k.Pnom - k.Pth)) ** 0.6;
      vib *= 1 - smooth(abd, 0.06, 0.18);
    }
    this.phase += this.periodF0 / SR;
    if (this.phase >= 1) {
      this.phase -= 1;
      this.periodF0 = f0 * (1 + k.jitter * (this.rng() * 2 - 1));
      this.periodAmp = 1 + k.shimmer * (this.rng() * 2 - 1);
      if (Math.abs(Rd - this.lfRd) > 0.02) { this.lf = lfShape(Rd); this.lfRd = Rd; }
    }
    const g = this.lf.fn(this.phase) * vib * this.periodAmp * k.voiceGain;
    const openPhase = this.phase < this.lf.Te ? 1 : 0.3;
    // ---- turbulence noise: glottal aspiration
    const ReG = (Ug / Ag) * Math.sqrt(Ag) / NU;
    let asp = 0;
    if (ReG > k.Rec) {
      const e = (ReG * ReG - k.Rec * k.Rec) * 1e-8;
      this.noiseLPa += 0.5 * ((this.rng() * 2 - 1) - this.noiseLPa);
      asp = this.noiseLPa * e * k.aspGain * aspS * (vib > 0.05 ? 0.4 + 0.6 * openPhase : 1);
    }
    // supraglottal frication
    let fricP = 0, teethP = 0, fricIdx = -1;
    if (oralMin < 0.6 && UcOral > 0) {
      const v = UcOral / Math.max(oralMin, 1e-4);
      const Re = v * Math.sqrt(oralMin) / NU;
      if (Re > k.Rec) {
        const e = (Re * Re - k.Rec * k.Rec) * 1e-8;
        // band-limited noise (~ 600 Hz .. 10 kHz)
        const w = (this.rng() * 2 - 1);
        this.noiseLPf += 0.6 * (w - this.noiseLPf);
        this.noiseHPf += 0.08 * (this.noiseLPf - this.noiseHPf);
        const nz = (this.noiseLPf - this.noiseHPf) * e * fricS * (vib > 0.05 ? 0.5 + 0.5 * openPhase : 1);
        fricIdx = Math.min(N - 1, oralMinIdx + 1);
        fricP = nz * k.fricGain;
        const d = TEETH_IDX - oralMinIdx;
        if (d >= 1 && d <= 7) teethP = nz * k.teethGain * (1 - (d - 1) / 7);
      }
    }
    // release transient: pressure drop when a closure opens
    let burstP = 0, burstIdx = -1;
    const dPo = PoRel - PoPrev;
    if (dPo < 0 && oralMin < 0.5) { burstP = -dPo * k.burstGain; burstIdx = Math.min(N - 1, oralMinIdx + 1); }
    // ---- waveguide (2 steps per sample)
    const src = g * 0.2 + asp;
    const gr = k.glotRefl - 0.25 * Math.min(1, abd / 0.25) - (vib > 0 ? 0.08 * openPhase * vib : 0);
    let y = 0;
    for (let s = 0; s < OVERSAMPLE; s++) {
      y += this.step(src, gr, fricIdx, fricP, teethP, burstIdx, burstP);
    }
    y *= 0.5;
    // wall radiation: low-passed acoustic pressure in the pharynx, radiated through soft tissue
    {
      const pw = this.R[WALL_IDX] + this.L[WALL_IDX];
      const bw = 1 - Math.exp(-2 * Math.PI * k.wallFc / SR);
      this.wallLP += bw * (pw - this.wallLP);
      this.wallLP2 += bw * (this.wallLP - this.wallLP2);
      y += k.wallGain * this.wallLP2;
    }
    // gentle DC block
    const hp = y - this.dcX + 0.995 * this.dcY; this.dcX = y; this.dcY = hp;
    if (diag) { diag.Po[n] = this.Po; diag.Ug[n] = Ug; diag.fric[n] = fricP; diag.vib[n] = vib; }
    this.lastVib = vib;
    return hp;
  }

  // Render a parameter track.
  //   frames: array of {area: Float64Array(N) | number[], velum, f0, Rd, voice, abd, Pl,
  //                     fric (scale, default 1), asp (scale, default 1)}
  //   frameRate: frames per second; parameters are linearly interpolated.
  render(frames, frameRate, opts = {}) {
    const spf = SR / frameRate;
    const total = Math.floor((frames.length - 1) * spf);
    const out = new Float32Array(total);
    const diag = opts.diag ? { Po: new Float32Array(total), Ug: new Float32Array(total),
      fric: new Float32Array(total), vib: new Float32Array(total) } : null;
    const block = 16; // re-evaluate areas every 16 samples
    for (let n = 0; n < total; n++) {
      if (n % block === 0) {
        const fpos = n / spf;
        const fr = Math.min(frames.length - 2, Math.floor(fpos));
        this._setBlock(frames[fr], frames[fr + 1], fpos - fr);
      }
      out[n] = this._sample(diag, n);
    }
    return diag ? { audio: out, diag } : out;
  }

  // Real-time streaming: fill `out` while moving from frame fA to fB.
  stream(out, fA, fB) {
    const len = out.length;
    for (let n = 0; n < len; n++) {
      if (n % 16 === 0) this._setBlock(fA, fB, n / len);
      out[n] = this._sample(null, n);
    }
  }
}

const noseShapeCache = noseShape(N_NOSE);
function radCoef(radFc, area) {
  const r = Math.sqrt(area / Math.PI);
  const fc = radFc * C_SOUND / (2 * Math.PI * Math.max(r, 0.05));
  return 1 - Math.exp(-2 * Math.PI * Math.min(fc, 20000) / (SR * OVERSAMPLE));
}
function lerp(a, b, t) { return a + (b - a) * t; }
function smooth(x, a, b) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

export const CONST = { RHO, NU, CMH2O };
