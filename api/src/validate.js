// Strict validation of an anonymous listening-test submission.
// Pure functions (no Workers APIs) so they run in Node tests too. The manifests are passed in.
//
// Accepted body (everything else is rejected):
//   { schema: 1, test: 'listen1'|'listen2', submission_id: <uuid v4>, stim: <string>,
//     survey: null | {device?, noise?, hearing?, native?}, result: {...} }
// result follows the pages' "JSONでダウンロード" format without the date fields.

export const SURVEY = {
  device: ['earphones', 'headphones', 'speaker', 'other'],
  noise: ['quiet', 'some', 'noisy'],
  hearing: ['normal', 'slight', 'impaired'],
  native: ['yes', 'no'],
};
const VOICE1 = { A: '物理の管（学習前）', B: '物理の管（学習後）', C: '録音から作った合成音' };
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

class Invalid extends Error {}
const fail = (why) => { throw new Invalid(why); };
const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const keysExactly = (o, keys, why) => {
  if (!isObj(o)) fail(why);
  const k = Object.keys(o);
  if (k.length !== keys.length || !keys.every((x) => Object.prototype.hasOwnProperty.call(o, x))) fail(why);
};
const int = (v, lo, hi, why) => { if (!Number.isInteger(v) || v < lo || v > hi) fail(why); };
const bool = (v, why) => { if (typeof v !== 'boolean') fail(why); };
const isPerm = (vals, from, n) => vals.length === n && new Set(vals).size === n && vals.every((v) => Number.isInteger(v) && v >= from && v < from + n);

export const stimId = (test, manifest) => `${test}-seed${manifest.seed}`;

function survey(s) {
  if (s === null) return;
  if (!isObj(s)) fail('survey');
  for (const [k, v] of Object.entries(s)) {
    if (!SURVEY[k]) fail('survey_key');
    if (v !== null && !SURVEY[k].includes(v)) fail('survey_value');
  }
}

function listen1(r, m) {
  keysExactly(r, ['rot', 'summary', 'items'], 'result_keys');
  int(r.rot, 0, 2, 'rot');
  const N = m.words.length;
  if (!Array.isArray(r.items) || r.items.length !== N) fail('items_len');
  const KEYS = ['order', 'voice', 'code', 'i', 'word', 'reading', 'heard', 'unintelligible', 'correct', 'naturalness', 'plays', 'ms'];
  const by = { A: [0, 0, 0, 0], B: [0, 0, 0, 0], C: [0, 0, 0, 0] };
  for (const it of r.items) {
    keysExactly(it, KEYS, 'item_keys');
    int(it.i, 0, N - 1, 'item_i');
    int(it.order, 1, N, 'item_order');
    const code = 'ABC'[(it.i + r.rot) % 3];
    if (it.code !== code || it.voice !== VOICE1[code]) fail('item_voice');
    const w = m.words[it.i];
    if (it.word !== w.w || it.reading !== w.r) fail('item_word');
    if (typeof it.heard !== 'string' || it.heard.length > 40 || /[\u0000-\u001f\u007f]/.test(it.heard)) fail('item_heard');
    bool(it.unintelligible, 'item_unint'); if (it.unintelligible !== (it.heard === '')) fail('item_unint');
    bool(it.correct, 'item_correct');
    if (it.naturalness !== null) int(it.naturalness, 1, 5, 'item_nat');
    int(it.plays, 0, 999, 'item_plays');
    int(it.ms, 0, 3600000, 'item_ms');
    const b = by[code]; b[0]++; b[1] += it.correct; if (it.naturalness) { b[2] += it.naturalness; b[3]++; }
  }
  if (!isPerm(r.items.map((x) => x.i), 0, N) || !isPerm(r.items.map((x) => x.order), 1, N)) fail('items_perm');
  if (!Array.isArray(r.summary) || r.summary.length !== 3) fail('summary');
  r.summary.forEach((s, k) => {
    keysExactly(s, ['voice', 'code', 'correct', 'total', 'naturalness_mean'], 'summary_keys');
    const c = 'ABC'[k], [n, ok, sum, cnt] = by[c];
    if (s.code !== c || s.voice !== VOICE1[c] || s.total !== n || s.correct !== ok) fail('summary_counts');
    const mean = cnt ? Math.round((sum / cnt) * 10) / 10 : null;
    if (mean === null ? s.naturalness_mean !== null : !(typeof s.naturalness_mean === 'number' && Math.abs(s.naturalness_mean - mean) < 0.051)) fail('summary_mean');
  });
  const flags = [];
  if (r.items.reduce((a, x) => a + x.ms, 0) < 120000) flags.push('fast');
  if (r.items.some((x) => x.plays === 0)) flags.push('noplay');
  if (r.items.filter((x) => x.unintelligible).length > 30) flags.push('many_unintelligible');
  return flags;
}

function listen2(r, m) {
  keysExactly(r, ['summary', 'items'], 'result_keys');
  const N = m.items.length, V = Object.keys(m.variants);
  if (!Array.isArray(r.items) || r.items.length !== N) fail('items_len');
  const KEYS = ['order', 'i', 'word', 'variant', 'label', 'a_is_base', 'choice', 'pick', 'playsA', 'playsB', 'ms'];
  const cnt = Object.fromEntries(V.map((v) => [v, [0, 0]]));
  for (const it of r.items) {
    keysExactly(it, KEYS, 'item_keys');
    int(it.i, 0, N - 1, 'item_i');
    int(it.order, 1, N, 'item_order');
    const mi = m.items[it.i];
    if (it.word !== mi.w || it.variant !== mi.v || it.label !== m.variants[mi.v].label) fail('item_word');
    bool(it.a_is_base, 'item_ab');
    if (it.choice !== 'A' && it.choice !== 'B') fail('item_choice');
    const pick = (it.choice === 'A') === it.a_is_base ? 'base' : 'variant';
    if (it.pick !== pick) fail('item_pick');
    int(it.playsA, 0, 999, 'item_plays'); int(it.playsB, 0, 999, 'item_plays');
    int(it.ms, 0, 3600000, 'item_ms');
    cnt[it.variant][0]++; if (pick === 'variant') cnt[it.variant][1]++;
  }
  if (!isPerm(r.items.map((x) => x.i), 0, N) || !isPerm(r.items.map((x) => x.order), 1, N)) fail('items_perm');
  if (!Array.isArray(r.summary) || r.summary.length !== V.length) fail('summary');
  r.summary.forEach((s, k) => {
    keysExactly(s, ['variant', 'label', 'chose_variant', 'total'], 'summary_keys');
    const v = V[k];
    if (s.variant !== v || s.label !== m.variants[v].label || s.total !== cnt[v][0] || s.chose_variant !== cnt[v][1]) fail('summary_counts');
  });
  const flags = [];
  if (r.items.reduce((a, x) => a + x.ms, 0) < 60000) flags.push('fast');
  if (r.items.some((x) => x.playsA === 0 || x.playsB === 0)) flags.push('noplay');
  return flags;
}

// -> { ok: true, flags } or { ok: false, error }
export function validate(body, manifests) {
  try {
    keysExactly(body, ['schema', 'test', 'submission_id', 'stim', 'survey', 'result'], 'keys');
    if (body.schema !== 1) fail('schema');
    if (body.test !== 'listen1' && body.test !== 'listen2') fail('test');
    if (typeof body.submission_id !== 'string' || !UUID4.test(body.submission_id)) fail('submission_id');
    const m = manifests[body.test];
    if (body.stim !== stimId(body.test, m)) fail('stim');
    survey(body.survey);
    const flags = body.test === 'listen1' ? listen1(body.result, m) : listen2(body.result, m);
    return { ok: true, flags };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, error: e.message };
    throw e;
  }
}

export const receipt = (id) => id.replace(/-/g, '').slice(0, 8).toUpperCase();
