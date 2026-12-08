// SPDX-License-Identifier: GPL-3.0-or-later (web-3ds test driver)
// pickfile.mjs <port> <url> <file> <out.png> [waitSec]: sets the page's #rom-file input like a user picking a file, waits, screenshots
import fs from 'node:fs';
const [port, url, file, out, waitSec = '15'] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}`;
const tab = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const call = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.result.value;
await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await call('Page.navigate', { url });
await new Promise((r) => setTimeout(r, 4000));
console.log('before:', await ev(`document.getElementById('stats').textContent`));
const doc = (await call('DOM.getDocument')).result.root.nodeId;
const node = (await call('DOM.querySelector', { nodeId: doc, selector: '#rom-file' })).result.nodeId;
await call('DOM.setFileInputFiles', { nodeId: node, files: [file] });
await new Promise((r) => setTimeout(r, +waitSec * 1000));
console.log('after:', await ev(`document.getElementById('stats').textContent + ' | fps ' + Math.round(fpsNow) + ' | log: ' + document.getElementById('log').textContent.split('\\n').filter(l => /loading|web_load/.test(l)).join(' / ')`));
const s = await call('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(out, Buffer.from(s.result.data, 'base64'));
await fetch(`${base}/json/close/${tab.id}`); ws.close(); process.exit(0);
