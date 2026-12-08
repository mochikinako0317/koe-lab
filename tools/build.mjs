// Bundle the web app into a single self-contained HTML file: web/dist/index.html
import * as esbuild from 'esbuild';
import fs from 'fs';
const LP = process.env.LEARNED || 'params/learned.json';
const learned = fs.existsSync(LP) ? fs.readFileSync(LP, 'utf8') : '{}';
const w = await esbuild.build({ entryPoints: ['web/worker.js'], bundle: true, format: 'iife', minify: true, write: false,
  define: { LEARNED: learned } });
const workerSrc = w.outputFiles[0].text;
const wl = await esbuild.build({ entryPoints: ['web/worklet.js'], bundle: true, format: 'iife', minify: true, write: false });
const a = await esbuild.build({ entryPoints: ['web/app.js'], bundle: true, format: 'iife', minify: true, write: false,
  define: { WORKER_SRC: JSON.stringify(workerSrc), WORKLET_SRC: JSON.stringify(wl.outputFiles[0].text), LEARNED_APP: learned } });
let html = fs.readFileSync('web/index.html', 'utf8');
html = html.replace('<script type="module" src="./app.js"></script>', () => `<script>${a.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script>`);
fs.mkdirSync('web/dist', { recursive: true });
fs.writeFileSync('web/dist/index.html', html);
console.log('web/dist/index.html', (html.length / 1024).toFixed(0), 'KB');
