// Feeds the shell a test pattern the way an emulator would: one 400×480 canvas
// (×scale with ?scale=2..4) holding the top screen above the bottom one. The
// top shows a frame counter, a pixel grid and colour swatches; the bottom draws
// a dot wherever onTouch says the stylus is.
import { createShell, stackedRects } from '../shell3d/index.js';

const q = new URLSearchParams(location.search);
const K = Math.max(1, Math.min(4, parseInt(q.get('scale'), 10) || 1));
const mode = q.get('mode') === 'flat' ? 'flat' : '3d';

const src = document.createElement('canvas');
src.width = 400 * K;
src.height = 480 * K;
const g = src.getContext('2d');
g.imageSmoothingEnabled = false;

const shell = createShell(document.getElementById('stage'), { mode });
shell.setSource(src, stackedRects(K));

const state = { frame: 0, paused: false, touch: null, trail: [], buttons: new Set(), stick: [0, 0], log: [] };

function log(line) {
  state.log.unshift(line);
  state.log.length = Math.min(state.log.length, 6);
  document.getElementById('log').textContent = state.log.join('\n');
}

// ── the pattern, in 3DS pixels (scaled by K) ────────────────────────────────
const px = (x, y, w, h, c) => {
  g.fillStyle = c;
  g.fillRect(x * K, y * K, w * K, h * K);
};
const text = (s, x, y, size, c, align = 'left') => {
  g.fillStyle = c;
  g.font = `bold ${size * K}px ui-monospace, Menlo, monospace`;
  g.textAlign = align;
  g.textBaseline = 'top';
  g.fillText(s, x * K, y * K);
};

function drawTop() {
  px(0, 0, 400, 240, '#10131c');
  // one-pixel checkerboard and lines: shows whether pixels stay crisp
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if ((x + y) & 1) px(8 + x, 8 + y, 1, 1, '#ffffff');
  for (let i = 0; i < 16; i++) px(48 + i * 2, 8, 1, 32, '#ffffff');
  for (let i = 0; i < 16; i++) px(84, 8 + i * 2, 32, 1, '#ffffff');
  // colour swatches with known values (sRGB passthrough check)
  const sw = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#808080', '#ffffff', '#000000'];
  sw.forEach((c, i) => px(124 + i * 30, 8, 26, 32, c));
  // grey ramp
  for (let i = 0; i < 32; i++) {
    const v = Math.round((i / 31) * 255);
    px(8 + i * 12, 48, 12, 14, `rgb(${v},${v},${v})`);
  }
  text(`FRAME ${String(state.frame).padStart(6, '0')}`, 200, 80, 32, '#ffd23e', 'center');
  // a bar sweeping across, so motion is visible
  const t = state.frame % 384;
  px(8, 128, 384, 6, '#1f2533');
  px(8 + t, 124, 8, 14, '#45b4ff');
  text(`TOP 400x240  x${K}`, 8, 150, 12, '#9aa3b8');
  const b = [...state.buttons].join(' ') || '-';
  text(`buttons: ${b}`, 8, 172, 12, '#e9e9ef');
  text(`stick: ${state.stick.map((v) => v.toFixed(2)).join(', ')}`, 8, 190, 12, '#e9e9ef');
  const tc = state.touch ? `${state.touch.x},${state.touch.y} ${state.touch.down ? 'down' : 'up'}` : '-';
  text(`touch: ${tc}`, 8, 208, 12, '#e9e9ef');
  // corner markers: show the whole screen is visible and not cropped
  for (const [x, y] of [[0, 0], [396, 0], [0, 236], [396, 236]]) px(x, y, 4, 4, '#ff3b6b');
}

function drawBottom() {
  const ox = 40;
  const oy = 240;
  px(ox, oy, 320, 240, '#f4f1ea');
  for (let x = 0; x <= 320; x += 20) px(ox + Math.min(x, 319), oy, 1, 240, x % 80 ? '#ddd8cc' : '#b9b2a2');
  for (let y = 0; y <= 240; y += 20) px(ox, oy + Math.min(y, 239), 320, 1, y % 80 ? '#ddd8cc' : '#b9b2a2');
  text('TOUCH ME', ox + 160, oy + 8, 14, '#8a8275', 'center');
  for (const [x, y] of [[0, 0], [316, 0], [0, 236], [316, 236]]) px(ox + x, oy + y, 4, 4, '#ff3b6b');
  // the trail, then the current point
  state.trail.forEach(([x, y], i) => px(ox + x - 1, oy + y - 1, 3, 3, `rgba(30,120,255,${0.15 + (0.6 * i) / state.trail.length})`));
  if (state.touch) {
    const { x, y, down } = state.touch;
    const c = down ? '#e0203a' : '#3a3a3a';
    px(ox + x - 3, oy + y, 7, 1, c);
    px(ox + x, oy + y - 3, 1, 7, c);
    px(ox + x - 1, oy + y - 1, 3, 3, c);
    text(`${x},${y}`, ox + Math.min(x + 6, 280), oy + Math.min(y + 6, 226), 10, c);
  }
}

function render() {
  drawTop();
  drawBottom();
  shell.frame();
}

// the "emulator": 60 frames a second unless paused
function loop() {
  if (!state.paused) {
    state.frame++;
    render();
  }
  requestAnimationFrame(loop);
}
render();
requestAnimationFrame(loop);

// ── shell events ─────────────────────────────────────────────────────────────
shell.onTouch((x, y, down) => {
  state.touch = { x, y, down };
  if (down) {
    state.trail.push([x, y]);
    if (state.trail.length > 64) state.trail.shift();
  }
  if (state.paused) render();
});
shell.onButton((name, down) => {
  if (down) state.buttons.add(name);
  else state.buttons.delete(name);
  log(`button ${name} ${down ? 'down' : 'up'}`);
  if (state.paused) render();
});
shell.onStick((x, y) => {
  state.stick = [x, y];
  if (state.paused) render();
});

// keyboard: shows presses on the model, like an emulator's key handler would
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', x: 'a', z: 'b', s: 'x', a: 'y', q: 'l', w: 'r', 1: 'zl', 2: 'zr', Enter: 'start', Shift: 'select', h: 'home' };
for (const type of ['keydown', 'keyup']) {
  window.addEventListener(type, (e) => {
    const name = KEYS[e.key] || KEYS[e.key.toLowerCase?.()];
    if (!name || e.repeat || e.target instanceof HTMLButtonElement && e.key === 'Enter') return;
    const down = type === 'keydown';
    shell.press(name, down);
    if (down) state.buttons.add(name);
    else state.buttons.delete(name);
    if (state.paused) render();
  });
}

// ── controls ─────────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
function setMode(m) {
  shell.setMode(m);
  $('mode-3d').setAttribute('aria-pressed', String(shell.mode === '3d'));
  $('mode-flat').setAttribute('aria-pressed', String(shell.mode === 'flat'));
  $('view').hidden = shell.mode !== '3d';
}
$('mode-3d').addEventListener('click', () => setMode('3d'));
$('mode-flat').addEventListener('click', () => setMode('flat'));
$('lid').addEventListener('click', () => {
  shell.setLid(!shell.lidOpen);
  $('lid').textContent = shell.lidOpen ? 'Close lid' : 'Open lid';
});
$('pause').addEventListener('click', () => {
  state.paused = !state.paused;
  $('pause').textContent = state.paused ? 'Play' : 'Pause';
  $('pause').setAttribute('aria-pressed', String(state.paused));
});
$('view').addEventListener('click', () => shell.resetView());
setMode(shell.mode);
// keep the screens clear of the toolbar: reserve its side of the page
function reserve() {
  const r = $('bar').getBoundingClientRect();
  const landscape = innerWidth >= innerHeight;
  shell.setInsets(landscape ? { right: innerWidth - r.left + 8 } : { top: r.bottom + 8 });
}
new ResizeObserver(reserve).observe(document.body);
reserve();
if (q.has('paused')) $('pause').click();

// for automated checks
window.__shell = shell;
window.__demo = state;
