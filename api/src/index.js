// koe-listen-api: stores anonymous listening-test answers in D1.
//
//   POST /v1/responses   (from the GitHub Pages test pages only; see ../../docs/listen-api-design.md)
//
// Privacy: nothing about the sender is stored — no IP, User-Agent, cookie or time of day, only the UTC date.
// The IP is used only transiently, hashed with a secret daily salt, as the key of the per-sender rate limiter.
// Do not add console.log of requests here (Workers Logs are off in wrangler.toml).
// There is deliberately no read endpoint: the data are read by the admin with `wrangler d1 execute`.
import m1 from '../../web/listen/manifest.json';
import m2 from '../../web/listen2/manifest.json';
import { validate, receipt } from './validate.js';

const MANIFESTS = { listen1: m1, listen2: m2 };
const MAX_BODY = 32 * 1024;
const DAILY_CAP = 500, TOTAL_CAP = 5000;

function allowedOrigin(origin, env) {
  if (!origin) return null;
  const list = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes(origin)) return origin;
  if (env.DEV === '1' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function reply(status, body, origin) {
  const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (origin) { h['Access-Control-Allow-Origin'] = origin; h['Vary'] = 'Origin'; }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: h });
}

// read at most `cap` bytes of the body; null if it is longer
async function readCapped(request, cap) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > cap) return null;
  if (!request.body) return '';
  const reader = request.body.getReader(), chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > cap) { reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const buf = new Uint8Array(n); let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.byteLength; }
  return new TextDecoder().decode(buf);
}

async function senderKey(request, env, day) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const data = new TextEncoder().encode(`${ip}|${env.RL_SALT || ''}|${day}`);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function submit(request, env, origin) {
  if (!(request.headers.get('Content-Type') || '').toLowerCase().startsWith('application/json')) return reply(415, { ok: false, error: 'content_type' }, origin);
  const text = await readCapped(request, MAX_BODY);
  if (text === null) return reply(413, { ok: false, error: 'too_large' }, origin);
  let body;
  try { body = JSON.parse(text); } catch { return reply(400, { ok: false, error: 'json' }, origin); }
  const v = validate(body, MANIFESTS);
  if (!v.ok) return reply(400, { ok: false, error: v.error }, origin);
  const id = body.submission_id, rc = receipt(id);

  // a resend of something already saved is a success (also when limits would refuse new answers)
  const dup = await env.DB.prepare('SELECT 1 FROM responses WHERE submission_id = ?1').bind(id).first();
  if (dup) return reply(200, { ok: true, duplicate: true, receipt: rc }, origin);

  const day = new Date().toISOString().slice(0, 10);
  if (env.RL) {
    const { success } = await env.RL.limit({ key: await senderKey(request, env, day) });
    if (!success) return reply(429, { ok: false, error: 'rate' }, origin);
  }
  const c = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM responses WHERE received_on = ?1) AS today, (SELECT COUNT(*) FROM responses) AS total').bind(day).first();
  if (c.today >= DAILY_CAP || c.total >= TOTAL_CAP) return reply(503, { ok: false, error: 'closed' }, origin);

  const res = await env.DB.prepare(
    'INSERT INTO responses (submission_id, test, schema, stim, received_on, survey, result, flags) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(submission_id) DO NOTHING',
  ).bind(id, body.test, body.schema, body.stim, day, body.survey === null ? null : JSON.stringify(body.survey),
    JSON.stringify(body.result), v.flags.length ? v.flags.join(',') : null).run();
  if (!res.meta || res.meta.changes === 0) return reply(200, { ok: true, duplicate: true, receipt: rc }, origin);
  return reply(201, { ok: true, receipt: rc }, origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = allowedOrigin(request.headers.get('Origin'), env);
    if (url.pathname !== '/v1/responses') return reply(404, { ok: false, error: 'not_found' }, origin);
    if (request.method === 'OPTIONS') {
      if (!origin) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: {
        'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400', 'Vary': 'Origin' } });
    }
    if (request.method !== 'POST') return reply(405, { ok: false, error: 'method' }, origin);
    if (!origin) return reply(403, { ok: false, error: 'origin' }, null);
    try { return await submit(request, env, origin); }
    catch { return reply(500, { ok: false, error: 'server' }, origin); }
  },
};
