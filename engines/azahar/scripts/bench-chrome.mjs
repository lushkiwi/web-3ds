// Drives the gaemboy3ds page in Chrome: boots a ROM through the real <input type=file> (user File
// path, lazily read via WORKERFS), samples the page's diagnostics, exercises input, screenshots.
// usage: node bench-chrome.mjs <rom> <label> <scenario> [--visible] [--seconds=N] [--query=...]
// puppeteer-core is not vendored: `npm i puppeteer-core@24` in any scratch dir and set PUPPETEER_DIR to it.
import { createRequire } from 'node:module';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const puppeteer = createRequire(`${process.env.PUPPETEER_DIR || process.cwd()}/`)('puppeteer-core');
import fs from 'node:fs';
import path from 'node:path';

const [rom, label, scenario = 'idle', ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((a) => { const [k, v = '1'] = a.replace(/^--/, '').split('='); return [k, v]; }));
const OUT = fileURLToPath(new URL('../../../build/azahar/results', import.meta.url));
const SCRATCH = process.env.SCRATCH || os.tmpdir(); // fresh Chrome profiles are created here
fs.mkdirSync(OUT, { recursive: true });
const visible = !!opt.visible;
const seconds = Number(opt.seconds || 15);
const query = opt.query ? `?${opt.query}` : '';
const userDataDir = fs.mkdtempSync(path.join(SCRATCH, 'chrome-profile-'));

const args = ['--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
  '--window-size=900,1100', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: !visible, // puppeteer 24: true = new headless mode
  userDataDir, args, defaultViewport: { width: 900, height: 1100 },
});
const page = await browser.newPage();
const consoleLines = [];
page.on('console', (m) => consoleLines.push(`[console.${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => consoleLines.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:8766/${query}`, { waitUntil: 'load' });

const env = await page.evaluate(() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return {
    userAgent: navigator.userAgent, crossOriginIsolated, cores: navigator.hardwareConcurrency,
    glRenderer: gl ? (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'no webgl2',
    glVendor: gl && ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : null,
  };
});
console.log('env', JSON.stringify(env));

const t0 = Date.now();
const input = await page.$('#file');
await input.uploadFile(rom);
try {
  await page.waitForFunction(() => document.getElementById('s-status')?.textContent === 'in esecuzione' &&
    Number(document.getElementById('s-frames').textContent) > 30, { timeout: Number(opt.bootTimeout || 60000) });
} catch (err) {
  const dump = await page.evaluate(() => ({ status: document.getElementById('s-status')?.textContent,
    frames: document.getElementById('s-frames')?.textContent, notice: document.getElementById('notice')?.textContent,
    log: document.getElementById('log')?.textContent }));
  console.log('BOOT FAILED', JSON.stringify(dump, null, 1));
  console.log(consoleLines.join('\n'));
  await page.screenshot({ path: path.join(OUT, `${label}-bootfail.png`) });
  await browser.close();
  process.exit(1);
}
const bootMs = Date.now() - t0;

const stats = () => page.evaluate(() => {
  const g = (id) => document.getElementById(id)?.textContent;
  return { status: g('s-status'), renderer: g('s-renderer'), load: g('s-load'), frames: Number(g('s-frames')),
    fps: Number(g('s-fps')), speed: g('s-speed'), frameMs: g('s-ms'), audio: g('s-audio'), perf: g('s-perf'), mem: g('s-mem') };
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function sample(name, secs) {
  const out = [];
  for (let i = 0; i < secs; i++) { await sleep(1000); out.push(await stats()); }
  const fps = out.map((s) => s.fps).filter((x) => x > 0);
  const avg = fps.reduce((a, b) => a + b, 0) / (fps.length || 1);
  const summary = { phase: name, seconds: secs, avgFps: +avg.toFixed(1), minFps: Math.min(...fps), maxFps: Math.max(...fps),
    speedPct: +(100 * avg / 59.83).toFixed(0), last: out.at(-1) };
  console.log('phase', JSON.stringify(summary));
  return summary;
}
const screen = await page.$('#screen');
async function shot(name) {
  const file = path.join(OUT, `${label}-${name}.png`);
  await screen.screenshot({ path: file });
  console.log('screenshot', file);
  return file;
}
// frame coordinates (400x480 libretro frame: top 400x240 at y 0..239, bottom 320x240 at x 40..359, y 240..479)
async function tap(fx, fy, holdMs = 120) {
  const r = await screen.boundingBox();
  const x = r.x + (fx / 400) * r.width;
  const y = r.y + (fy / 480) * r.height;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await sleep(holdMs);
  await page.mouse.up();
}
async function key(code, holdMs = 150) {
  await page.keyboard.down(code);
  await sleep(holdMs);
  await page.keyboard.up(code);
}

const phases = [];
const shots = [];
await sleep(3000);
phases.push(await sample('boot/title', Math.min(seconds, 10)));
shots.push(await shot('title'));

if (scenario === 'craftus') {
  // World select: tap "New World", then "Continue" on the world-type screen (HLE swkbd auto-confirms).
  await tap(110, 443); await sleep(1500);
  shots.push(await shot('after-new-world-tap'));
  await tap(273, 410); await sleep(8000);
  shots.push(await shot('world-loaded'));
  phases.push(await sample('3d-world idle', seconds));
  // Walk forward (X held) and turn with circle pad (keyboard L = circle pad right).
  await page.keyboard.down('KeyS'); // KeyS -> X (bit 9): Craftus walks forward with X? (documented: "Avanti (X)")
  await page.keyboard.down('KeyL');
  phases.push(await sample('3d-world walking+turning', Math.min(seconds, 8)));
  await page.keyboard.up('KeyS');
  await page.keyboard.up('KeyL');
  shots.push(await shot('world-after-walk'));
  // Visible proof of input: D-pad right twice (hotbar selection moves), C-stick down (look at ground).
  await key('ArrowRight'); await sleep(300); await key('ArrowRight'); await sleep(300);
  await page.keyboard.down('KeyG'); await sleep(700); await page.keyboard.up('KeyG'); await sleep(500);
  shots.push(await shot('world-after-dpad-cstick'));
} else if (scenario === 'haxagon') {
  // Title -> press A (KeyX) to enter level select, A again to start a level, then steer.
  await key('KeyX'); await sleep(1500);
  shots.push(await shot('after-A'));
  phases.push(await sample('menu after A', Math.min(seconds, 6)));
  await key('KeyX'); await sleep(2000);
  await page.keyboard.down('ArrowLeft');
  phases.push(await sample('in-game (holding left)', seconds));
  await page.keyboard.up('ArrowLeft');
  shots.push(await shot('in-game'));
  // touch the bottom screen center
  await tap(200, 360, 300); await sleep(500);
  shots.push(await shot('after-touch'));
} else {
  phases.push(await sample('idle', seconds));
}
if (opt.unthrottled) {
  // Menu -> "Velocità: massima" (throttle=0: retro_run back-to-back) -> close; measures headroom.
  await page.click('#open-menu'); await sleep(200);
  await page.click('#throttle'); await sleep(200);
  await page.click('#close-menu'); await sleep(2000);
  if (scenario === 'craftus') { await page.keyboard.down('KeyS'); await page.keyboard.down('KeyL'); }
  phases.push(await sample('unthrottled (max speed)', Math.min(seconds, 10)));
  if (scenario === 'craftus') { await page.keyboard.up('KeyS'); await page.keyboard.up('KeyL'); }
}

const logText = await page.evaluate(() => document.getElementById('log')?.textContent || '');
const bench = await page.evaluate(() => window.__gb3ds?.frames?.slice(-400) || []);
const result = { label, rom: path.basename(rom), scenario, mode: visible ? 'visible window' : 'headless (new)',
  chromeArgs: args, env, bootToRunningMs: bootMs, phases, screenshots: shots, statsTimeline: bench,
  pageLogTail: logText.split('\n').slice(-80), console: consoleLines.slice(-80) };
fs.writeFileSync(path.join(OUT, `${label}.json`), JSON.stringify(result, null, 1));
console.log('wrote', path.join(OUT, `${label}.json`));
await browser.close();
fs.rmSync(userDataDir, { recursive: true, force: true });
