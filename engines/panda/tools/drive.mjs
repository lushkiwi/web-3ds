// SPDX-License-Identifier: GPL-3.0-or-later (web-3ds test driver)
// drive.mjs <port> <url> <outPrefix> <steps> [width=1500] [height=900]
// steps (comma list): wait:<s>  shot  stats  press:<Btn>  touch:<x>:<y>  eval:<js>  gpu
import fs from 'node:fs';
const [port, url, prefix, steps, width = '1500', height = '900'] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}`;
const tab = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const logs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
  if (d.method === 'Runtime.consoleAPICalled') logs.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
  if (d.method === 'Runtime.exceptionThrown') logs.push('EXC ' + JSON.stringify(d.params.exceptionDetails).slice(0, 400)); };
const call = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result.result ? r.result.result.value : r; };
await call('Runtime.enable');
await call('Emulation.setDeviceMetricsOverride', { width: +width, height: +height, deviceScaleFactor: 1, mobile: false });
await call('Page.navigate', { url });
const STATS = `(() => { const fm = typeof frameMs !== 'undefined' ? frameMs.slice(-120) : []; const g = typeof gpuMs !== 'undefined' ? gpuMs.slice(-120).filter(x => x > 0.05) : [];
  const avg = (a) => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null;
  return JSON.stringify({ frames: typeof frames !== 'undefined' ? frames : null, speedFps: typeof fpsNow !== 'undefined' ? +fpsNow.toFixed(1) : null,
    emuMsAvg120: avg(fm), emuMsMax120: fm.length ? +Math.max(...fm).toFixed(1) : null, gpuMsAvg: avg(g), paintHz: typeof presentHz !== 'undefined' ? Math.round(presentHz) : null,
    loopHz: typeof rafHz !== 'undefined' ? Math.round(rafHz) : null, late: typeof late !== 'undefined' ? late : null, hitches: typeof hitchStats !== 'undefined' ? hitchStats.total : null,
    mem: typeof mem === 'function' ? mem() : null, stats: (document.getElementById('stats') || {}).textContent }); })()`;
let n = 0;
for (const st of steps.split(',')) {
  if (st.startsWith('wait:')) { await new Promise((r) => setTimeout(r, +st.slice(5) * 1000)); continue; }
  if (st === 'shot' || st.startsWith('shot:')) { const s = await call('Page.captureScreenshot', { format: 'png' }); const f = `${prefix}-${st.slice(5) || String(++n).padStart(2, '0')}.png`; fs.writeFileSync(f, Buffer.from(s.result.data, 'base64')); console.log('SHOT', f); continue; }
  if (st === 'stats') { console.log('STATS', await ev(STATS)); continue; }
  if (st === 'diag') { console.log('DIAG', await ev("(document.getElementById('counters')||{innerText:''}).innerText.replace(/\\n/g, ' | ')")); continue; }
  if (st === 'logs') { console.log('LOG ' + logs.splice(0).slice(-40).join('\nLOG ')); continue; }
  if (st.startsWith('press:')) { const b = st.slice(6); await ev(`(async () => { press('${b}', true); await new Promise((r) => setTimeout(r, 200)); press('${b}', false); })()`); console.log('pressed', b); continue; }
  if (st.startsWith('hold:')) { const [, b, ms] = st.split(':'); await ev(`(async () => { press('${b}', true); await new Promise((r) => setTimeout(r, ${+ms})); press('${b}', false); })()`); console.log('held', b, ms); continue; }
  if (st.startsWith('circle:')) { const [, x, y, ms] = st.split(':'); await ev(`(async () => { Module._web_circle(${+x}, ${+y}); await new Promise((r) => setTimeout(r, ${+ms})); Module._web_circle(0, 0); })()`); console.log('circle', x, y, ms); continue; }
  if (st.startsWith('touch:')) { const [, x, y] = st.split(':'); await ev(`(async () => { Module._web_touch(${+x}, ${+y}, 1); await new Promise((r) => setTimeout(r, 150)); Module._web_touch(0, 0, 0); })()`); console.log('touched', x, y); continue; }
  if (st.startsWith('click:')) { const [, x, y] = st.split(':'); for (const type of ['mousePressed', 'mouseReleased']) { await call('Input.dispatchMouseEvent', { type, x: +x, y: +y, button: 'left', clickCount: 1 }); if (type === 'mousePressed') await new Promise((r) => setTimeout(r, 150)); } console.log('clicked', x, y); continue; }
  if (st.startsWith('evalfile:')) { console.log('EVAL', JSON.stringify(await ev(fs.readFileSync(st.slice(9), 'utf8')))); continue; }
  if (st.startsWith('eval:')) { console.log('EVAL', JSON.stringify(await ev(st.slice(5)))); continue; }
  if (st === 'gpu') { console.log('GPU', await ev("(() => { const c = document.createElement('canvas').getContext('webgl2'); const e = c && c.getExtension('WEBGL_debug_renderer_info'); return c ? c.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : c.RENDERER) : 'no webgl2'; })()")); continue; }
  if (st.startsWith('waitresult:')) { const t0 = Date.now(); let r = null; while (Date.now() - t0 < +st.slice(11) * 1000) { r = await ev('window.__result ? JSON.stringify(window.__result) : null'); if (r) break; await new Promise((q) => setTimeout(q, 500)); } console.log('RESULT', r); continue; }
  if (st === 'coi') { console.log('COI', await ev('String(crossOriginIsolated)')); continue; }
}
await fetch(`${base}/json/close/${tab.id}`); ws.close(); process.exit(0);
