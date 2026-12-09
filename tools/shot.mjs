// node tools/shot.mjs [width] [delayMs] [out.png] — screenshot of web/dist via Playwright (borrowed install)
const { chromium } = await import(process.env.PLAYWRIGHT_MJS || 'playwright');   // any Playwright install
const W = parseInt(process.argv[2] || '1280'), delay = parseInt(process.argv[3] || '700'), out = process.argv[4] || 'out/shot.png';
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: W, height: 900 }, colorScheme: process.env.SCHEME || 'light' });
const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('file://' + process.cwd() + '/web/dist/index.html');
await p.click('#sayBtn');
await p.waitForTimeout(delay);
await p.screenshot({ path: out, fullPage: true });
console.log('errors:', errs.length ? errs : 'none');
await b.close();
