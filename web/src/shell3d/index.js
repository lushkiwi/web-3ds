// The shell: shows a running game on a handheld's two screens, either on a 3D
// model of the console ('3d') or as two plain screens stacked ('flat'), and
// turns pointers on the bottom screen into 3DS touch coordinates.
//
//   const shell = createShell(el, { mode: '3d' });
//   shell.setSource(canvas, { top: { x, y, w, h }, bottom: { x, y, w, h } });
//   shell.frame();                          // after each new frame
//   shell.onTouch((x, y, down) => {});      // x 0..319, y 0..239
//   shell.onButton((name, down) => {});     // clicks on the model's buttons
//   shell.onStick((x, y) => {});            // circle pad drag, -1..1, y up
//   shell.press('a', true);                 // show a key / gamepad press
//   shell.setMode('flat'); shell.setLid(false); shell.dispose();
//
// Options: mode ('3d' | 'flat'), lid (open, default true), color (shell hex),
// flatScaling ('auto' | 'integer' | 'fit', see flat.js), background (CSS
// colour; default transparent), pixelRatioCap (3D only, default 2), insets
// ({ top, right, bottom, left } CSS px the framing leaves free for page UI).
// Extras beyond the sketch: setStick(x, y) shows a gamepad stick on the
// circle pad, setInsets(), resetView(), screenToClient(which, x, y), and the
// on* methods return an unsubscribe function.
//
// The source: an HTMLCanvasElement, OffscreenCanvas, ImageBitmap or
// HTMLVideoElement. frame() uploads it before returning, so a canvas can be
// redrawn and an ImageBitmap closed straight after. Video frames are picked
// up by themselves. Without rects, a 400k × 480k source is taken as the top
// screen above the bottom one (stackedRects(k)).
import { createView3d } from './view3d.js';
import { createFlat } from './flat.js';
import { sourceSize } from './screens.js';

export const SCREEN = { top: { w: 400, h: 240 }, bottom: { w: 320, h: 240 } };
export const BUTTONS = ['a', 'b', 'x', 'y', 'l', 'r', 'zl', 'zr', 'start', 'select', 'home', 'up', 'down', 'left', 'right'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TOUCH_SLOP = 4; // 3DS px around the bottom screen that still start a touch

// A source laid out like the 3DS framebuffer at any whole scale: the top
// screen above, the bottom screen centred under it (400k × 480k).
export function stackedRects(k = 1) {
  return {
    top: { x: 0, y: 0, w: 400 * k, h: 240 * k },
    bottom: { x: 40 * k, y: 240 * k, w: 320 * k, h: 240 * k },
  };
}

export function createShell(container, options = {}) {
  const opts = { mode: '3d', lid: true, color: undefined, flatScaling: 'auto', background: null, pixelRatioCap: 2, insets: null, ...options };
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const host = document.createElement('div');
  host.className = 'shell3d';
  Object.assign(host.style, { position: 'absolute', inset: '0', overflow: 'hidden', background: opts.background || '' });
  container.appendChild(host);

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reducedMotion = () => motionQuery.matches;

  const listeners = { touch: new Set(), button: new Set(), stick: new Set() };
  const call = (set, ...args) => {
    for (const fn of set) {
      try {
        fn(...args);
      } catch (err) {
        console.error(err);
      }
    }
  };
  const emit = {
    touch: (x, y, down) => call(listeners.touch, x, y, down),
    button: (name, down) => call(listeners.button, name, down),
    stick: (x, y) => call(listeners.stick, x, y),
  };
  const subscribe = (set, fn) => {
    set.add(fn);
    return () => set.delete(fn);
  };

  let mode = null;
  let view = null; // the 3D view, made the first time it's needed
  let flat = null;
  let source = null;
  let rects = null;
  let lidOpen = !!opts.lid;
  let videoCb = 0;
  let disposed = false;
  const pressed = new Set();

  // ── flat mode ──────────────────────────────────────────────────────────────
  let flatTouch = null; // { id, x, y }
  function ensureFlat() {
    if (flat) return flat;
    flat = createFlat(host, { scaling: opts.flatScaling, background: opts.background, insets: opts.insets });
    flat.onResize = () => mode === 'flat' && flat.draw(source, rects, lidOpen);
    const c = flat.canvas;
    const nearBottom = (p) => p.x >= -TOUCH_SLOP && p.x < 320 + TOUCH_SLOP && p.y >= -TOUCH_SLOP && p.y < 240 + TOUCH_SLOP;
    const at = (e) => {
      const p = flat.toBottom(e.clientX, e.clientY);
      return p && { near: nearBottom(p), x: clamp(Math.floor(p.x), 0, 319), y: clamp(Math.floor(p.y), 0, 239) };
    };
    c.addEventListener('pointerdown', (e) => {
      if (flatTouch || !lidOpen || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const p = at(e);
      // a finger a few pixels off the edge still means the edge
      if (!p?.near) return;
      e.preventDefault();
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* already gone */
      }
      flatTouch = { id: e.pointerId, x: p.x, y: p.y };
      emit.touch(p.x, p.y, true);
    });
    c.addEventListener('pointermove', (e) => {
      if (!flatTouch || e.pointerId !== flatTouch.id) return;
      const p = at(e);
      if (!p || (p.x === flatTouch.x && p.y === flatTouch.y)) return;
      flatTouch.x = p.x;
      flatTouch.y = p.y;
      emit.touch(p.x, p.y, true);
    });
    const up = (e) => {
      if (!flatTouch || (e && e.pointerId !== flatTouch.id)) return;
      const { x, y } = flatTouch;
      flatTouch = null;
      emit.touch(x, y, false);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) c.addEventListener(type, up);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    flat.release = () => up(null);
    return flat;
  }

  // ── 3D mode ────────────────────────────────────────────────────────────────
  function ensureView() {
    if (view) return view;
    view = createView3d(host, { color: opts.color, reducedMotion, pixelRatioCap: opts.pixelRatioCap, insets: opts.insets, emit });
    view.setLid(lidOpen);
    for (const name of pressed) view.press(name, true);
    if (source) view.setSource(source, rects);
    return view;
  }

  function setMode(m) {
    if (m !== '3d' && m !== 'flat') throw new Error(`shell: unknown mode ${m}`);
    if (m === mode) return;
    if (m === '3d') {
      try {
        ensureView();
      } catch (err) {
        // no WebGL: flat still works
        console.warn('shell: 3D mode unavailable, staying flat', err);
        if (mode === 'flat') return;
        m = 'flat';
      }
    }
    mode = m;
    if (m === '3d') {
      flat?.release();
      if (flat) flat.canvas.style.display = 'none';
      view.setActive(true);
    } else {
      view?.setActive(false);
      ensureFlat().canvas.style.display = 'block';
      flat.draw(source, rects, lidOpen);
    }
  }

  function frame() {
    if (disposed) return;
    if (mode === '3d') view.frameReady();
    else flat.draw(source, rects, lidOpen);
  }

  function watchVideo() {
    if (videoCb && source?.cancelVideoFrameCallback) source.cancelVideoFrameCallback(videoCb);
    videoCb = 0;
    if (!(source instanceof HTMLVideoElement) || !source.requestVideoFrameCallback) return;
    const v = source;
    const next = () => {
      if (source !== v || disposed) return;
      frame();
      videoCb = v.requestVideoFrameCallback(next);
    };
    videoCb = v.requestVideoFrameCallback(next);
  }

  function setSource(src, r) {
    const changed = src !== source;
    if (!r) {
      // no rectangles: assume the stacked 3DS layout at whatever scale fits
      const [w, h] = sourceSize(src);
      r = stackedRects(w / 400 || 1);
      if (src && Math.abs(h - r.top.h * 2) > 1) console.warn('shell: source is not 400k×480k; pass rects to setSource');
    }
    source = src || null;
    rects = r;
    if (changed && source instanceof HTMLVideoElement) watchVideo();
    if (view) view.setSource(source, rects);
    if (mode === 'flat') flat.draw(source, rects, lidOpen);
  }

  const onBlur = () => {
    view?.releaseAll();
    flat?.release();
  };
  window.addEventListener('blur', onBlur);

  setMode(opts.mode);

  return {
    setSource,
    frame,
    onTouch: (fn) => subscribe(listeners.touch, fn),
    onButton: (fn) => subscribe(listeners.button, fn),
    onStick: (fn) => subscribe(listeners.stick, fn),
    press(name, down = true) {
      if (down) pressed.add(name);
      else pressed.delete(name);
      view?.press(name, down);
    },
    // show the circle pad deflected, -1..1 (y up), for a gamepad stick
    setStick(x, y) {
      view?.setStick(x, y);
    },
    setMode,
    get mode() {
      return mode;
    },
    setLid(open) {
      lidOpen = !!open;
      view?.setLid(lidOpen);
      if (!lidOpen) flat?.release();
      if (mode === 'flat') flat.draw(source, rects, lidOpen);
    },
    get lidOpen() {
      return lidOpen;
    },
    resetView() {
      view?.resetView();
    },
    // Keep the screens clear of page UI: CSS px at each edge of the container
    // that the framing should leave free ({ top, right, bottom, left }).
    setInsets(insets) {
      opts.insets = insets;
      view?.setInsets(insets);
      if (flat) {
        flat.setInsets(insets);
        if (mode === 'flat') flat.draw(source, rects, lidOpen);
      }
    },
    // Where pixel (x, y) of the 'top' or 'bottom' screen is on the page, in
    // client px: for tests, or for placing UI next to a screen.
    screenToClient(which, x, y) {
      if (mode === '3d') return view.screenToClient(which, x, y);
      const b = flat.canvas.getBoundingClientRect();
      const d = flat.boxes[which];
      const { w, h } = SCREEN[which];
      const k = b.width / flat.canvas.width;
      return { x: b.left + (d.x + (x / w) * d.w) * k, y: b.top + (d.y + (y / h) * d.h) * k };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (videoCb && source?.cancelVideoFrameCallback) source.cancelVideoFrameCallback(videoCb);
      window.removeEventListener('blur', onBlur);
      view?.dispose();
      flat?.dispose();
      host.remove();
      for (const s of Object.values(listeners)) s.clear();
    },
  };
}
