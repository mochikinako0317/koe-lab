// Phonetic planner: mora sequence -> gestural score -> per-frame synthesiser parameters.
//
// utterance = { groups: [ [ {moras:[{c, v, dv}], accent}, ... ], ... ] }
//   groups are breath groups (separated by pauses), each holds accent phrases.
//   mora: c = consonant symbol or null, v = 'a'|'i'|'u'|'e'|'o'|'N'|'cl', dv = devoiced vowel.
import { vowelArea, constrict, setLips, N, N_LIP } from './model.js';
import { PALATALIZED } from './params.js';
import { articulate, areaFromState, applyGestures, GEO_KEYS } from './geo.js';

const CMH2O = 980;
const PAUSE = 0.28, LEAD_IN = 0.12, TAIL = 0.22;
const ALVEOLAR = new Set(['t', 'd', 'n', 'ts', 'ch', 'r', 'z', 'j', 's', 'sh']);

function consSpec(P, c) {
  if (!c) return null;
  if (P.cons[c]) return { sym: c, S: P.cons[c], pal: !!P.cons[c].pal };
  const base = PALATALIZED[c];
  if (base && P.cons[base]) return { sym: c, S: P.cons[base], pal: true };
  throw new Error('unknown consonant ' + c);
}
function xFor(S, v) {
  if (typeof S.x === 'number') return S.x;
  return S.x[v] ?? S.x.a;
}

export function buildScore(utt, P) {
  const r = 1 / (P.rate || 1);
  const mora = P.mora * r;
  const body = [];      // [t, vowel]
  const gest = [];      // {kind:'con'|'lip', x, w, ac, on, off, tgt, omega}
  const velum = [];     // [on, off, value]
  const unvoiced = [];  // [on, off]
  const expand = [];    // [on, off, 1] voiced obstruent intervals (active cavity expansion)
  const abd = [];       // [on, off, value]
  const breath = [];    // [on, off]
  const moraSpans = []; // {t0, t1, label, group, phrase, idx}
  const accents = [];   // {T1, T2}
  const phrasesCmd = [];// {T0}
  let t = LEAD_IN;
  let lastV = 'a';
  const om = P.tiers;
  utt.groups.forEach((group, gi) => {
    const gStart = t;
    phrasesCmd.push({ T0: gStart - 0.18 });
    unvoiced.push([gStart - 0.3, gStart, 'pre']);
    let gemExtra = 0;
    const flat = [];
    group.forEach((ph, pi) => ph.moras.forEach((m, mi) => flat.push({ m, pi, mi, ph })));
    const startTimes = [], endTimes = [];
    // initial vowel target
    const firstV = flat.find((f) => 'aiueo'.includes(f.m.v));
    if (firstV) body.push([t - 0.1, firstV.m.v]);
    flat.forEach((f, k) => {
      const m = f.m;
      const isFinal = k === flat.length - 1;
      const next = flat[k + 1]?.m;
      const mStart = t;
      if (m.v === 'cl') {
        // geminate: lengthen the following consonant's closure, start it now
        gemExtra = P.cl.extra * mora;
        startTimes.push(t); endTimes.push(t + gemExtra);
        moraSpans.push({ t0: t, t1: t + gemExtra, label: 'っ', group: gi, phrase: f.pi, idx: f.mi });
        // keep time: the next consonant starts here and is longer
        return;
      }
      if (m.v === 'N') {
        const d = P.N.dur * r * (isFinal ? P.finalLengthen : 1);
        velum.push([t - 0.02, t + d, P.N.velum]);
        const nc = next?.c ? (consSpec(P, next.c)) : null;
        const nv = next?.v && 'aiueo'.includes(next.v) ? next.v : lastV;
        if (nc && (nc.S.art === 'lips') && ['stop', 'nasal'].includes(nc.S.type)) {
          gest.push({ kind: 'lip', ac: 0, on: t, off: t + d + 0.01, tgt: 1.3, omega: om.lips });
        } else if (nc && ALVEOLAR.has(nc.sym) && !['s', 'sh'].includes(nc.sym)) {
          gest.push({ kind: 'con', x: 15.6, w: 0.9, ac: 0, on: t, off: t + d + 0.01, tgt: 1.3, omega: om.tip });
        } else if (nc && (nc.sym === 'k' || nc.sym === 'g' || nc.sym === 'ky' || nc.sym === 'gy')) {
          gest.push({ kind: 'con', x: xFor(nc.S, nv), w: nc.S.w, ac: 0, on: t, off: t + d + 0.01, tgt: 1.3, omega: om.tip });
        } else {
          const ac = isFinal ? P.N.uvAcFinal : P.N.uvAcMid;
          gest.push({ kind: 'con', x: P.N.uvX, w: P.N.uvW, ac, on: t, off: t + d + (isFinal ? 0.5 : 0), tgt: isFinal ? 1.3 : 1.0, omega: om.tip });
        }
        startTimes.push(t); endTimes.push(t + d);
        moraSpans.push({ t0: t, t1: t + d, label: 'ん', group: gi, phrase: f.pi, idx: f.mi });
        t += d;
        return;
      }
      const v = m.v;
      const cs = consSpec(P, m.c);
      let cDur = 0;
      if (cs) {
        const S = cs.S;
        const c0 = t - gemExtra * 0; // consonant starts now (geminate already counted below)
        let dur = S.dur * r + gemExtra;
        const tEnd = () => c0 + cDur;
        // geo model: a palatalized consonant is made at the place it has before i (k' = k before i)
        const xv = cs.pal && P.model === 'geo' ? 'i' : v;
        if (cs.pal) { body.push([c0 - 0.03, 'i']); }
        else body.push([c0 - 0.03, v]);
        const lipG = (ac, on, off, tgt) => gest.push({ kind: 'lip', ac, on, off, tgt, omega: om.lips });
        const conG = (x, w, ac, on, off, tgt, omega = om.tip) => gest.push({ kind: 'con', x, w, ac, on, off, tgt, omega });
        switch (S.type) {
          case 'stop': {
            if (S.art === 'lips') lipG(0, c0, c0 + dur, 1.3);
            else conG(xFor(S, xv), S.w, 0, c0, c0 + dur, 1.3);
            cDur = dur;
            if (!S.voiced) {
              const vot = (S.vot || 0) * r;
              unvoiced.push([c0, c0 + dur + vot * 0.85]);
              abd.push([c0 + 0.2 * dur, c0 + dur + vot * 0.5, S.abd]);
              cDur = dur + vot;
            } else expand.push([c0, c0 + dur, 1]);
            break;
          }
          case 'fric': {
            if (S.art === 'lips') lipG(S.ac, c0, c0 + dur, 1.0);
            else { conG(xFor(S, xv), S.w, S.ac, c0, c0 + dur, 1.0); gest[gest.length - 1].groove = true; }
            if (S.lip) lipG(S.lip, c0, c0 + dur, 1.0);
            if (!S.voiced) { unvoiced.push([c0, c0 + dur]); abd.push([c0, c0 + dur * 0.85, S.abd]); }
            else { abd.push([c0, c0 + dur, S.abd || 0]); expand.push([c0, c0 + dur, 1]); }
            cDur = dur;
            break;
          }
          case 'affr': {
            const fd = S.fdur * r;
            conG(xFor(S, xv), S.w, 0, c0, c0 + dur, 1.3);
            conG(xFor(S, xv), S.w, S.ac, c0 + dur - 0.01, c0 + dur + fd, 1.0);
            gest[gest.length - 1].groove = gest[gest.length - 2].groove = true;   // sibilant channel (geo model only)
            if (S.lip) lipG(S.lip, c0, c0 + dur + fd, 1.0);
            if (!S.voiced) { unvoiced.push([c0, c0 + dur + fd]); abd.push([c0 + 0.3 * dur, c0 + dur + fd * 0.85, S.abd]); }
            else { abd.push([c0 + dur, c0 + dur + fd, S.abd || 0]); expand.push([c0, c0 + dur + fd, 1]); }
            cDur = dur + fd;
            break;
          }
          case 'nasal': {
            if (S.art === 'lips') lipG(0, c0, c0 + dur, 1.3);
            else conG(xFor(S, xv), S.w, 0, c0, c0 + dur, 1.3);
            velum.push([c0 - 0.03, c0 + dur - 0.005, S.velum]);
            cDur = dur;
            break;
          }
          case 'tap': {
            conG(xFor(S, xv), S.w, S.ac, c0, c0 + dur, 1.15, om.tip * 1.6);
            cDur = dur;
            break;
          }
          case 'glide': {
            conG(xFor(S, xv), S.w, S.ac, c0, c0 + dur, 1.0, om.tip * 0.8);
            if (S.lip) lipG(S.lip, c0, c0 + dur, 1.0);
            cDur = dur;
            break;
          }
          case 'h': {
            unvoiced.push([c0, c0 + dur]);
            abd.push([c0, c0 + dur * 0.9, S.abd]);
            if (v === 'i' || cs.pal) conG(S.palX, 1.5, S.palAc, c0, c0 + dur, 1.0);
            cDur = dur;
            break;
          }
          default: throw new Error('bad type ' + S.type);
        }
        if (cs.pal) body.push([c0 + cDur - 0.035, v]);
        gemExtra = 0;
      } else {
        body.push([t - 0.03, v]);
      }
      let vDur = Math.max(0.045, mora - 0.55 * cDur);
      if (!cs) vDur = mora;
      if (isFinal) vDur *= P.finalLengthen;
      if (m.dv) {
        vDur *= P.devoice.vScale;
        unvoiced.push([t + cDur - 0.01, t + cDur + vDur]);
        abd.push([t + cDur - 0.01, t + cDur + vDur, 0.3]);
      }
      startTimes.push(mStart);
      t += cDur + vDur;
      endTimes.push(t);
      moraSpans.push({ t0: mStart, t1: t, label: (m.c || '') + v + (m.dv ? '̥' : ''), group: gi, phrase: f.pi, idx: f.mi });
      lastV = v;
    });
    breath.push([gStart - 0.16, t]);
    if (P.f0.Aend) phrasesCmd.push({ T0: t - 0.35, A: -P.f0.Aend });   // final lowering (negative phrase command)
    // accent commands per accent phrase
    let k0 = 0;
    group.forEach((ph) => {
      const n = ph.moras.length;
      const st = startTimes.slice(k0, k0 + n), en = endTimes.slice(k0, k0 + n);
      const L = P.f0.accentLead;
      const A = ph.accent;
      if (n > 0) {
        if (A === 1) accents.push({ T1: st[0] - L, T2: en[0] - L });
        else if (n >= 2) accents.push({ T1: st[1] - L, T2: (A === 0 ? en[n - 1] : en[A - 1]) - L });
        else accents.push({ T1: st[0] + 0.03, T2: en[0] });
      }
      k0 += n;
    });
    t += gi < utt.groups.length - 1 ? PAUSE : 0;
  });
  const total = t + TAIL;
  return { body, gest, velum, unvoiced, abd, expand, breath, accents, phrasesCmd, moraSpans, total };
}

function critSmooth(target, omega, dt, x0) {
  const out = new Float64Array(target.length);
  let x = x0 ?? target[0], v = 0;
  for (let i = 0; i < target.length; i++) {
    const a = omega * omega * (target[i] - x) - 2 * omega * v;
    v += a * dt; x += v * dt;
    out[i] = x;
  }
  return out;
}

export function scoreToFrames(score, P) {
  const fr = P.frameRate, dt = 1 / fr;
  const nF = Math.ceil(score.total * fr) + 1;
  const time = (i) => i * dt;
  const om = P.tiers;
  // body: vowel targets (q vector + lip)
  const geo = P.model === 'geo';
  const K = geo ? GEO_KEYS.length - 1 : P.vowels.a.q.length;   // last tier = lips
  const keys = score.body.slice().sort((a, b) => a[0] - b[0]);
  const tq = Array.from({ length: K + 1 }, () => new Float64Array(nF));
  let ki = 0, cur = keys[0]?.[1] || 'a';
  for (let i = 0; i < nF; i++) {
    while (ki < keys.length && keys[ki][0] <= time(i)) { cur = keys[ki][1]; ki++; }
    if (geo) { const V = P.geo.vowels[cur]; for (let k = 0; k <= K; k++) tq[k][i] = V[GEO_KEYS[k]]; continue; }
    const V = P.vowels[cur];
    for (let k = 0; k < K; k++) tq[k][i] = V.q[k];
    tq[K][i] = V.lip;
  }
  // geo: jaw/tongue on the body tier, lip height and width on the lip tier
  const sq = tq.map((arr, k) => critSmooth(arr, geo && GEO_KEYS[k].startsWith('lip') ? om.lips : om.body, dt));
  // simple interval tiers
  const tier = (intervals, base, omega, valIdx = 2) => {
    const a = new Float64Array(nF).fill(base);
    for (const iv of intervals) {
      const i0 = Math.max(0, Math.round(iv[0] * fr)), i1 = Math.min(nF, Math.round(iv[1] * fr));
      for (let i = i0; i < i1; i++) a[i] = valIdx === null ? 0 : Math.max(a[i], iv[valIdx]);
    }
    return critSmooth(a, omega, dt, base);
  };
  const velum = tier(score.velum, 0, om.velum);
  const abd = tier(score.abd, 0, om.glot);
  const expand = tier(score.expand || [], 0, om.glot);
  const voiceT = new Float64Array(nF).fill(1);
  for (const iv of score.unvoiced) {
    const i0 = Math.max(0, Math.round(iv[0] * fr)), i1 = Math.min(nF, Math.round(iv[1] * fr));
    for (let i = i0; i < i1; i++) voiceT[i] = 0;
  }
  const voice = critSmooth(voiceT, om.voice, dt, 0);
  // microprosody (P.f0.micro, semitones; 0 = off): f0 is raised at the onset of a vowel after a voiceless
  // consonant (decaying over ~40 ms) and lowered during voiced obstruents
  const microUp = new Float64Array(nF);
  if (P.f0.micro) for (const iv of score.unvoiced) {
    if (iv[2] === 'pre') continue;
    const i0 = Math.max(0, Math.round(iv[1] * fr));
    for (let i = i0; i < Math.min(nF, i0 + Math.round(0.12 * fr)); i++) microUp[i] = Math.max(microUp[i], Math.exp(-(i - i0) / fr / 0.04));
  }
  const plT = new Float64Array(nF);
  for (const iv of score.breath) {
    const i0 = Math.max(0, Math.round(iv[0] * fr)), i1 = Math.min(nF, Math.round(iv[1] * fr));
    for (let i = i0; i < i1; i++) plT[i] = P.glottis.Pl * CMH2O;
    // optional gradual release of lung pressure after the last mora (seconds); humans fade out, the default cuts off
    const fall = P.glottis.fall || 0;
    if (fall > 0) for (let i = i1; i < Math.min(nF, i1 + Math.round(fall * fr)); i++) plT[i] = Math.max(plT[i], P.glottis.Pl * CMH2O * (1 - (i - i1) / (fall * fr)) ** 2);   // quadratic: drops fast first, like a human fade
  }
  const Pl = critSmooth(plT, 45, dt, 0);
  // gestures -> activation tracks
  const acts = score.gest.map((g) => {
    const i0 = Math.max(0, Math.floor((g.on - 0.01) * fr)), i1 = Math.min(nF, Math.ceil((g.off + 0.25) * fr));
    const tgt = new Float64Array(i1 - i0);
    for (let i = i0; i < i1; i++) tgt[i - i0] = time(i) >= g.on && time(i) < g.off ? g.tgt : 0;
    return { i0, a: critSmooth(tgt, g.omega, dt, 0) };
  });
  // f0 (Fujisaki)
  const F = P.f0;
  const Gp = (x) => (x > 0 ? F.alpha * F.alpha * x * Math.exp(-F.alpha * x) : 0);
  const Ga = (x) => (x > 0 ? Math.min(F.gamma, 1 - (1 + F.beta * x) * Math.exp(-F.beta * x)) : 0);
  const frames = [];
  const q = new Float64Array(K);
  for (let i = 0; i < nF; i++) {
    const t = time(i);
    let A;
    if (geo) {
      const art = {}; GEO_KEYS.forEach((key, k) => { art[key] = sq[k][i]; });
      const gl = [];
      for (let g = 0; g < score.gest.length; g++) {
        const G = score.gest[g], ac = acts[g], j = i - ac.i0;
        if (j < 0 || j >= ac.a.length) continue;
        const act = Math.min(1.3, Math.max(0, ac.a[j]));
        if (act > 1e-3) gl.push({ kind: G.kind, x: G.x, ac: G.ac, act, groove: !!G.groove });
      }
      A = areaFromState(applyGestures(articulate(art), gl, P.geo.tipReach, P.geo.bladeLen ?? 0)).A;
    } else {
    for (let k = 0; k < K; k++) q[k] = sq[k][i];
    A = vowelArea(q, Math.max(0, sq[K][i]));
    let lip = A[N - 1];
    for (let g = 0; g < score.gest.length; g++) {
      const G = score.gest[g], ac = acts[g];
      const j = i - ac.i0;
      if (j < 0 || j >= ac.a.length) continue;
      const act = Math.min(1, Math.max(0, ac.a[j]));
      if (act <= 1e-3) continue;
      if (G.kind === 'lip') lip = Math.min(lip, lip + act * (G.ac - lip));
    }
    setLips(A, lip);
    for (let g = 0; g < score.gest.length; g++) {
      const G = score.gest[g], ac = acts[g];
      if (G.kind !== 'con') continue;
      const j = i - ac.i0;
      if (j < 0 || j >= ac.a.length) continue;
      const act = Math.min(1, Math.max(0, ac.a[j]));
      if (act > 1e-3) constrict(A, G.x, G.w, G.ac, act);
    }
    }
    let lf = Math.log(F.base);
    for (const pc of score.phrasesCmd) lf += (pc.A ?? F.Ap) * Gp(t - pc.T0);
    for (const ac of score.accents) lf += F.Aa * (Ga(t - ac.T1) - Ga(t - ac.T2));
    // flutter (P.f0.flutter, semitones; 0 = off): slow quasi-random f0 wobble, Klatt & Klatt (1990) KLSYN88 FL
    if (F.flutter) lf += F.flutter / 12 * Math.LN2 * (Math.sin(2 * Math.PI * 12.7 * t) + Math.sin(2 * Math.PI * 7.1 * t) + Math.sin(2 * Math.PI * 4.7 * t)) / 3;
    if (F.micro) lf += F.micro / 12 * Math.LN2 * (microUp[i] - 0.5 * Math.min(1, expand[i]));
    const endness = Math.max(0, 1 - Pl[i] / (P.glottis.Pl * CMH2O));
    frames.push({
      area: A, velum: Math.max(0, velum[i]), f0: Math.exp(lf),
      Rd: P.glottis.Rd + (P.glottis.RdEnd - P.glottis.Rd) * endness,
      voice: Math.min(1, Math.max(0, voice[i])), abd: Math.max(0, abd[i]), Pl: Math.max(0, Pl[i]), expand: Math.max(0, expand[i]),
    });
  }
  return frames;
}

export function plan(utt, P) {
  const score = buildScore(utt, P);
  return { score, frames: scoreToFrames(score, P) };
}
