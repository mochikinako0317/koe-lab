// UI: render in a worker, play with WebAudio, animate the tract in sync.
import { N_ORAL, SECTION_CM, VELUM_IDX, TEETH_IDX } from '../src/core/synth.js';
import { vowelArea } from '../src/core/model.js';
import { DEFAULT_PARAMS } from '../src/core/params.js';
import { mergeParams } from '../src/core/speak.js';
import { LiveTube } from '../src/core/live.js';

/* global WORKER_SRC, WORKLET_SRC, LEARNED_APP */
const $ = (id) => document.getElementById(id);
const COLORS = {};
function readColors() {
  const cs = getComputedStyle(document.body);
  const v = (n) => cs.getPropertyValue(n).trim();
  Object.assign(COLORS, { ink: v('color'), soft: '', pen: '', tissue: '', bone: '' });
  // resolve light-dark() through computed colours of probe elements
  const probe = document.createElement('span'); document.body.appendChild(probe);
  for (const [k, varName] of [['ink', '--ink'], ['soft', '--ink-soft'], ['pen', '--pen'], ['tissue', '--tissue'], ['bone', '--bone'], ['paper', '--paper']]) {
    probe.style.color = `var(${varName})`; COLORS[k] = getComputedStyle(probe).color;
  }
  probe.remove();
  COLORS.dark = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' || document.documentElement.dataset.theme === 'dark';
}
readColors();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColors(); sonoImage && current && buildSono(current); redraw(); });
new MutationObserver(() => { readColors(); if (current) buildSono(current); redraw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
const EXAMPLES = ['こんにちは、せ＼かい', 'ありがと＼う', 'は＼し', 'はし＼', 'さかなを た＼べた', 'しんぶんし', 'あいうえお', 'きょうは いい て＼んき'];

const worker = typeof WORKER_SRC !== 'undefined'
  ? new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' })))
  : new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

let audioCtx = null;
let current = null;   // last render result
let playStart = 0, playing = false, rafId = 0;
let reqId = 0;

// ------------------------------------------------------------ geometry of the sagittal drawing
// centreline: up the pharynx (8 cm), a quarter arc (r = 2.5 cm), forward along the palate.
const PH = 8.0, RARC = 2.5, ARC = Math.PI / 2 * RARC;
function centre(s) {
  if (s <= PH) return { x: 0, y: -s, tx: 0, ty: -1 };
  if (s <= PH + ARC) {
    const a = (s - PH) / RARC; // 0..pi/2
    return { x: RARC - RARC * Math.cos(a), y: -PH - RARC * Math.sin(a), tx: Math.sin(a), ty: -Math.cos(a) };
  }
  return { x: RARC + (s - PH - ARC), y: -PH - RARC, tx: 1, ty: 0 };
}
const UPPER = 1.05; // fixed wall offset from the centreline (cm)
function wallPoints(area) {
  const up = [], lo = [];
  for (let i = 0; i <= N_ORAL; i++) {
    const s = Math.min(N_ORAL - 0.5, Math.max(0.5, i)) * SECTION_CM;
    const j = Math.min(N_ORAL - 1, Math.max(0, i === N_ORAL ? N_ORAL - 1 : i));
    const c = centre(i * SECTION_CM);
    const nx = c.ty, ny = -c.tx;   // normal toward the back / roof
    const d = 2 * Math.sqrt(Math.max(0, area[j]) / Math.PI);
    up.push([c.x + nx * UPPER, c.y + ny * UPPER]);
    lo.push([c.x + nx * (UPPER - d), c.y + ny * (UPPER - d)]);
    void s;
  }
  return { up, lo };
}

function drawTract(ctx, W, H, st) {
  const { area, velum, Po, Pl, vib } = st;
  ctx.clearRect(0, 0, W, H);
  // head spans x in [-3.4, 11.2] cm and y in [-20, 2.4] cm
  const sc = Math.min(W / 15.2, H / 23.0);
  const ox = W / 2 - 3.9 * sc, oy = H / 2 + 8.8 * sc;
  const P = (p) => [ox + p[0] * sc, oy + p[1] * sc];
  const { up, lo } = wallPoints(area);
  const lipX = up[N_ORAL][0];
  const roofY = up[N_ORAL][1];
  // head profile (fixed, stylised)
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const lowY = lo[N_ORAL][1];
  const head = [[-2.6, 2.2], [-2.6, -8], [-2.9, -11.5], [-3.2, -14.5], [-2.0, -17.5], [1.5, -19.6], [5.5, -19.4], [8.4, -17.6],
    [9.2, -15.6], [9.0, -14.6], [10.6, -13.2], [9.6, -12.6], [lipX + 0.9, roofY - 1.0], [lipX + 1.25, roofY - 0.3], [lipX + 0.7, roofY]];
  // lower lip and jaw follow the mouth opening
  const jaw = [[lipX + 0.7, lowY], [lipX + 1.2, lowY + 0.35], [lipX + 0.9, lowY + 1.2], [lipX + 1.3, lowY + 2.7], [lipX - 0.6, lowY + 4.4],
    [3.6, -3.6], [2.2, -2.2], [2.0, 2.2]];
  // tissue behind the roof / posterior wall
  ctx.beginPath();
  head.forEach((p, k) => { const q = P(p); k ? ctx.lineTo(...q) : ctx.moveTo(...q); });
  for (let i = N_ORAL; i >= 0; i--) ctx.lineTo(...P(up[i]));
  ctx.lineTo(...P([-1.05, 2.2]));
  ctx.closePath();
  ctx.fillStyle = COLORS.bone; ctx.fill();
  // tongue / floor tissue
  ctx.beginPath();
  for (let i = 0; i <= N_ORAL; i++) { const q = P(lo[i]); i ? ctx.lineTo(...q) : ctx.moveTo(...q); }
  jaw.forEach((p) => ctx.lineTo(...P(p)));
  ctx.closePath();
  ctx.fillStyle = COLORS.tissue; ctx.fill();
  // air column, tinted by intraoral pressure
  const pr = Pl > 1 ? Math.min(1, Math.max(0, Po / (8 * 980))) : 0;
  ctx.beginPath();
  for (let i = 0; i <= N_ORAL; i++) { const q = P(up[i]); i ? ctx.lineTo(...q) : ctx.moveTo(...q); }
  for (let i = N_ORAL; i >= 0; i--) ctx.lineTo(...P(lo[i]));
  ctx.closePath();
  ctx.globalAlpha = 0.06 + 0.5 * pr; ctx.fillStyle = COLORS.pen; ctx.fill(); ctx.globalAlpha = 1;
  // nasal passage + velum
  const vs = VELUM_IDX * SECTION_CM;
  const vc = centre(vs);
  const vbase = [vc.x + vc.ty * UPPER, vc.y - vc.tx * UPPER];
  const open = Math.min(1, velum / 0.5);
  const nose = [[vbase[0] - 0.2, vbase[1] - 0.2], [vbase[0] + 0.5, vbase[1] - 1.6], [3.5, -13.7], [6.5, -14.0], [9.2, -13.6], [10.3, -13.15]];
  ctx.beginPath(); nose.forEach((p, k) => { const q = P(p); k ? ctx.lineTo(...q) : ctx.moveTo(...q); });
  ctx.globalAlpha = 0.25 + 0.6 * open; ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 7 * (0.35 + open) * sc / 40; ctx.stroke(); ctx.globalAlpha = 1;
  // velum flap: hangs from the palate; lifts against the pharynx wall when closed
  const vel0 = P([vbase[0] + 1.6, vbase[1] - 0.35]);
  const tipClosed = P([vbase[0] - 0.05, vbase[1] - 0.1]);
  const tipOpen = P([vbase[0] + 0.9, vbase[1] + 0.9]);
  const tip = [tipClosed[0] + (tipOpen[0] - tipClosed[0]) * open, tipClosed[1] + (tipOpen[1] - tipClosed[1]) * open];
  ctx.beginPath(); ctx.moveTo(...vel0); ctx.quadraticCurveTo(vel0[0] - 0.4 * sc, tip[1] - 0.2 * sc, tip[0], tip[1]);
  ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 5; ctx.stroke();
  // outlines
  ctx.lineWidth = 2; ctx.strokeStyle = COLORS.ink;
  ctx.beginPath(); for (let i = 0; i <= N_ORAL; i++) { const q = P(up[i]); i ? ctx.lineTo(...q) : ctx.moveTo(...q); } ctx.stroke();
  ctx.beginPath(); for (let i = 0; i <= N_ORAL; i++) { const q = P(lo[i]); i ? ctx.lineTo(...q) : ctx.moveTo(...q); } ctx.stroke();
  ctx.lineWidth = 1.2; ctx.strokeStyle = COLORS.soft;
  ctx.beginPath(); head.forEach((p, k) => { const q = P(p); k ? ctx.lineTo(...q) : ctx.moveTo(...q); }); ctx.stroke();
  ctx.beginPath(); jaw.forEach((p, k) => { const q = P(p); k ? ctx.lineTo(...q) : ctx.moveTo(...q); }); ctx.stroke();
  // teeth
  const tu = up[TEETH_IDX], tl = lo[TEETH_IDX];
  ctx.fillStyle = COLORS.bone; ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 1;
  for (const [p, dir] of [[tu, 1], [tl, -1]]) {
    const q = P(p); ctx.beginPath(); ctx.moveTo(q[0] - 0.25 * sc, q[1]); ctx.lineTo(q[0] + 0.25 * sc, q[1]);
    ctx.lineTo(q[0] + 0.1 * sc, q[1] + dir * 0.55 * sc); ctx.lineTo(q[0] - 0.12 * sc, q[1] + dir * 0.5 * sc); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  // glottis: vibrating folds
  const g = P([0, 0.15]);
  const amp = vib * 0.18 * sc * (0.5 + 0.5 * Math.sin(performance.now() / 18));
  ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(g[0] - 1.05 * sc, g[1]); ctx.lineTo(g[0] - 0.12 * sc - amp, g[1]); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(g[0] + 1.05 * sc, g[1]); ctx.lineTo(g[0] + 0.12 * sc + amp, g[1]); ctx.stroke();
  // labels
  ctx.fillStyle = COLORS.soft; ctx.font = `${Math.max(Math.round(11 * (window.devicePixelRatio || 1)), Math.round(13 * W / 640))}px ${getComputedStyle(document.body).fontFamily}`;
  ctx.fillText('声帯', g[0] + 1.3 * sc, g[1] + 4);
  const lab = P([3.6, -14.6]); ctx.fillText('鼻腔', lab[0], lab[1]);
  const lb = P([lipX + 1.7, roofY + 0.8]); ctx.fillText('唇', lb[0], lb[1]);
  const lv = P([vbase[0] + 1.2, vbase[1] + 1.9]); ctx.fillText('口蓋帆', lv[0], lv[1]);
  ctx.restore();
}

function drawTube(ctx, W, H, st) {
  const { area, velum } = st;
  ctx.clearRect(0, 0, W, H);
  const x0 = 24, x1 = W - 24, cy = H * 0.52;
  const dx = (x1 - x0) / N_ORAL;
  const scale = (H * 0.40) / 2.0; // radius of 2 cm fills ~40% height
  ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 1;
  for (let i = 0; i < N_ORAL; i++) {
    const r = Math.sqrt(Math.max(0, area[i]) / Math.PI) * scale;
    const x = x0 + i * dx;
    ctx.fillStyle = i === VELUM_IDX && velum > 0.02 ? COLORS.pen : COLORS.ink; ctx.globalAlpha = i === VELUM_IDX && velum > 0.02 ? 0.25 : 0.10;
    ctx.fillRect(x, cy - r, dx - 1, 2 * r); ctx.globalAlpha = 1;
    ctx.strokeRect(x + 0.5, cy - r + 0.5, dx - 2, Math.max(0, 2 * r - 1));
  }
  // velum port
  if (velum > 0.01) {
    const x = x0 + VELUM_IDX * dx, r = Math.sqrt(velum / Math.PI) * scale;
    ctx.fillStyle = COLORS.pen; ctx.fillRect(x - r, cy - H * 0.47, 2 * r, H * 0.47 - Math.sqrt(area[VELUM_IDX] / Math.PI) * scale);
  }
  ctx.fillStyle = COLORS.soft; ctx.font = `13px ${getComputedStyle(document.body).fontFamily}`;
  ctx.fillText('声門', x0, H - 8); ctx.fillText('唇', x1 - 14, H - 8);
  ctx.fillText('鼻へ', x0 + VELUM_IDX * dx - 12, 14);
}

function drawGlot(ctx, W, H, r, t) {
  ctx.clearRect(0, 0, W, H);
  if (!r) return;
  const n = r.nF, fr = r.frameRate, T = n / fr;
  const X = (tt) => 10 + (W - 20) * tt / T;
  const Y = (p) => H - 12 - (H - 30) * Math.min(1.1, p / (8 * 980));
  ctx.lineWidth = 1.5;
  const line = (arr, color, f = (v) => v) => {
    ctx.strokeStyle = color; ctx.beginPath();
    for (let i = 0; i < n; i += 2) { const x = X(i / fr), y = f(arr[i]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
  };
  line(r.Pl, COLORS.soft, Y);
  line(r.Po, COLORS.pen, Y);
  line(r.vib, COLORS.ink, (v) => H - 12 - (H - 30) * 0.15 * v - 2);
  if (t !== null) { ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X(t), 4); ctx.lineTo(X(t), H - 4); ctx.stroke(); }
}

let sonoImage = null;
function buildSono(r, W, H) {
  const { data, nFr, bins } = r.spec;
  const off = document.createElement('canvas'); off.width = nFr; off.height = bins;
  const g = off.getContext('2d'); const img = g.createImageData(nFr, bins);
  let mx = -1e9; for (const v of data) mx = Math.max(mx, v);
  const rgb = (c) => (c.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
  const P0 = rgb(COLORS.paper), I0 = rgb(COLORS.ink);
  for (let f = 0; f < nFr; f++) for (let b = 0; b < bins; b++) {
    const v = Math.min(1, Math.max(0, (data[f * bins + b] - (mx - 70)) / 70));
    const k = ((bins - 1 - b) * nFr + f) * 4;
    // ink on grey paper, like an electrolytic sonagram
    const ink = Math.pow(v, 1.6);
    img.data[k] = P0[0] + ink * (I0[0] - P0[0]); img.data[k + 1] = P0[1] + ink * (I0[1] - P0[1]); img.data[k + 2] = P0[2] + ink * (I0[2] - P0[2]); img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  sonoImage = off;
  void W; void H;
}

function drawSono(ctx, W, H, r, t) {
  ctx.clearRect(0, 0, W, H);
  if (!r || !sonoImage) return;
  const T = r.audio.length / r.sr;
  const top = 26, bot = H - 6, h = bot - top;
  const shown = t === null ? T : Math.min(T, t);
  const sw = sonoImage.width * shown / T;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(sonoImage, 0, 0, sw, sonoImage.height, 0, top, W * shown / T, h);
  // f0 trace (voiced parts) on a log scale 60..300 Hz mapped onto the image height
  ctx.strokeStyle = COLORS.pen; ctx.lineWidth = 2; ctx.beginPath();
  let pen = false;
  for (let i = 0; i < r.nF; i++) {
    const tt = i / r.frameRate; if (tt > shown) break;
    const x = W * tt / T, y = bot - h * (Math.log(r.f0[i] / 60) / Math.log(300 / 60));
    if (r.vib[i] > 0.1) { pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } else pen = false;
  }
  ctx.stroke();
  // mora labels
  ctx.font = `15px ${getComputedStyle(document.body).fontFamily}`;
  for (const s of r.spans) {
    const x = W * s.t0 / T;
    const active = t !== null && t >= s.t0 && t < s.t1;
    ctx.fillStyle = active ? COLORS.pen : COLORS.ink;
    ctx.fillText(KANA[s.label] || s.label, x + 2, 18);
    ctx.strokeStyle = COLORS.soft; ctx.globalAlpha = 0.4; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, 22); ctx.lineTo(x, bot); ctx.stroke(); ctx.globalAlpha = 1;
  }
}

// romaji mora label -> kana for display
const KANA = (() => {
  const m = {};
  const V = 'aiueo'.split('');
  const rows = { '': 'あいうえお', k: 'かきくけこ', g: 'がぎぐげご', s: 'さ_すせそ', z: 'ざ_ずぜぞ', t: 'た__てと', d: 'だ__でど', n: 'なにぬねの',
    h: 'はひ_へほ', f: '__ふ__', b: 'ばびぶべぼ', p: 'ぱぴぷぺぽ', m: 'まみむめも', y: 'や_ゆ_よ', r: 'らりるれろ', w: 'わ____' };
  for (const [c, ks] of Object.entries(rows)) V.forEach((v, i) => { if (ks[i] !== '_') m[c + v] = ks[i]; });
  Object.assign(m, { shi: 'し', ji: 'じ', chi: 'ち', tsu: 'つ', ti: 'てぃ', di: 'でぃ', fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ' });
  const pal = { ky: 'き', gy: 'ぎ', sh: 'し', j: 'じ', ch: 'ち', ny: 'に', hy: 'ひ', by: 'び', py: 'ぴ', my: 'み', ry: 'り' };
  for (const [c, k] of Object.entries(pal)) { m[c + 'a'] = k + 'ゃ'; m[c + 'u'] = k + 'ゅ'; m[c + 'o'] = k + 'ょ'; if (c === 'sh' || c === 'j' || c === 'ch') m[c + 'e'] = k + 'ぇ'; }
  for (const k of Object.keys(m)) m[k + '̥'] = m[k];
  return m;
})();

// ------------------------------------------------------------ frame state + animation
function stateAt(r, t) {
  const i = Math.min(r.nF - 1, Math.max(0, Math.round(t * r.frameRate)));
  return { area: r.areas.subarray(i * N_ORAL, (i + 1) * N_ORAL), velum: r.velum[i], Po: r.Po[i], Pl: r.Pl[i], vib: r.vib[i] };
}
const neutral = { area: vowelArea(DEFAULT_PARAMS.vowels.a.q.map((x) => x * 0.3), 2.5), velum: 0.3, Po: 0, Pl: 0, vib: 0 };

const cv = { tract: $('tract'), tube: $('tube'), glot: $('glot'), sono: $('sono') };
const cx = Object.fromEntries(Object.entries(cv).map(([k, c]) => [k, c.getContext('2d')]));

function fitCanvas(c) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = c.clientWidth, h = Math.round(w * (c.height / c.width));
  if (c._w !== w) {
    c._w = w; c._ratio = c._ratio || c.height / c.width;
    const ratio = c.id === 'sono' ? Math.max(c._ratio, 170 / w) : c._ratio;
    c.width = Math.round(w * dpr); c.height = Math.round(w * ratio * dpr);
  }
  void h;
  return [c.width, c.height];
}

function frame() {
  const t = playing && audioCtx ? audioCtx.currentTime - playStart : null;
  const r = current;
  const T = r ? r.audio.length / r.sr : 0;
  if (playing && t > T + 0.05) playing = false;
  if (live.on) {
    const ls = { area: live.area, velum: live.velum, Po: live.Po, Pl: 8 * 980, vib: live.vib };
    drawTract(cx.tract, ...fitCanvas(cv.tract), ls);
    drawTube(cx.tube, ...fitCanvas(cv.tube), ls);
    drawGlot(cx.glot, ...fitCanvas(cv.glot), r, null);
    drawSono(cx.sono, ...fitCanvas(cv.sono), r, null);
    rafId = requestAnimationFrame(frame);
    return;
  }
  const st = r ? stateAt(r, t === null ? T : t) : neutral;
  const s0 = (r && t === null) ? stateAt(r, T) : st;
  drawTract(cx.tract, ...fitCanvas(cv.tract), playing ? st : s0);
  drawTube(cx.tube, ...fitCanvas(cv.tube), playing ? st : s0);
  drawGlot(cx.glot, ...fitCanvas(cv.glot), r, playing ? t : null);
  drawSono(cx.sono, ...fitCanvas(cv.sono), r, playing ? t : null);
  if (playing) rafId = requestAnimationFrame(frame); else rafId = 0;
}
function redraw() { if (!rafId) frame(); }

function play() {
  if (!current) return;
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  const buf = audioCtx.createBuffer(1, current.audio.length, current.sr);
  buf.copyToChannel(current.audio, 0);
  const src = audioCtx.createBufferSource(); src.buffer = buf; src.connect(audioCtx.destination);
  playStart = audioCtx.currentTime + 0.05;
  src.start(playStart);
  playing = true;
  if (!rafId) rafId = requestAnimationFrame(frame);
}

function say() {
  if (live.on) liveStop();
  const text = $('text').value.trim();
  if (!text) { $('status').textContent = 'かなを入力してください。'; return; }
  $('status').textContent = '';
  $('sayBtn').disabled = true; $('sayBtn').textContent = '計算中';
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  const id = ++reqId;
  worker.postMessage({ id, text, useLearned: $('learned').checked, rate: parseFloat($('rate').value), pitch: parseFloat($('pitch').value) });
}
worker.onmessage = (e) => {
  const r = e.data;
  if (r.id !== reqId) return;
  $('sayBtn').disabled = false; $('sayBtn').textContent = '話す';
  if (r.error) {
    $('status').textContent = r.error === 'empty' ? 'かなが見つかりません。ひらがなかカタカナで入力してください。' : '計算できませんでした: ' + r.error;
    return;
  }
  current = r;
  buildSono(r);
  play();
};

// ------------------------------------------------------------ live mode (AudioWorklet)
const LEARNED_P = mergeParams(typeof LEARNED_APP !== 'undefined' ? LEARNED_APP : {});
const live = { on: false, node: null, ctx: null, area: Float64Array.from(vowelArea(LEARNED_P.vowels.a.q, LEARNED_P.vowels.a.lip)), velum: 0, Po: 0, vib: 0 };
async function liveStart() {
  if (!live.ctx) {
    live.ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
    try {
      const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'text/javascript' }));
      await live.ctx.audioWorklet.addModule(url);
      live.node = new AudioWorkletNode(live.ctx, 'tube-processor', { outputChannelCount: [1], processorOptions: { k: LEARNED_P.synth || {} } });
      live.node.port.onmessage = (e) => { live.Po = e.data.Po; live.vib = e.data.vib; };
    } catch (err) {
      // e.g. opened from a local file: run the same model on the main thread instead
      const tube = new LiveTube(LEARNED_P.synth || {});
      const sp = live.ctx.createScriptProcessor(1024, 0, 1);
      sp.onaudioprocess = (e) => { const o = e.outputBuffer.getChannelData(0); tube.process(o); const s = tube.status(); live.Po = s.Po; live.vib = s.vib; };
      live.node = { port: { postMessage: (d) => tube.set(d) }, connect: (dst) => sp.connect(dst) };
    }
    live.node.connect(live.ctx.destination);
  }
  await live.ctx.resume();
  live.on = true; playing = false;
  liveSend();
  $('liveBtn').textContent = '止める'; $('liveBtn').setAttribute('aria-pressed', 'true');
  if (!rafId) rafId = requestAnimationFrame(frame);
}
function liveStop() {
  live.on = false;
  if (live.node) live.node.port.postMessage({ Pl: 0 });
  $('liveBtn').textContent = '鳴らす'; $('liveBtn').setAttribute('aria-pressed', 'false');
}
function liveSend() {
  if (!live.node) return;
  live.node.port.postMessage({ area: live.area, velum: live.velum, Pl: live.on ? LEARNED_P.glottis.Pl * 980 : 0,
    f0: LEARNED_P.f0.base * 1.1 * parseFloat($('pitch').value), voice: 1, Rd: LEARNED_P.glottis.Rd });
}
$('liveBtn').addEventListener('click', () => (live.on ? liveStop() : liveStart()));
$('pitch').addEventListener('input', liveSend);
// vowel shapes learned by the model
for (const [label, key] of [['あ', 'a'], ['い', 'i'], ['う', 'u'], ['え', 'e'], ['お', 'o'], ['ん', 'N']]) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
  b.addEventListener('click', () => {
    if (key === 'N') {
      const A = vowelArea(LEARNED_P.vowels.u.q, LEARNED_P.vowels.u.lip);
      for (let i = 26; i < 34; i++) A[i] = 0; live.area = A; live.velum = LEARNED_P.N.velum;
    } else { live.area = Float64Array.from(vowelArea(LEARNED_P.vowels[key].q, LEARNED_P.vowels[key].lip)); live.velum = 0; }
    if (!live.on) liveStart(); else liveSend();
    redraw();
  });
  $('vowelChips').appendChild(b);
}
// drag on the straight tube to reshape it
let dragging = false;
function tubeEdit(ev) {
  const c = cv.tube, rect = c.getBoundingClientRect();
  const W = rect.width, H = rect.height;
  const x0 = 24 * W / c.width * (c.width / W), x1 = W - 24 * W / c.width * (c.width / W);
  const px = ev.clientX - rect.left, py = ev.clientY - rect.top;
  const i0 = (px - x0) / ((x1 - x0) / N_ORAL);
  const r = Math.abs(py - H * 0.52) / ((H * 0.40) / 2.0);  // cm
  const A = Math.min(10, Math.PI * r * r);
  for (let i = 0; i < N_ORAL; i++) {
    const w = Math.exp(-0.5 * ((i - i0) / 1.6) ** 2);
    if (w > 0.02) live.area[i] = live.area[i] + w * (A - live.area[i]);
  }
  liveSend(); redraw();
}
cv.tube.addEventListener('pointerdown', (e) => { dragging = true; cv.tube.setPointerCapture(e.pointerId); if (!live.on) liveStart(); tubeEdit(e); });
cv.tube.addEventListener('pointermove', (e) => { if (dragging) tubeEdit(e); });
cv.tube.addEventListener('pointerup', () => { dragging = false; });

$('sayForm').addEventListener('submit', (e) => { e.preventDefault(); say(); });
const chips = $('chips');
for (const ex of EXAMPLES) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = ex;
  b.addEventListener('click', () => { $('text').value = ex; say(); });
  chips.appendChild(b);
}
window.addEventListener('resize', redraw);
redraw();
