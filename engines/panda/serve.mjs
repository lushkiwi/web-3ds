// SPDX-License-Identifier: GPL-3.0-or-later
// web-3ds: static server for the Panda3DS web player (build/panda) with COOP/COEP, Range requests and the page's report sinks.
//   node engines/panda/serve.mjs [port=8767]
//   http://127.0.0.1:8767/web/index.html                     clean player (open your own file)
//   http://127.0.0.1:8767/web/index.html?rom=/test-roms/x.3dsx  boot a file served from test-roms/
// Routes: /            -> build/panda/            (web/index.html loads ../build-core/AlberWeb.js)
//         /test-roms/  -> test-roms/              (homebrew for tests)
//         POST /live, /report, /report-png -> build/panda/results/reports/ (the page's own telemetry, only sent on 127.0.0.1)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SITE = path.join(ROOT, 'build/panda');
const ROMS = path.join(ROOT, 'test-roms');
const REPORTS = path.join(SITE, 'results/reports');
const port = +(process.argv[2] || 8767);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.css': 'text/css' };

function resolve(urlPath) {
  const p = decodeURIComponent(urlPath.split('?')[0]);
  const [base, rel] = p.startsWith('/test-roms/') ? [ROMS, p.slice('/test-roms/'.length)] : [SITE, p.slice(1)];
  const full = path.resolve(base, rel || 'index.html');
  return full.startsWith(base) ? full : null;
}

http.createServer((req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Accept-Ranges', 'bytes');
  if (req.method === 'POST') {
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const u = new URL(req.url, 'http://x'), name = (u.searchParams.get('name') || 'run').replace(/[^\w.-]/g, '_'), body = Buffer.concat(chunks);
      fs.mkdirSync(REPORTS, { recursive: true });
      if (u.pathname === '/live') fs.appendFileSync(path.join(REPORTS, `live-${name}.jsonl`), Buffer.concat([body, Buffer.from('\n')]));
      else if (u.pathname === '/report-png') fs.writeFileSync(path.join(REPORTS, `${name}.png`), body);
      else if (u.pathname === '/report') fs.writeFileSync(path.join(REPORTS, `${name}.json`), body);
      res.writeHead(204); res.end();
    });
    return;
  }
  if (req.url === '/' ) { res.writeHead(302, { Location: '/web/index.html' }); res.end(); return; }
  const file = resolve(req.url);
  let st; try { st = file && fs.statSync(file); } catch { st = null; }
  if (!st || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if (range) {   // the page reads big images in 1 MB pieces (lazy=1)
    let a = range[1] ? +range[1] : Math.max(0, st.size - +range[2]), b = range[1] && range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
    if (a >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file, { start: a, end: b }).pipe(res); return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`panda web player: http://127.0.0.1:${port}/web/index.html  (site ${SITE}, roms ${ROMS})`));
