const { chromium } = await import(process.env.PLAYWRIGHT_MJS || 'playwright');   // any Playwright install
import fs from 'fs'; import path from 'path';
const root = new URL('../web/listen', import.meta.url).pathname;
const b = await chromium.launch();
for (const [W, scheme] of [[1280, 'light'], [390, 'dark']]) {
  const p = await b.newPage({ viewport: { width: W, height: 860 }, colorScheme: scheme });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  let wavs = 0;
  await p.route('https://koe.test/**', (r) => {
    const f = path.join(root, new URL(r.request().url()).pathname.replace(/^\//, '') || 'index.html');
    if (f.endsWith('.wav')) wavs++;
    const ct = f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : 'audio/wav';
    fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: ct }) : r.fulfill({ status: 404 });
  });
  await p.goto('https://koe.test/index.html');
  await p.screenshot({ path: `out/listen_intro_${W}.png` });
  await p.click('#startBtn');
  for (let k = 0; k < 3; k++) {
    await p.waitForTimeout(300);
    await p.fill('#ans', 'てすと');
    await p.click(`#scale button:nth-child(${k + 2})`);
    if (k === 1) await p.screenshot({ path: `out/listen_trial_${W}.png` });
    await p.click('#nextBtn');
  }
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('koe-listen')));
  console.log(W, 'trials', st.trials.length, JSON.stringify(st.trials[0]), 'wav requests', wavs, 'errors', errs);
  // jump to end
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('koe-listen')); while (s.trials.length < 60) s.trials.push({ i: s.order[s.trials.length], c: 'ABC'[(s.order[s.trials.length] + s.rot) % 3], text: '', nat: 3, plays: 1, ms: 1 }); s.done = true; localStorage.setItem('koe-listen', JSON.stringify(s)); });
  await p.reload(); await p.waitForTimeout(500);
  await p.screenshot({ path: `out/listen_done_${W}.png`, fullPage: true });
}
await b.close();
