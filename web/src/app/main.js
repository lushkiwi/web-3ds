// Clamshell: the page. Picks a game, boots the engine, shows its frames on the
// 3D console (or flat screens), and routes keys, gamepads and touches to it.
import { createShell, stackedRects } from '../shell3d/index.js';
import { Engine, STATUS, isSupported } from '../engine/azahar.js';
import { ACTIONS, createInput, keyLabel } from './input.js';
import { createTouchpad } from './touchpad.js';
import {
  canKeepHandles, checkFile, forget, formatSize, formatWhen, fromDrop, listRecent, pickFile, remember, reopen,
} from './library.js';

const $ = (id) => document.getElementById(id);
const NATIVE_FPS = 59.83;
const PREFS = 'clamshell.prefs.v1';
const coarse = matchMedia('(pointer: coarse)').matches;

// ── preferences ─────────────────────────────────────────────────────────────
const prefs = (() => {
  const base = { flat: coarse, sw: false, copy: false, cpu: 100, muted: false };
  try { return { ...base, ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { return base; }
})();
const savePrefs = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* ignore */ } };

// ── idle screens: what the console shows with no game in it ────────────────
const idle = document.createElement('canvas');
idle.width = 400;
idle.height = 480;
function drawIdle(line1, line2 = '') {
  const g = idle.getContext('2d');
  const top = g.createLinearGradient(0, 0, 0, 240);
  top.addColorStop(0, '#1d2230');
  top.addColorStop(1, '#0d1017');
  g.fillStyle = top;
  g.fillRect(0, 0, 400, 240);
  g.fillStyle = '#000';
  g.fillRect(0, 240, 400, 240);
  const bottom = g.createLinearGradient(0, 240, 0, 480);
  bottom.addColorStop(0, '#151922');
  bottom.addColorStop(1, '#0b0d12');
  g.fillStyle = bottom;
  g.fillRect(40, 240, 320, 240);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#f2f3f5';
  g.font = '600 26px system-ui, -apple-system, Segoe UI, sans-serif';
  g.fillText(line1, 200, 108);
  g.fillStyle = '#9aa1ae';
  g.font = '15px system-ui, -apple-system, Segoe UI, sans-serif';
  g.fillText(line2, 200, 142);
  // a few dots on the touch screen
  g.fillStyle = '#232835';
  for (let y = 256; y < 470; y += 16) for (let x = 56; x < 350; x += 16) g.fillRect(x, y, 2, 2);
}
drawIdle('Clamshell', 'Open a game to start');

// ── the console ─────────────────────────────────────────────────────────────
const shell = createShell($('stage'), { mode: prefs.flat ? 'flat' : '3d', lid: false });
shell.setSource(idle, stackedRects(1));
// with no game the 3D console sits shut; flat screens have no lid, so they show the idle picture
const restLid = () => shell.setLid(shell.mode === 'flat');
restLid();

const input = createInput();
const touchpad = createTouchpad($('touchpad'), input);

shell.onButton((name, down) => input.setVirtual('model', name, down));
shell.onStick((x, y) => input.setStick('model', x, y));
shell.onTouch((x, y, down) => {
  wakeAudio();
  session?.engine.touch(x, y, down);
});

// ── layout: keep the screens clear of the page UI ───────────────────────────
function layout() {
  const playing = !!session;
  const showPad = playing && coarse && shell.mode === 'flat';
  $('touchpad').hidden = !showPad;
  document.body.classList.toggle('with-pad', showPad);
  let insets = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!playing) {
    const card = $('start').querySelector('.card').getBoundingClientRect();
    // side by side when there's room, otherwise the card covers the console
    if (window.innerWidth >= 900) insets = { top: 24, right: 24, bottom: 24, left: card.right + 24 };
  } else {
    insets.top = $('bar').offsetHeight + (shell.mode === 'flat' ? 8 : 0);
    if (shell.mode === 'flat') insets.bottom = 12;
    if (showPad) {
      const pad = touchpad.insets();
      insets = { top: insets.top, right: pad.right, bottom: pad.bottom, left: pad.left };
    }
  }
  shell.setInsets(insets);
}
window.addEventListener('resize', () => requestAnimationFrame(layout));

// ── support check ───────────────────────────────────────────────────────────
const problems = isSupported();
if (problems.length) {
  const w = $('unsupported');
  w.hidden = false;
  w.textContent = `This browser can’t run the emulator: ${problems.join('; ')}. Try a recent desktop Chrome, Edge or Safari.`;
  $('pick').disabled = true;
}

// ── a running game ──────────────────────────────────────────────────────────
let session = null; // { engine, canvas, name, raf, timer }
let booting = false;

function makeEngineCanvas() {
  const c = document.createElement('canvas');
  c.width = 400;
  c.height = 480;
  c.className = 'engine-canvas';
  c.setAttribute('aria-hidden', 'true');
  document.body.appendChild(c);
  return c;
}

async function start(picked) {
  if (!picked || booting) return;
  const { file, handle } = picked;
  const problem = checkFile(file);
  if (problem) return toast(problem, 'bad');
  wakeAudio(true);
  if (session) await stop();
  booting = true;

  $('start').hidden = true;
  $('loading').hidden = false;
  $('loading-text').textContent = `Starting ${file.name}…`;
  drawIdle('Loading…', file.name.length > 40 ? `${file.name.slice(0, 38)}…` : file.name);
  shell.setSource(idle, stackedRects(1));
  shell.setLid(true);
  remember(file, handle);

  const canvas = makeEngineCanvas();
  const engine = new Engine();
  engine.setMuted(prefs.muted);
  if (audioArmed) engine.enableAudio().catch(() => {});
  const lines = [];
  engine.addEventListener('log', (e) => {
    lines.push(...e.detail.lines);
    if (lines.length > 300) lines.splice(0, lines.length - 300);
  });
  window.__clamshell = { engine, shell, lines };

  try {
    await engine.boot(file, { canvas, software: prefs.sw, cpuClock: prefs.cpu, keepCopy: prefs.copy });
  } catch (err) {
    booting = false;
    engine.worker?.terminate();
    canvas.remove();
    $('loading').hidden = true;
    $('start').hidden = false;
    drawIdle('Clamshell', 'Open a game to start');
    shell.setSource(idle, stackedRects(1));
    restLid();
    toast(explain(err.message), 'bad', 12000);
    renderRecent();
    layout();
    return;
  }

  booting = false;
  session = { engine, canvas, name: file.name, lastFrames: -1, lastStick: '' };
  engine.addEventListener('error', (e) => {
    toast(explain(e.detail.message), 'bad', 12000);
    stop();
  });
  engine.addEventListener('warning', (e) => toast(e.detail.message));
  engine.addEventListener('saved', (e) => {
    if (!e.detail.ok) toast(`Couldn’t keep saves in this browser: ${e.detail.error}`, 'bad');
  });
  if (engine.storageError) toast(`Saves won’t persist in this browser: ${engine.storageError}`, 'bad', 10000);

  shell.setSource(canvas, stackedRects(1));
  $('loading').hidden = true;
  $('game-title').textContent = file.name.replace(/\.[^.]+$/, '');
  document.title = `${$('game-title').textContent} · Clamshell`;
  $('bar').hidden = false;
  document.body.classList.add('playing');
  showBar();
  layout();
  session.raf = requestAnimationFrame(tick);
  session.timer = setInterval(status, 500);
}

async function stop() {
  const s = session;
  if (!s) return;
  session = null;
  cancelAnimationFrame(s.raf);
  clearInterval(s.timer);
  input.setEnabled(false);
  input.setEnabled(true);
  touchpad.release();
  try {
    await Promise.race([s.engine.command('sync-saves'), new Promise((r) => setTimeout(r, 4000))]);
  } catch { /* nothing to save, or storage unavailable */ }
  s.engine.worker.terminate();
  s.engine.audio?.ctx.close();
  s.canvas.remove();
  closePopovers();
  $('bar').hidden = true;
  document.body.classList.remove('playing');
  document.title = 'Clamshell';
  drawIdle('Clamshell', 'Open a game to start');
  shell.setSource(idle, stackedRects(1));
  restLid();
  $('start').hidden = false;
  renderRecent();
  layout();
}

// Every display frame: input in, new picture out.
function tick() {
  const s = session;
  if (!s) return;
  s.raf = requestAnimationFrame(tick);
  const live = !document.hidden && !$('controls').open;
  input.setEnabled(live);
  const st = input.read();
  s.engine.setInput(st);
  s.engine.setFastForward(st.fast);
  const stick = `${st.lx.toFixed(2)},${st.ly.toFixed(2)}`;
  if (stick !== s.lastStick) {
    s.lastStick = stick;
    shell.setStick(st.lx, st.ly);
  }
  const frames = s.engine.frames;
  if (frames !== s.lastFrames) {
    s.lastFrames = frames;
    shell.frame();
  }
}

// Show held keys / gamepad buttons on the 3D console.
const shown = new Set();
input.onChange(({ actions }) => {
  for (const name of shown) if (!actions.has(name)) { shell.press(name, false); shown.delete(name); }
  for (const name of actions) if (!shown.has(name) && !name.includes('-')) { shell.press(name, true); shown.add(name); }
});

function status() {
  const s = session;
  if (!s) return;
  const { fps, status: st } = s.engine.stats;
  const speed = Math.round((fps / NATIVE_FPS) * 100);
  const chip = $('speed');
  chip.textContent = fps > 0 ? `${speed}%` : '…';
  chip.title = `${fps.toFixed(1)} frames per second (${speed}% of full speed)`;
  chip.dataset.level = speed >= 95 ? 'good' : speed >= 70 ? 'ok' : 'slow';
  const msg = s.engine.pollMessage();
  if (msg.trim() && st !== STATUS.ERROR) toast(explain(msg));
  if (st === STATUS.ERROR) {
    toast(explain(msg || s.engine.lastMessage() || 'The emulator stopped.'), 'bad', 12000);
    stop();
  }
}

// Core messages, made actionable.
const HINTS = [
  [/encrypted|must be decrypted/i, 'This game dump is encrypted. Dump it again decrypted (for example with GodMode9’s “Decrypt” option).'],
  [/ROM metadata|unrecognized file format|invalid format|obtain loader/i, 'This doesn’t look like a 3DS game the emulator can read. Use a decrypted .3ds/.cci/.cxi dump or a .3dsx homebrew.'],
  [/GBA Virtual Console/i, 'GBA Virtual Console titles aren’t supported.'],
  [/system archive|shared font/i, 'This game needs system files from a real console, which aren’t included.'],
  [/WebGL2/i, 'Turn on hardware acceleration in your browser settings, or enable the software renderer in Options.'],
  [/memory/i, 'The browser couldn’t reserve enough memory. Close other tabs and try again.'],
];
function explain(message) {
  const hint = HINTS.find(([re]) => re.test(message));
  return hint ? `${message.replace(/\s+$/, '')}\n${hint[1]}` : message;
}

// ── audio: browsers only allow it after a user gesture ─────────────────────
let audioArmed = false;
function wakeAudio(fromGesture = false) {
  if (fromGesture) audioArmed = true;
  if (!session || prefs.muted) return;
  audioArmed = true;
  session.engine.enableAudio().catch(() => {});
}
window.addEventListener('pointerdown', () => wakeAudio(true), { capture: true });
window.addEventListener('keydown', () => wakeAudio(true), { capture: true });
document.addEventListener('visibilitychange', () => {
  if (!session) return;
  if (document.hidden) {
    session.engine.sync();
    session.engine.suspendAudio();
  } else if (!prefs.muted) {
    session.engine.resumeAudio();
  }
});
window.addEventListener('pagehide', () => session?.engine.sync());

function setSound(on) {
  prefs.muted = !on;
  savePrefs();
  $('btn-sound').classList.toggle('muted', !on);
  $('btn-sound').setAttribute('aria-pressed', String(on));
  if (session) {
    session.engine.setMuted(!on);
    if (on) wakeAudio(true);
  }
}
setSound(!prefs.muted);

// ── start screen ────────────────────────────────────────────────────────────
$('pick').addEventListener('click', async () => {
  wakeAudio(true);
  start(await pickFile($('file')));
});
$('file').addEventListener('change', () => {
  const file = $('file').files[0];
  if (file) start({ file, handle: null });
});

async function renderRecent() {
  const games = await listRecent();
  const list = $('recent');
  list.replaceChildren();
  $('recent-wrap').hidden = games.length === 0;
  for (const g of games) {
    const li = document.createElement('li');
    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'recent-play';
    play.innerHTML = '<span class="recent-name"></span><span class="recent-meta"></span>';
    play.querySelector('.recent-name').textContent = g.name.replace(/\.[^.]+$/, '');
    play.querySelector('.recent-meta').textContent = `${formatSize(g.size)} · ${formatWhen(g.played)}${g.handle ? '' : ' · pick the file again'}`;
    play.addEventListener('click', async () => {
      wakeAudio(true);
      let picked = null;
      try { picked = await reopen(g); } catch { picked = null; }
      if (!picked) {
        if (g.handle) toast('The file couldn’t be opened (moved, renamed or access refused). Pick it again.');
        picked = await pickFile($('file'));
      }
      start(picked);
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'recent-forget';
    del.setAttribute('aria-label', `Remove ${g.name} from the list`);
    del.title = 'Remove from the list (keeps its saves)';
    del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12 M18 6L6 18"/></svg>';
    del.addEventListener('click', async () => { await forget(g.id); renderRecent(); });
    li.append(play, del);
    list.append(li);
  }
  layout();
}
renderRecent();
if (!canKeepHandles) $('pick').querySelector('.drop-sub').textContent = 'or drop it anywhere on this page';

// options
const bindOpt = (id, key, read = (el) => el.checked, write = (el, v) => { el.checked = v; }) => {
  const el = $(id);
  write(el, prefs[key]);
  el.addEventListener('change', () => { prefs[key] = read(el); savePrefs(); });
};
bindOpt('opt-flat', 'flat');
bindOpt('opt-sw', 'sw');
bindOpt('opt-copy', 'copy');
bindOpt('opt-cpu', 'cpu', (el) => Number(el.value), (el, v) => { el.value = String(v); });
$('opt-flat').addEventListener('change', () => {
  shell.setMode(prefs.flat ? 'flat' : '3d');
  if (!session && !booting) restLid();
  syncViewLabel();
  layout();
});

// drag and drop, anywhere
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  dragDepth++;
  $('drop-hint').hidden = false;
});
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop-hint').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('drop-hint').hidden = true;
  if (problems.length) return;
  start(await fromDrop(e.dataTransfer));
});

// ── the bar ─────────────────────────────────────────────────────────────────
let barTimer = 0;
function showBar() {
  document.body.classList.add('bar-shown');
  clearTimeout(barTimer);
  barTimer = setTimeout(() => {
    if (!$('states-menu').hidden || coarse) return;
    document.body.classList.remove('bar-shown');
  }, 2500);
}
window.addEventListener('pointermove', (e) => { if (session && e.pointerType === 'mouse') showBar(); });
$('bar').addEventListener('focusin', showBar);

function syncViewLabel() {
  $('view-label').textContent = shell.mode === '3d' ? 'Flat' : '3D';
  $('btn-view').title = shell.mode === '3d' ? 'Show flat screens' : 'Show the 3D console';
}
syncViewLabel();
$('btn-view').addEventListener('click', () => {
  shell.setMode(shell.mode === '3d' ? 'flat' : '3d');
  prefs.flat = shell.mode === 'flat';
  $('opt-flat').checked = prefs.flat;
  savePrefs();
  syncViewLabel();
  layout();
  shell.frame();
});
$('btn-sound').addEventListener('click', () => setSound(prefs.muted));
$('btn-full').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => {
    if (coarse) screen.orientation?.lock?.('landscape').catch(() => {});
  }).catch(() => {});
});
document.addEventListener('fullscreenchange', () => requestAnimationFrame(layout));
$('btn-quit').addEventListener('click', () => stop());

// save states
function closePopovers() {
  $('states-menu').hidden = true;
  $('btn-states').setAttribute('aria-expanded', 'false');
}
async function renderSlots() {
  const list = $('slot-list');
  let slots = [];
  try { slots = await session.engine.slots(); } catch (err) {
    list.innerHTML = '';
    const li = document.createElement('li');
    li.className = 'slot-empty';
    li.textContent = err.message;
    list.append(li);
    return;
  }
  list.replaceChildren(...slots.map((s) => {
    const li = document.createElement('li');
    li.className = 'slot';
    const label = document.createElement('span');
    label.className = 'slot-label';
    label.innerHTML = `<b>Slot ${s.slot}</b><span></span>`;
    label.querySelector('span').textContent = s.exists ? formatWhen(s.modified) : 'Empty';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn small';
    save.textContent = 'Save';
    save.addEventListener('click', () => doState('save', s.slot));
    const load = document.createElement('button');
    load.type = 'button';
    load.className = 'btn small ghost';
    load.textContent = 'Load';
    load.disabled = !s.exists;
    load.addEventListener('click', () => doState('load', s.slot));
    li.append(label, save, load);
    return li;
  }));
}
async function doState(kind, slot) {
  if (!session) return;
  try {
    if (kind === 'save') await session.engine.saveState(slot);
    else await session.engine.loadState(slot);
    toast(kind === 'save' ? `Saved to slot ${slot}` : `Loaded slot ${slot}`);
  } catch (err) {
    toast(err.message, 'bad');
  }
  if (!$('states-menu').hidden) renderSlots();
}
$('btn-states').addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('states-menu');
  if (!menu.hidden) return closePopovers();
  const r = $('btn-states').getBoundingClientRect();
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - 300, r.left))}px`;
  menu.hidden = false;
  $('btn-states').setAttribute('aria-expanded', 'true');
  renderSlots();
});
document.addEventListener('pointerdown', (e) => {
  if (!$('states-menu').hidden && !e.target.closest('#states-menu, #btn-states')) closePopovers();
});
$('btn-export').addEventListener('click', async () => {
  try {
    const { archive } = await session.engine.exportSaves();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(archive);
    a.download = `clamshell-saves-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (err) {
    toast(err.message, 'bad');
  }
});

// shortcuts
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closePopovers();
  if (!session || $('controls').open) return;
  if (e.code === 'F5' || e.code === 'F8') {
    e.preventDefault();
    if (!e.repeat) doState(e.code === 'F5' ? 'save' : 'load', 1);
  }
});

// ── controls dialog ─────────────────────────────────────────────────────────
function renderBinds() {
  const keys = input.keys;
  const wrap = $('binds');
  wrap.replaceChildren(...ACTIONS.map(([action, label]) => {
    const row = document.createElement('div');
    row.className = 'bind';
    const name = document.createElement('span');
    name.textContent = label;
    const key = document.createElement('button');
    key.type = 'button';
    key.className = 'key';
    key.textContent = keyLabel(keys[action]);
    key.addEventListener('click', async () => {
      input.cancelCapture();
      for (const k of wrap.querySelectorAll('.key.waiting')) k.classList.remove('waiting');
      key.classList.add('waiting');
      key.textContent = 'Press a key…';
      const code = await input.captureKey();
      if (code !== undefined) input.bind(action, code);
      renderBinds();
    });
    row.append(name, key);
    return row;
  }));
}
$('btn-controls').addEventListener('click', () => {
  renderBinds();
  const pad = input.gamepad;
  if (pad) $('pad-info').textContent = `Gamepad connected: ${pad}. Mapped by position (bottom face button = B, right = A), sticks to the Circle Pad and C-stick, triggers to ZL/ZR.`;
  $('controls').showModal();
});
$('keys-reset').addEventListener('click', () => { input.cancelCapture(); input.reset(); renderBinds(); });
$('controls').addEventListener('close', () => input.cancelCapture());

// ── toasts ──────────────────────────────────────────────────────────────────
let toastTimer = 0;
function toast(text, kind = 'info', ms = 4000) {
  const t = $('toast');
  t.textContent = text;
  t.dataset.kind = kind;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
$('toast').addEventListener('click', () => { $('toast').hidden = true; });

layout();
