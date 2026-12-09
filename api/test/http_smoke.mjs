// node test/http_smoke.mjs http://localhost:8787   — against `wrangler dev --local` (DEV=1 in .dev.vars)
import fs from 'fs';
import crypto from 'crypto';
const API = (process.argv[2] || 'http://localhost:8787') + '/v1/responses';
const ORIGIN = process.argv[3] || 'http://localhost:5500';
const m1 = JSON.parse(fs.readFileSync(new URL('../../web/listen/manifest.json', import.meta.url)));
const NAMES = { A: '物理の管（学習前）', B: '物理の管（学習後）', C: '録音から作った合成音' };
function sub1(id) {
  const rot = 2, by = { A: [0, 0, 0, 0], B: [0, 0, 0, 0], C: [0, 0, 0, 0] };
  const items = m1.words.map((w, k) => { const c = 'ABC'[(w.i + rot) % 3]; by[c][0]++; by[c][1]++; by[c][2] += 3; by[c][3]++;
    return { order: k + 1, voice: NAMES[c], code: c, i: w.i, word: w.w, reading: w.r, heard: w.r, unintelligible: false, correct: true, naturalness: 3, plays: 1, ms: 4000 }; });
  return { schema: 1, test: 'listen1', submission_id: id, stim: 'listen1-seed2026', survey: null,
    result: { rot, summary: [...'ABC'].map((c) => ({ voice: NAMES[c], code: c, correct: by[c][1], total: by[c][0], naturalness_mean: 3 })), items } };
}
const post = async (body, h = {}) => {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...h }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return [r.status, await r.text(), r.headers.get('access-control-allow-origin')];
};
const id = crypto.randomUUID();
const out = [];
out.push(['new', ...(await post(sub1(id)))]);
out.push(['resend', ...(await post(sub1(id)))]);
out.push(['bad origin', ...(await post(sub1(crypto.randomUUID()), { Origin: 'https://evil.example' }))]);
out.push(['invalid', ...(await post({ ...sub1(crypto.randomUUID()), schema: 9 }))]);
out.push(['not json', ...(await post('{x'))]);
out.push(['too large', ...(await post('x'.repeat(40000)))]);
out.push(['content type', ...(await post(sub1(crypto.randomUUID()), { 'Content-Type': 'text/plain' }))]);
let pre = await fetch(API, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' } });
out.push(['preflight', pre.status, '', pre.headers.get('access-control-allow-origin')]);
pre = await fetch(API, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
out.push(['preflight evil', pre.status, '', pre.headers.get('access-control-allow-origin')]);
out.push(['GET', (await fetch(API)).status]);
out.push(['other path', (await fetch(API.replace('/v1/responses', '/x'))).status]);
for (let k = 0; k < 3; k++) out.push(['burst ' + k, ...(await post(sub1(crypto.randomUUID())))]);
for (const o of out) console.log(o.map((x) => (typeof x === 'string' ? x.slice(0, 70) : x)).join(' | '));
