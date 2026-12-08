// node tools/diag.mjs utt.json out.f32  -> writes audio + diag channels (interleaved: audio, Po, Ug, fric, vib)
import fs from 'fs';
import { speak, mergeParams } from '../src/core/speak.js';
const u = JSON.parse(fs.readFileSync(process.argv[2]));
const P = mergeParams(process.argv[4] ? JSON.parse(fs.readFileSync(process.argv[4])) : {});
const r = speak(u, P, { diag: true });
const n = r.audio.length, o = new Float32Array(n * 5);
for (let i = 0; i < n; i++) { o[i*5] = r.audio[i]; o[i*5+1] = r.diag.Po[i]; o[i*5+2] = r.diag.Ug[i]; o[i*5+3] = r.diag.fric[i]; o[i*5+4] = r.diag.vib[i]; }
fs.writeFileSync(process.argv[3], Buffer.from(o.buffer));
fs.writeFileSync(process.argv[3] + '.json', JSON.stringify(r.score.moraSpans));
