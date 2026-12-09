// Midsagittal articulatory geometry -> area function (koe-lab "geo" model).
//
// Coordinates in cm: x forward, y up, glottis near the origin. The outer wall (posterior pharynx,
// velum, hard palate, alveolar ridge, upper incisors) is fixed. The movable articulators are
//   jaw   : opening angle (deg) about the condyle K; carries the tongue, lower incisors and lower lip
//   body  : tongue-body circle centre (bx, by) in the jaw frame, radius R
//   tip   : tongue-tip point (tx, ty) in the jaw frame
//   lips  : aperture h (cm) and width w (cm); protrusion is not modelled (fixed tube length)
// Sagittal distances d are measured on a hybrid grid (horizontal lines in the lower pharynx,
// rays from a fixed centre O in the upper pharynx / oral cavity, the lip opening at the front)
// and converted to areas with A = alpha d^beta (Heinz & Stevens type). The resulting area
// function is resampled to the waveguide's N sections over the centre-line length.

export const GEO = {
  R: 1.8,                 // tongue-body radius
  K: [-0.6, 10.6],        // jaw condyle (rotation centre)
  O: [3.0, 5.2],          // centre of the polar grid
  H: [1.2, 2.6],          // root of the tongue (above the hyoid / epiglottis)
  rootCoupling: 0.8,      // root advance per cm of tongue-body advance
  epi: 0.55,              // epilarynx half-gap width (sagittal distance of the larynx tube)
  yPolar: 5.2,            // horizontal lines below this height, rays above
  nH: 13, nRay: 64,
  alphaPh: 1.9, betaPh: 1.4, alphaOr: 1.6, betaOr: 1.45, alphaFr: 2.6, betaFr: 1.2,
  lipLen: 1.0,
  bladeLen: 0,            // sibilant groove: blade held at the tip's gap this far (cm) behind the tip (0 = off)            // length of the lip tube (cm)
};

// fixed outer wall, from the glottis up the posterior pharyngeal wall, over the velum and palate,
// down the alveolar ridge to the upper incisors
const OUTER = [[0, -0.2], [0, 8.0]];
for (let k = 1; k <= 8; k++) { const a = Math.PI - (k / 8) * (Math.PI / 2); OUTER.push([2.0 + 2.0 * Math.cos(a), 8.0 + 2.0 * Math.sin(a)]); }
OUTER.push([3.1, 10.15], [4.2, 10.3], [5.3, 10.2], [6.2, 9.9], [6.75, 9.45], [7.0, 9.0], [7.45, 8.85]);
export const OUTER_WALL = OUTER;
export const INCISOR = [7.45, 8.85];

const rot = (p, c, deg) => {
  const a = -deg * Math.PI / 180, s = Math.sin(a), co = Math.cos(a);
  const dx = p[0] - c[0], dy = p[1] - c[1];
  return [c[0] + co * dx - s * dy, c[1] + s * dx + co * dy];
};

// lower structures in the jaw frame (jaw closed, angle 0)
const JAW_FLOOR = [[7.15, 9.0], [6.8, 7.6], [5.8, 5.4], [4.8, 2.8], [2.6, 0.8]];   // lower incisor tip -> floor of mouth

export function articulate(a) {
  const G = GEO;
  const J = (p) => rot(p, G.K, a.jaw);
  const C = J([a.bx, a.by]);
  const T = J([a.tx, a.ty]);
  const floor = JAW_FLOOR.map(J);
  return { C, T, floor, bx: a.bx, jaw: a.jaw, lipH: a.lipH, lipW: a.lipW };
}

// tongue outline as a closed polygon (root -> circle -> blade -> tip -> floor -> back to root)
export function tongue(s) {
  const { C, T, floor } = s, R = GEO.R;
  // the tongue root advances with the body (genioglossus): H moves forward with the body's x
  const H = [GEO.H[0] + GEO.rootCoupling * (s.bx - GEO_NEUTRAL.bx), GEO.H[1]];
  const pts = [[H[0] - 0.4, H[1] - 2.8], [0.5, -0.2], [0.5, 1.0], [0.9, 2.2], H];   // epilarynx tube, then the tongue root
  // tangent from H to the circle (posterior side)
  const dx = C[0] - H[0], dy = C[1] - H[1], dist = Math.hypot(dx, dy);
  const base = Math.atan2(dy, dx);
  const off = Math.acos(Math.min(1, R / Math.max(R + 1e-6, dist)));
  const aRoot = base + Math.PI - off;                    // tangent point angle (seen from C)
  // tangent from the tip to the circle (upper side)
  const Tt = s.B || T;                                    // the blade point, when raised, takes the tangent
  const ex = Tt[0] - C[0], ey = Tt[1] - C[1], dt = Math.hypot(ex, ey);
  let aBlade;
  if (dt > R) { aBlade = Math.atan2(ey, ex) + Math.acos(R / dt); }
  else aBlade = Math.atan2(ey, ex);
  let a0 = aRoot, a1 = aBlade;
  while (a1 > a0) a1 -= 2 * Math.PI;
  for (let k = 0; k <= 24; k++) { const a = a0 + (a1 - a0) * k / 24; pts.push([C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)]); }
  if (s.B) pts.push(s.B);
  pts.push(T);
  pts.push([T[0] - 0.25, T[1] - 0.45]);
  for (const p of floor.slice(1)) pts.push(p);
  return pts;
}

function segHit(o, d, p, q) {
  // ray o + t d (t >= 0) against segment p-q -> t or -1
  const ex = q[0] - p[0], ey = q[1] - p[1];
  const den = d[0] * ey - d[1] * ex;
  if (Math.abs(den) < 1e-12) return -1;
  const wx = p[0] - o[0], wy = p[1] - o[1];
  const t = (wx * ey - wy * ex) / den, u = (wx * d[1] - wy * d[0]) / den;
  return t >= 0 && u >= 0 && u <= 1 ? t : -1;
}
const hits = (o, d, poly, closed) => {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) { const t = segHit(o, d, poly[i], poly[(i + 1) % n]); if (t >= 0) out.push(t); }
  return out.sort((a, b) => a - b);
};

function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

// sagittal distance along every grid line: [{inner:[x,y], outer:[x,y], d, region}]
export function grid(s) {
  const G = GEO, T = tongue(s);
  const lines = [];
  for (let k = 0; k < G.nH; k++) {          // horizontal lines from the posterior wall forward
    const y = 0.1 + (G.yPolar - 0.1) * k / G.nH;
    const o = [0, y], h = hits(o, [1, 0], T, true);
    const t = h.length ? h[0] : 0;
    lines.push({ outer: o, inner: [t, y], d: Math.max(0, t), region: 'ph' });
  }
  const O = G.O;
  for (let k = 0; k <= G.nRay; k++) {       // rays from O, from pointing backwards to pointing at the incisors
    const aEnd = Math.atan2(INCISOR[1] - O[1], INCISOR[0] - O[0]);
    const a = Math.PI + (aEnd + 0.02 - Math.PI) * k / G.nRay;   // stop just short of the incisor edge
    const d = [Math.cos(a), Math.sin(a)];
    const ho = hits(O, d, OUTER, false); if (!ho.length) continue;
    const ro = ho[0];
    const hi = hits(O, d, T, true).filter((t) => t <= ro + 1e-9); const ri = hi.length ? hi[hi.length - 1] : 0;
    const P = [O[0] + ro * d[0], O[1] + ro * d[1]];
    const closed = inside(P, T);                 // tongue pressed against (or through) the wall here
    lines.push({ outer: P, inner: closed ? P : [O[0] + ri * d[0], O[1] + ri * d[1]], d: closed ? 0 : Math.max(0, ro - ri), region: k < G.nRay * 0.42 ? 'ph' : k > G.nRay * 0.82 ? 'fr' : 'or' });
  }
  return lines;
}

const SECTION = 35000 / 96000;   // waveguide section length (cm)

// area function on the waveguide's sections (oral cavity incl. lips); returns {A, L, lines, pen}
export function areaFunction(a, N = 48) { return areaFromState(articulate(a), N); }

export function areaFromState(s, N = 48) {
  const G = GEO, lines = grid(s);
  const pos = [], A = [];
  let acc = 0, prev = null;
  for (const l of lines) {
    const mid = [(l.inner[0] + l.outer[0]) / 2, (l.inner[1] + l.outer[1]) / 2];
    if (prev) acc += Math.hypot(mid[0] - prev[0], mid[1] - prev[1]);
    prev = mid; pos.push(acc);
    const al = { ph: G.alphaPh, or: G.alphaOr, fr: G.alphaFr }[l.region], be = { ph: G.betaPh, or: G.betaOr, fr: G.betaFr }[l.region];
    A.push(al * Math.pow(Math.max(0, l.d), be));
  }
  // lip tube in front of the incisors
  const lipA = Math.max(0, s.lipH) * s.lipW;
  pos.push(acc + 0.4); A.push(Math.min(A[A.length - 1], lipA * 1.6 + 0.3));
  pos.push(acc + 0.4 + G.lipLen); A.push(lipA);
  const L = pos[pos.length - 1], dx = SECTION;
  const out = new Float64Array(N);
  let j = 0;
  for (let i = 0; i < N; i++) {
    const x = Math.max(0, L - (N - i - 0.5) * dx);   // sections counted back from the lips
    while (j < pos.length - 2 && pos[j + 1] < x) j++;
    const t = Math.min(1, Math.max(0, (x - pos[j]) / (pos[j + 1] - pos[j] || 1)));
    let a = A[j] + t * (A[j + 1] - A[j]);
    // a narrow passage shorter than a section must not be averaged away: take the narrowest grid line inside
    const x0 = x - dx / 2, x1 = x + dx / 2;
    for (let m = Math.max(0, j - 2); m < Math.min(pos.length, j + 4); m++) if (pos[m] >= x0 && pos[m] <= x1 && A[m] < a) a = A[m];
    out[i] = Math.max(1e-4, a);
  }
  // how deep the tongue-body circle cuts into the fixed wall (0 = no penetration)
  let dmin = 1e9;
  for (let i = 0; i < OUTER.length - 1; i++) {
    const p = OUTER[i], q = OUTER[i + 1], ex = q[0] - p[0], ey = q[1] - p[1];
    const t = Math.max(0, Math.min(1, ((s.C[0] - p[0]) * ex + (s.C[1] - p[1]) * ey) / (ex * ex + ey * ey)));
    dmin = Math.min(dmin, Math.hypot(s.C[0] - p[0] - t * ex, s.C[1] - p[1] - t * ey));
  }
  return { A: out, L, lines, s, pen: Math.max(0, G.R - dmin) };
}

export const GEO_NEUTRAL = { jaw: 6, bx: 3.3, by: 7.0, tx: 6.3, ty: 8.2, lipH: 1.0, lipW: 2.6 };

// point on the outer wall at distance D (cm) behind the lip opening, and the unit vector pointing
// from it into the tract (toward the grid centre O)
const WALL_LEN = [0];
for (let i = OUTER.length - 1; i > 0; i--) WALL_LEN.push(WALL_LEN[WALL_LEN.length - 1] + Math.hypot(OUTER[i][0] - OUTER[i - 1][0], OUTER[i][1] - OUTER[i - 1][1]));
export function wallPoint(D) {
  let r = Math.max(0, D - (0.4 + GEO.lipLen));          // distance back from the incisor edge
  let i = OUTER.length - 1, k = 0;
  while (k < WALL_LEN.length - 2 && WALL_LEN[k + 1] < r) k++;
  const p = OUTER[i - k], q = OUTER[i - k - 1];
  const seg = WALL_LEN[k + 1] - WALL_LEN[k] || 1, t = Math.min(1, (r - WALL_LEN[k]) / seg);
  const P = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
  const nx = GEO.O[0] - P[0], ny = GEO.O[1] - P[1], nn = Math.hypot(nx, ny);
  return { P, n: [nx / nn, ny / nn] };
}

// sagittal gap that gives area ac in the oral/front region
const gapFor = (ac, front) => front ? Math.pow(Math.max(0, ac) / GEO.alphaFr, 1 / GEO.betaFr) : Math.pow(Math.max(0, ac) / GEO.alphaOr, 1 / GEO.betaOr);

// where the blade lies when not raised: on the line from the tip to its tangent point on the body circle
function naturalBlade(s, len) {
  const { C, T } = s, R = GEO.R, ex = T[0] - C[0], ey = T[1] - C[1], dt = Math.hypot(ex, ey);
  if (dt <= R) return [...T];
  const a = Math.atan2(ey, ex) + Math.acos(R / dt), Q = [C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)];
  const L = Math.hypot(Q[0] - T[0], Q[1] - T[1]) || 1, f = Math.min(1, len / L);
  return [T[0] + f * (Q[0] - T[0]), T[1] + f * (Q[1] - T[1])];
}

// apply consonant gestures to an articulated state.
//   g = {kind:'lip'|'con', x (cm from glottis on the 17.5 cm tube), ac (cm^2), act (0..1.3)}
// tongue constrictions within tipReach of the lips move the tip; further back they move the body
export function applyGestures(s, gests, tipReach = 4.0, bladeLen = GEO.bladeLen) {
  const st = { ...s, C: [...s.C], T: [...s.T] };
  for (const g of gests) {
    if (g.kind === 'lip') { st.lipH = st.lipH + g.act * (Math.max(0, g.ac) / st.lipW - st.lipH); continue; }
    const D = 17.5 - g.x, { P, n } = wallPoint(D), gap = gapFor(g.ac, D <= tipReach);
    if (D <= tipReach) {
      const tgt = [P[0] + n[0] * gap, P[1] + n[1] * gap];
      st.T = [st.T[0] + g.act * (tgt[0] - st.T[0]), st.T[1] + g.act * (tgt[1] - st.T[1])];
      if (g.groove && bladeLen > 0) {
        // raise the blade along the ridge: a point bladeLen behind the tip, at the same gap from the wall
        const w = wallPoint(D + bladeLen), tb = [w.P[0] + w.n[0] * gap, w.P[1] + w.n[1] * gap];
        const a = Math.min(1, g.act);
        const B0 = st.B || naturalBlade(st, bladeLen);
        st.B = [B0[0] + a * (tb[0] - B0[0]), B0[1] + a * (tb[1] - B0[1])];
      }
    } else {
      // move the body centre toward the wall point until the surface is `gap` away from it
      const vx = P[0] - st.C[0], vy = P[1] - st.C[1], dist = Math.hypot(vx, vy) || 1;
      const need = dist - (GEO.R + gap);
      st.C = [st.C[0] + g.act * need * vx / dist, st.C[1] + g.act * need * vy / dist];
    }
  }
  if (st.lipH < 0) st.lipH = 0;
  return st;
}
export const GEO_KEYS = ['jaw', 'bx', 'by', 'tx', 'ty', 'lipH', 'lipW'];
