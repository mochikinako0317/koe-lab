// Batch renderer. stdin/argv JSON: {params?:{...overrides}, items:[{utt, out}]} -> wav files
import fs from 'fs';
import { speak, mergeParams } from '../src/core/speak.js';
import { encodeWav, normalize } from '../src/core/wav.js';
const job = JSON.parse(fs.readFileSync(process.argv[2] || 0, 'utf8'));
const P = mergeParams(job.params);
for (const it of job.items) {
  const { audio, sr } = speak(it.utt, P);
  normalize(audio, 0.8);
  fs.writeFileSync(it.out, encodeWav(audio, sr));
}
console.log('ok', job.items.length);
