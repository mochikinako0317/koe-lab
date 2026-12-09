// node --test test/   — validation of submissions, built the way the pages build them
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { validate, receipt } from '../src/validate.js';

const m1 = JSON.parse(fs.readFileSync(new URL('../../web/listen/manifest.json', import.meta.url)));
const m2 = JSON.parse(fs.readFileSync(new URL('../../web/listen2/manifest.json', import.meta.url)));
const M = { listen1: m1, listen2: m2 };
const NAMES = { A: '物理の管（学習前）', B: '物理の管（学習後）', C: '録音から作った合成音' };
const ID = '6f1c2a9b-1234-4abc-8def-0123456789ab';

function sub1(rot = 1) {
  const by = { A: [0, 0, 0, 0], B: [0, 0, 0, 0], C: [0, 0, 0, 0] };
  const items = m1.words.map((w, k) => {
    const c = 'ABC'[(w.i + rot) % 3], heard = k % 7 === 0 ? '' : w.r, nat = k % 5 === 0 ? null : 1 + (k % 5);
    const ok = heard === w.r; const b = by[c]; b[0]++; b[1] += ok; if (nat) { b[2] += nat; b[3]++; }
    return { order: k + 1, voice: NAMES[c], code: c, i: w.i, word: w.w, reading: w.r, heard, unintelligible: !heard, correct: ok, naturalness: nat, plays: 2, ms: 5000 };
  });
  const summary = [...'ABC'].map((c) => { const [n, ok, s, m] = by[c]; return { voice: NAMES[c], code: c, correct: ok, total: n, naturalness_mean: m ? Math.round((s / m) * 10) / 10 : null }; });
  return { schema: 1, test: 'listen1', submission_id: ID, stim: 'listen1-seed2026', survey: { device: 'earphones', noise: null, hearing: 'slight', native: 'yes' }, result: { rot, summary, items } };
}
function sub2() {
  const V = Object.keys(m2.variants), cnt = Object.fromEntries(V.map((v) => [v, [0, 0]]));
  const items = m2.items.map((it, k) => {
    const ab = k % 2 === 0, choice = k % 3 ? 'A' : 'B', pick = (choice === 'A') === ab ? 'base' : 'variant';
    cnt[it.v][0]++; if (pick === 'variant') cnt[it.v][1]++;
    return { order: k + 1, i: it.i, word: it.w, variant: it.v, label: m2.variants[it.v].label, a_is_base: ab, choice, pick, playsA: 1, playsB: 1, ms: 4000 };
  });
  const summary = V.map((v) => ({ variant: v, label: m2.variants[v].label, chose_variant: cnt[v][1], total: cnt[v][0] }));
  return { schema: 1, test: 'listen2', submission_id: ID, stim: 'listen2-seed2027', survey: null, result: { summary, items } };
}
const bad = (b, why) => { const r = validate(b, M); assert.equal(r.ok, false); if (why) assert.equal(r.error, why); };

test('valid submissions pass', () => {
  for (const rot of [0, 1, 2]) assert.deepEqual(validate(sub1(rot), M), { ok: true, flags: [] });
  assert.deepEqual(validate(sub2(), M), { ok: true, flags: [] });
  assert.equal(receipt(ID), '6F1C2A9B');
});
test('flags, not rejections, for implausible answers', () => {
  const b = sub1(); b.result.items.forEach((x) => { x.ms = 100; }); b.result.items[3].plays = 0;
  assert.deepEqual(validate(b, M).flags, ['fast', 'noplay']);
});
test('structure is strict', () => {
  bad({ ...sub1(), extra: 1 }, 'keys');
  bad({ ...sub1(), schema: 2 }, 'schema');
  bad({ ...sub1(), test: 'listen3' }, 'test');
  bad({ ...sub1(), submission_id: 'abc' }, 'submission_id');
  bad({ ...sub1(), stim: 'listen1-seed1' }, 'stim');
  bad({ ...sub1(), survey: { name: 'x' } }, 'survey_key');
  bad({ ...sub1(), survey: { device: 'phone' } }, 'survey_value');
  bad({ ...sub1(), survey: 'x' }, 'survey');
  let b = sub1(); b.result.items[0].email = 'a@b'; bad(b, 'item_keys');
  b = sub1(); b.result.items.pop(); bad(b, 'items_len');
  b = sub1(); b.result.items[1].i = b.result.items[0].i; bad(b);
  b = sub1(); b.result.items[0].code = b.result.items[0].code === 'A' ? 'B' : 'A'; bad(b, 'item_voice');
  b = sub1(); b.result.items[0].word = '偽'; bad(b, 'item_word');
  b = sub1(); b.result.items[1].heard = 'あ'.repeat(41); b.result.items[1].unintelligible = false; bad(b, 'item_heard');
  b = sub1(); b.result.items[1].naturalness = 7; bad(b, 'item_nat');
  b = sub1(); b.result.summary[0].correct += 1; bad(b, 'summary_counts');
  b = sub1(); b.result.summary[1].naturalness_mean = 9; bad(b, 'summary_mean');
  b = sub2(); b.result.items[0].pick = b.result.items[0].pick === 'base' ? 'variant' : 'base'; bad(b, 'item_pick');
  b = sub2(); b.result.items[0].variant = 'rate' === b.result.items[0].variant ? 'all' : 'rate'; bad(b, 'item_word');
  b = sub2(); b.result.summary[0].chose_variant += 1; bad(b, 'summary_counts');
  bad({ ...sub2(), result: sub1().result }, 'result_keys');
  bad(null, 'keys'); bad([], 'keys');
});
