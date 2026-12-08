// Renders speech off the main thread: kana -> utterance -> physical synthesis.
import { speak, mergeParams } from '../src/core/speak.js';
import { kanaToUtt } from '../src/core/kana.js';
import { N_ORAL } from '../src/core/synth.js';

/* global LEARNED */
const learned = typeof LEARNED !== 'undefined' ? LEARNED : {};

function spectrogram(x, sr, hop, nfft, fmax) {
  const nFr = Math.max(1, Math.floor((x.length - nfft) / hop) + 1);
  const bins = Math.floor(fmax / (sr / nfft));
  const out = new Float32Array(nFr * bins);
  const win = new Float32Array(nfft);
  for (let i = 0; i < nfft; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / nfft);
  const re = new Float32Array(nfft), im = new Float32Array(nfft);
  const levels = Math.log2(nfft);
  const rev = new Uint32Array(nfft);
  for (let i = 0; i < nfft; i++) { let r = 0; for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b); rev[i] = r; }
  for (let f = 0; f < nFr; f++) {
    for (let i = 0; i < nfft; i++) { const s = x[f * hop + rev[i]] * win[rev[i]]; re[i] = s; im[i] = 0; }
    // pre-emphasis in the spectrum domain is applied later
    for (let size = 2; size <= nfft; size <<= 1) {
      const half = size >> 1, step = -2 * Math.PI / size;
      for (let i = 0; i < nfft; i += size) {
        for (let j = 0; j < half; j++) {
          const a = step * j, c = Math.cos(a), s = Math.sin(a);
          const k = i + j, l = k + half;
          const tr = re[l] * c - im[l] * s, ti = re[l] * s + im[l] * c;
          re[l] = re[k] - tr; im[l] = im[k] - ti; re[k] += tr; im[k] += ti;
        }
      }
    }
    for (let b = 0; b < bins; b++) {
      const p = re[b] * re[b] + im[b] * im[b];
      const emph = 1 + (b * sr / nfft) / 1000; // +6 dB/oct-ish tilt so formants show
      out[f * bins + b] = 10 * Math.log10(p * emph * emph + 1e-12);
    }
  }
  return { data: out, nFr, bins };
}

self.onmessage = (e) => {
  const { id, text, useLearned, rate, pitch } = e.data;
  try {
    const utt = kanaToUtt(text);
    const n = utt.groups.reduce((a, g) => a + g.reduce((b, p) => b + p.moras.length, 0), 0);
    if (n === 0) { self.postMessage({ id, error: 'empty' }); return; }
    const P = mergeParams(useLearned ? learned : {});
    P.rate = (P.rate || 1) * (rate || 1);
    P.f0.base = P.f0.base * (pitch || 1);
    const r = speak(utt, P, { diag: true });
    const audio = r.audio;
    let peak = 1e-9; for (const s of audio) peak = Math.max(peak, Math.abs(s));
    for (let i = 0; i < audio.length; i++) audio[i] *= 0.8 / peak;
    const nF = r.frames.length;
    const areas = new Float32Array(nF * N_ORAL), velum = new Float32Array(nF), f0 = new Float32Array(nF),
      voice = new Float32Array(nF), Po = new Float32Array(nF), Pl = new Float32Array(nF), vib = new Float32Array(nF);
    const spf = r.sr / P.frameRate;
    r.frames.forEach((f, i) => {
      areas.set(f.area, i * N_ORAL); velum[i] = f.velum; f0[i] = f.f0; voice[i] = f.voice; Pl[i] = f.Pl;
      const k = Math.min(audio.length - 1, Math.floor(i * spf));
      Po[i] = r.diag.Po[k] || 0; vib[i] = r.diag.vib[k] || 0;
    });
    const spec = spectrogram(audio, r.sr, 240, 1024, 7000);
    self.postMessage({ id, audio, sr: r.sr, frameRate: P.frameRate, nF, areas, velum, f0, voice, Po, Pl, vib,
      spans: r.score.moraSpans, spec, accentBase: P.f0.base },
    [audio.buffer, areas.buffer, velum.buffer, f0.buffer, voice.buffer, Po.buffer, Pl.buffer, vib.buffer, spec.data.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
