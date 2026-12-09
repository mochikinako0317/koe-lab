// Shared by the listening tests: the optional questions and anonymous sending to koe-listen-api.
// Nothing identifying is sent (see docs/listen-api-design.md).

const API_DEFAULT = 'https://koe-listen-api.battlecatsgachasim.workers.dev/v1/responses';
export function apiUrl() {
  // another API only for local testing
  const q = new URLSearchParams(location.search).get('api');
  return q && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? q : API_DEFAULT;
}
// pages inside claude.ai cannot reach other hosts; they keep copy / download only
export const canSend = () => !window.claude;

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const QUESTIONS = [
  { key: 'device', q: 'どの機器で聞きましたか', opts: [['earphones', 'イヤホン'], ['headphones', 'ヘッドホン'], ['speaker', 'スマートフォンやパソコンのスピーカー'], ['other', 'その他']] },
  { key: 'noise', q: '周りの音はどうでしたか', opts: [['quiet', '静か'], ['some', '少し音があった'], ['noisy', 'うるさかった']] },
  { key: 'hearing', q: 'ご自分の聴力はどうですか', opts: [['normal', '問題ない'], ['slight', '少し聞こえにくい'], ['impaired', '聞こえにくい']] },
  { key: 'native', q: '日本語はあなたの母語ですか', opts: [['yes', 'はい'], ['no', 'いいえ']] },
];

// radio groups with a pre-selected "答えない"; returns () => {device, noise, hearing, native} (null = not answered)
export function buildSurvey(root, initial = {}) {
  root.textContent = '';
  for (const { key, q, opts } of QUESTIONS) {
    const fs = document.createElement('fieldset');
    const lg = document.createElement('legend'); lg.textContent = q; fs.appendChild(lg);
    for (const [val, label] of [...opts, ['', '答えない']]) {
      const lab = document.createElement('label');
      const r = document.createElement('input');
      r.type = 'radio'; r.name = 'sv-' + key; r.value = val;
      r.checked = (initial[key] ?? '') === val;
      lab.append(r, document.createTextNode(label));
      fs.appendChild(lab);
    }
    root.appendChild(fs);
  }
  return () => Object.fromEntries(QUESTIONS.map(({ key }) => {
    const v = root.querySelector(`input[name="sv-${key}"]:checked`)?.value || '';
    return [key, v || null];
  }));
}

// -> {kind: 'ok'|'retry'|'rate'|'closed'|'invalid', receipt?}
export async function send(payload) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(apiUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ctl.signal });
    let j = null; try { j = await r.json(); } catch {}
    if (r.ok && j && j.ok) return { kind: 'ok', receipt: j.receipt };
    if (r.status === 429) return { kind: 'rate' };
    if (r.status === 503 && j && j.error === 'closed') return { kind: 'closed' };
    if (r.status === 400 || r.status === 413 || r.status === 415) return { kind: 'invalid' };
    return { kind: 'retry' };
  } catch { return { kind: 'retry' }; }
  finally { clearTimeout(timer); }
}

export const MESSAGES = {
  sending: '送信しています…',
  ok: '送信しました。ご協力ありがとうございました。',
  retry: '送信できませんでした。通信を確認して、もう一度送ってください。',
  rate: '送信が混み合っています。1 分ほど待ってから、もう一度送ってください。',
  closed: '回答の受け付けを終了しています。お手数ですが、下のボタンで結果をコピーして送ってください。',
  invalid: '回答をうまく送れませんでした。お手数ですが、下のボタンで結果をコピーして送ってください。',
};

export const SURVEY_CSS = `
  fieldset { border: 0; border-top: 1px solid var(--grid); margin: 0; padding: 14px 0 10px; }
  legend { font: 700 1rem var(--mincho); padding: 0; margin-bottom: 6px; }
  fieldset label { display: flex; align-items: center; gap: 10px; min-height: 44px; cursor: pointer; }
  fieldset input { width: 20px; height: 20px; accent-color: var(--ink); margin: 0; }
  .status { margin: 0 0 12px; font-weight: 700; }
  .status.bad { color: var(--pen); }
  .receipt { margin: 0 0 4px; }
  #fallback { margin-top: 18px; }
`;
