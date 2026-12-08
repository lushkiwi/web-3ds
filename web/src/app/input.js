// Keyboard and gamepad input, mapped onto the handheld's controls.
//
// Bindings are per action and stored in localStorage; the Controls dialog edits them.
// Every animation frame, read() returns the combined state of keys, gamepad, the 3D
// model's clickable buttons and the on-screen touch controls.

import { BIT } from '../engine/azahar.js';

const STORE = 'clamshell.keys.v1';

// Actions in the order the Controls dialog lists them.
export const ACTIONS = [
  ['a', 'A'], ['b', 'B'], ['x', 'X'], ['y', 'Y'],
  ['l', 'L'], ['r', 'R'], ['zl', 'ZL'], ['zr', 'ZR'],
  ['start', 'Start'], ['select', 'Select'],
  ['up', 'D-pad up'], ['down', 'D-pad down'], ['left', 'D-pad left'], ['right', 'D-pad right'],
  ['cp-up', 'Circle Pad up'], ['cp-down', 'Circle Pad down'], ['cp-left', 'Circle Pad left'], ['cp-right', 'Circle Pad right'],
  ['cs-up', 'C-stick up'], ['cs-down', 'C-stick down'], ['cs-left', 'C-stick left'], ['cs-right', 'C-stick right'],
  ['home', 'Home'],
  ['fast', 'Fast-forward (hold)'],
];

// Positional face buttons: X/Z/S/A sit where A/B/X/Y sit on the console.
export const DEFAULT_KEYS = {
  a: 'KeyX', b: 'KeyZ', x: 'KeyS', y: 'KeyA',
  l: 'KeyQ', r: 'KeyW', zl: 'Digit1', zr: 'Digit2',
  start: 'Enter', select: 'Backspace',
  up: 'KeyT', down: 'KeyG', left: 'KeyF', right: 'KeyH',
  'cp-up': 'ArrowUp', 'cp-down': 'ArrowDown', 'cp-left': 'ArrowLeft', 'cp-right': 'ArrowRight',
  'cs-up': 'KeyI', 'cs-down': 'KeyK', 'cs-left': 'KeyJ', 'cs-right': 'KeyL',
  home: 'Backquote',
  fast: 'Tab',
};

// Standard Gamepad layout, by position (bottom face button = B, right = A, ...).
const PAD = { 0: 'b', 1: 'a', 2: 'y', 3: 'x', 4: 'l', 5: 'r', 6: 'zl', 7: 'zr', 8: 'select', 9: 'start', 12: 'up', 13: 'down', 14: 'left', 15: 'right', 16: 'home' };
const DEADZONE = 0.15;

export function keyLabel(code) {
  if (!code) return '—';
  const named = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Enter', Backspace: 'Backspace',
    Backquote: '`', Tab: 'Tab', Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift',
    ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
  };
  if (named[code]) return named[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

function loadKeys() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (saved && typeof saved === 'object') return { ...DEFAULT_KEYS, ...saved };
  } catch { /* private mode or bad JSON */ }
  return { ...DEFAULT_KEYS };
}

export function createInput() {
  let keys = loadKeys();
  let byCode = new Map();
  const reindex = () => {
    byCode = new Map();
    for (const [action, code] of Object.entries(keys)) if (code) byCode.set(code, action);
  };
  reindex();

  const held = new Set(); // actions held on the keyboard
  const virtual = new Map(); // source -> Set of actions (3D model clicks, touch controls)
  const sticks = { model: [0, 0], touch: [0, 0] };
  let enabled = true;
  let padName = '';
  const listeners = new Set();
  let capture = null; // rebinding: called with the next key code

  function onKey(e, down) {
    if (capture && down) {
      e.preventDefault();
      const fn = capture;
      capture = null;
      fn(e.code === 'Escape' ? null : e.code);
      return;
    }
    if (!enabled || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, dialog[open]')) return;
    const action = byCode.get(e.code);
    if (!action) return;
    e.preventDefault();
    if (down) held.add(action); else held.delete(action);
  }
  window.addEventListener('keydown', (e) => onKey(e, true));
  window.addEventListener('keyup', (e) => onKey(e, false));
  window.addEventListener('blur', () => held.clear());
  document.addEventListener('visibilitychange', () => { if (document.hidden) held.clear(); });

  function readPad() {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()] : [];
    const pad = pads.find((p) => p && p.connected);
    padName = pad ? pad.id : '';
    if (!pad) return null;
    const actions = new Set();
    for (const [i, action] of Object.entries(PAD)) {
      const b = pad.buttons[i];
      if (b && (b.pressed || b.value > 0.5)) actions.add(action);
    }
    const ax = (i) => {
      const v = pad.axes[i] || 0;
      return Math.abs(v) < DEADZONE ? 0 : v;
    };
    return { actions, left: [ax(0), -ax(1)], right: [ax(2), -ax(3)] };
  }

  let lastButtons = -1;
  function read() {
    const pad = enabled ? readPad() : null;
    const all = new Set(enabled ? held : []);
    if (enabled) for (const set of virtual.values()) for (const a of set) all.add(a);
    if (pad) for (const a of pad.actions) all.add(a);

    let buttons = 0;
    for (const a of all) if (a in BIT) buttons |= 1 << BIT[a];
    const axis = (neg, pos) => (all.has(pos) ? 1 : 0) - (all.has(neg) ? 1 : 0);
    let lx = axis('cp-left', 'cp-right');
    let ly = axis('cp-down', 'cp-up');
    let rx = axis('cs-left', 'cs-right');
    let ry = axis('cs-down', 'cs-up');
    if (lx && ly) { lx *= Math.SQRT1_2; ly *= Math.SQRT1_2; }
    if (enabled) {
      for (const s of [sticks.model, sticks.touch, pad?.left || [0, 0]]) {
        if (Math.abs(s[0]) + Math.abs(s[1]) > Math.abs(lx) + Math.abs(ly)) [lx, ly] = s;
      }
      if (pad && Math.abs(pad.right[0]) + Math.abs(pad.right[1]) > Math.abs(rx) + Math.abs(ry)) [rx, ry] = pad.right;
    }
    const state = { buttons, lx, ly, rx, ry, fast: all.has('fast'), actions: all };
    if (buttons !== lastButtons) {
      lastButtons = buttons;
      for (const fn of listeners) fn(state);
    }
    return state;
  }

  return {
    read,
    get keys() { return { ...keys }; },
    get gamepad() { return padName; },
    // 'model' / 'touch' sources: buttons clicked on the 3D console or the on-screen pad
    setVirtual(source, action, down) {
      if (!virtual.has(source)) virtual.set(source, new Set());
      const set = virtual.get(source);
      if (down) set.add(action); else set.delete(action);
    },
    clearVirtual(source) { virtual.get(source)?.clear(); },
    setStick(source, x, y) { sticks[source] = [x, y]; },
    setEnabled(on) {
      enabled = on;
      if (!on) { held.clear(); for (const s of virtual.values()) s.clear(); sticks.model = [0, 0]; sticks.touch = [0, 0]; }
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // Waits for the next key press; resolves with its code, or null for Esc.
    captureKey() {
      return new Promise((resolve) => { capture = resolve; });
    },
    cancelCapture() { if (capture) { const fn = capture; capture = null; fn(undefined); } },
    bind(action, code) {
      // a key drives one action: take it away from whatever had it
      for (const [a, c] of Object.entries(keys)) if (c === code && a !== action) keys[a] = '';
      keys[action] = code || '';
      reindex();
      try { localStorage.setItem(STORE, JSON.stringify(keys)); } catch { /* not persisted */ }
    },
    reset() {
      keys = { ...DEFAULT_KEYS };
      reindex();
      try { localStorage.removeItem(STORE); } catch { /* ignore */ }
    },
  };
}
