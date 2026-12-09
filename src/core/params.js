// Default phonetic parameters (hand-set from phonetics textbooks; to be learned).
// Positions x are cm from the glottis in a 17.5 cm tract:
//   uvular ~10.3, velar ~11-12.8, palatal ~13.7, postalveolar ~15.0,
//   alveolar ~15.7, teeth ~16.6, lips 17.5.
export const DEFAULT_PARAMS = {
  model: 'area',   // 'area' (direct area function) or 'geo' (jaw/tongue/lips geometry, src/core/geo.js)
  geo: { tipReach: 4.0, vowels: {"a": {"jaw": 12.8619, "bx": 3.3495, "by": 6.5251, "tx": 6.3236, "ty": 8.0492, "lipH": 1.6131, "lipW": 2.9455}, "i": {"jaw": 5.1582, "bx": 4.4872, "by": 8.4182, "tx": 6.3795, "ty": 7.8987, "lipH": 0.7113, "lipW": 1.7404}, "u": {"jaw": 4.8461, "bx": 3.5009, "by": 5.8684, "tx": 5.9439, "ty": 8.4891, "lipH": 0.2958, "lipW": 1.0396}, "e": {"jaw": 8.8881, "bx": 4.9177, "by": 7.8001, "tx": 6.3417, "ty": 8.2518, "lipH": 1.5888, "lipW": 2.9423}, "o": {"jaw": 8.0413, "bx": 2.6236, "by": 7.0481, "tx": 6.3715, "ty": 8.0565, "lipH": 0.1557, "lipW": 2.4666}} },
  frameRate: 400,
  mora: 0.13,
  rate: 1.0,
  finalLengthen: 1.35,
  f0: { base: 95, Ap: 0.45, Aa: 0.42, alpha: 2.8, beta: 18, gamma: 0.9, accentLead: 0.04 },
  glottis: { Pl: 8.0, Rd: 1.25, RdEnd: 1.9 },
  tiers: { body: 45, tip: 120, lips: 110, velum: 55, glot: 85, voice: 160 },
  vowels: {
    // q: mode coefficients, lip: lip aperture area (cm^2). Filled by formant fit.
    a: { q: [-1.1668, 0.2515, 0.2861, -0.0187, 0.0034], lip: 4.925 },
    i: { q: [0.3215, -0.8942, -0.7746, 0.0611, -0.2491], lip: 2.474 },
    u: { q: [0.3288, 0.1594, -0.2306, -0.0313, -0.6671], lip: 0.987 },
    e: { q: [-0.2172, -0.3998, -0.4839, 0.0963, -0.0649], lip: 3.495 },
    o: { q: [-0.5626, 0.3862, 0.6710, 0.0371, -0.7016], lip: 1.388 },
  },
  cons: {
    k:  { type: 'stop', art: 'tongue', x: { a: 11.6, i: 12.9, u: 11.4, e: 12.6, o: 11.2 }, w: 1.5, voiced: false, dur: 0.07, vot: 0.035, abd: 0.25 },
    g:  { type: 'stop', art: 'tongue', x: { a: 11.6, i: 12.9, u: 11.4, e: 12.6, o: 11.2 }, w: 1.5, voiced: true, dur: 0.05, vot: 0, abd: 0 },
    t:  { type: 'stop', art: 'tongue', x: 15.7, w: 0.9, voiced: false, dur: 0.065, vot: 0.025, abd: 0.25 },
    d:  { type: 'stop', art: 'tongue', x: 15.7, w: 0.9, voiced: true, dur: 0.045, vot: 0, abd: 0 },
    p:  { type: 'stop', art: 'lips', voiced: false, dur: 0.07, vot: 0.02, abd: 0.25 },
    b:  { type: 'stop', art: 'lips', voiced: true, dur: 0.05, vot: 0, abd: 0 },
    s:  { type: 'fric', art: 'tongue', x: 15.9, w: 0.8, ac: 0.06, voiced: false, dur: 0.095, abd: 0.25 },
    sh: { type: 'fric', art: 'tongue', x: 15.1, w: 1.3, ac: 0.10, voiced: false, dur: 0.095, abd: 0.25, pal: true, lip: 1.4 },
    z:  { type: 'affr', art: 'tongue', x: 15.9, w: 0.8, ac: 0.06, voiced: true, dur: 0.025, fdur: 0.055, abd: 0.03 },
    j:  { type: 'affr', art: 'tongue', x: 15.1, w: 1.3, ac: 0.10, voiced: true, dur: 0.025, fdur: 0.055, abd: 0.03, pal: true, lip: 1.4 },
    ts: { type: 'affr', art: 'tongue', x: 15.8, w: 0.8, ac: 0.06, voiced: false, dur: 0.045, fdur: 0.055, abd: 0.25 },
    ch: { type: 'affr', art: 'tongue', x: 15.1, w: 1.3, ac: 0.10, voiced: false, dur: 0.045, fdur: 0.06, abd: 0.25, pal: true, lip: 1.4 },
    h:  { type: 'h', art: 'glottal', voiced: false, dur: 0.075, abd: 0.35, palX: 13.7, palAc: 0.18 },
    f:  { type: 'fric', art: 'lips', ac: 0.10, voiced: false, dur: 0.08, abd: 0.30 },
    n:  { type: 'nasal', art: 'tongue', x: 15.6, w: 0.9, voiced: true, dur: 0.055, velum: 0.4 },
    m:  { type: 'nasal', art: 'lips', voiced: true, dur: 0.06, velum: 0.4 },
    r:  { type: 'tap', art: 'tongue', x: 15.4, w: 0.7, ac: 0.0, voiced: true, dur: 0.022 },
    y:  { type: 'glide', art: 'tongue', x: 13.7, w: 1.6, ac: 0.35, voiced: true, dur: 0.05, pal: true },
    w:  { type: 'glide', art: 'tongue', x: 11.0, w: 1.6, ac: 0.6, voiced: true, dur: 0.05, lip: 0.45 },
    v:  { type: 'stop', art: 'lips', voiced: true, dur: 0.05, vot: 0, abd: 0 },
  },
  N: { velum: 0.45, dur: 0.11, uvX: 10.4, uvW: 1.4, uvAcFinal: 0.0, uvAcMid: 0.35 },
  cl: { extra: 0.85 },        // geminate: closure extended by extra*mora
  devoice: { vScale: 0.65 },
};

// palatalised consonants: base consonant + palatal (i-like) tongue body
export const PALATALIZED = { ky: 'k', gy: 'g', ny: 'n', hy: 'h', by: 'b', py: 'p', my: 'm', ry: 'r', dy: 'd', ty: 't' };

export function clone(o) { return JSON.parse(JSON.stringify(o)); }
