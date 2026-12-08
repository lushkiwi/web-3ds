// 3D mode: the console model, lit and framed so its two screens are big enough
// to play on, drawn only when something changes.
//
// Pointer input on the canvas goes, in order of what is under it:
//  - the bottom screen: a touch, followed until the pointer lets go (it can
//    slide off the edge and is clamped to it), never a camera move;
//  - a button: held while pressed; the D-pad can roll between directions and
//    the circle pad is dragged like a stick;
//  - anything else: one pointer orbits a little, two pinch to zoom and pan,
//    the wheel zooms about the cursor, a double click resets the view.
import * as THREE from 'three';
import { createDevice, SPEC } from './device.js';
import { studioEnvironment } from './materials.js';
import { screenMaterial, SourceTexture, sourceSize } from './screens.js';

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const FOV = 24; // narrow: the screens stay close to rectangles
const TAN = Math.tan((FOV * DEG) / 2);
const LID_TIME = 1.1; // seconds to open or close
const ORBIT = { yaw: 28 * DEG, pitch: 18 * DEG, perPx: 0.25 * DEG };
const ZOOM = { min: 0.8, max: 3 };
const STICK_MM = 6; // circle pad travel for full deflection, measured at the pointer
const STICK_SHOW_MM = 1.6; // how far the pad itself slides
const TOUCH_SLOP = 4; // 3DS px around the bottom screen that still start a touch
const PART = { up: 'dpad', down: 'dpad', left: 'dpad', right: 'dpad' };

export function createView3d(host, { color, reducedMotion, pixelRatioCap = 2, insets, emit }) {
  // ── renderer and scene ─────────────────────────────────────────────────────
  const canvas = document.createElement('canvas');
  canvas.className = 'shell3d-gl';
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    display: 'block',
    touchAction: 'none',
    userSelect: 'none',
    webkitUserSelect: 'none',
    outline: 'none',
  });
  host.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false; // only when the model moves, not per game frame
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(renderer);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 20, 3000);

  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(-180, 260, 320);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = key.shadow.camera.bottom = -125;
  key.shadow.camera.right = key.shadow.camera.top = 125;
  key.shadow.camera.near = 200;
  key.shadow.camera.far = 720;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.25;
  key.shadow.radius = 3;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffd9d2, 0.5);
  rim.position.set(240, 120, -200);
  scene.add(rim);

  const mats = { top: screenMaterial(), bottom: screenMaterial() };
  const device = createDevice({ color, screenMaterials: mats, reducedMotion: reducedMotion() });
  const rig = new THREE.Group();
  rig.add(device.group);
  scene.add(rig);
  const tex = new SourceTexture(renderer);

  // ── poses ──────────────────────────────────────────────────────────────────
  // Open, the camera looks straight down the bisector of the two halves, so
  // each screen is only 12.5° off square to it. Closed, it looks down on the
  // lid from the front.
  const qOpen = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 90 * DEG - (Math.PI - SPEC.OPEN_ANGLE) / 2);
  const qClosed = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 58 * DEG);
  const closedPivot = new THREE.Vector3(0, (SPEC.LID_Y0 + SPEC.LID_H - SPEC.HB) / 2, 0);
  const pivot = new THREE.Vector3();
  const qOrbit = new THREE.Quaternion();
  const eOrbit = new THREE.Euler();

  const lid = { p: 1, target: 1 };
  // zoom/x/y/yaw/pitch are what is drawn and ease toward the t* targets
  const view = { zoom: 1, x: 0, y: 0, yaw: 0, pitch: 0, tz: 1, tx: 0, ty: 0, tyaw: 0, tpitch: 0 };
  const dist = { open: 400, closed: 500 };
  const size = { w: 1, h: 1 };
  let inset = { top: 0, right: 0, bottom: 0, left: 0, ...insets };

  // How far back the camera must be for a box ±halfW × ±halfH mm around the
  // pivot to fit the part of the canvas the insets leave free.
  function fitDist(halfW, halfH) {
    const aw = Math.max(1, size.w - inset.left - inset.right);
    const ah = Math.max(1, size.h - inset.top - inset.bottom);
    return Math.max((halfH * size.h) / (ah * TAN), (halfW * size.w) / (aw * TAN * camera.aspect));
  }
  // Open: both screens fill the height (they span about ±74 mm around the
  // hinge; the home button reaches -80), with the console's sides in view if
  // the window is wide enough. Upright on a phone, the top screen fills the
  // width instead.
  function frameDists() {
    const aw = Math.max(1, size.w - inset.left - inset.right);
    const ah = Math.max(1, size.h - inset.top - inset.bottom);
    const narrow = aw / ah < 0.85;
    dist.open = fitDist(narrow ? 55.5 : 84, 85);
    dist.closed = fitDist(narrow ? 82 : 95, 62);
    // centre the picture in the free area
    camera.setViewOffset(size.w, size.h, -(inset.left - inset.right) / 2, -(inset.top - inset.bottom) / 2, size.w, size.h);
  }
  const OPEN_CY = -4; // look a little below the hinge: the home button sits lower than the lid's top
  const poseK = () => ease(clamp01(lid.p / 0.72));
  const baseDist = () => lerp(dist.closed, dist.open, poseK());

  function clampView() {
    view.tz = clamp(view.tz, ZOOM.min, ZOOM.max);
    // slide no further than the console's edges
    const h = (baseDist() / view.tz) * TAN;
    const lx = Math.max(0, 85 - h * camera.aspect);
    const ly = Math.max(0, 85 - h);
    view.tx = clamp(view.tx, -lx, lx);
    view.ty = clamp(view.ty, -ly, ly);
    view.tyaw = clamp(view.tyaw, -ORBIT.yaw, ORBIT.yaw);
    view.tpitch = clamp(view.tpitch, -ORBIT.pitch, ORBIT.pitch);
  }
  // Zoom to z, keeping whatever is under (cx, cy) (canvas px) where it is.
  function zoomAt(z, cx = size.w / 2, cy = size.h / 2) {
    z = clamp(z, ZOOM.min, ZOOM.max);
    const base = baseDist();
    const dh = (base / view.tz - base / z) * TAN;
    view.tx += ((cx / size.w) * 2 - 1) * camera.aspect * dh;
    view.ty += (1 - (cy / size.h) * 2) * dh;
    view.tz = z;
    clampView();
    invalidate();
  }
  function panBy(dx, dy) {
    const mmPerPx = (2 * (baseDist() / view.tz) * TAN) / size.h;
    view.tx -= dx * mmPerPx;
    view.ty += dy * mmPerPx;
    clampView();
    invalidate();
  }
  function resetView() {
    Object.assign(view, { tz: 1, tx: 0, ty: 0, tyaw: 0, tpitch: 0 });
    invalidate();
  }

  // ── drawing on demand ──────────────────────────────────────────────────────
  // invalidate() asks for an animation frame; the frame steps whatever is
  // moving and asks for another only while something still is. A new game
  // frame (frameReady) is drawn right away, in the same task, unless an
  // animation frame is already coming that will draw it anyway.
  let raf = 0;
  let last = 0;
  let disposed = false;
  let active = true;
  let shadowsDirty = true;
  let flushQueued = false;
  let screenDirty = false;
  let screensOn = 0;
  let rects = null;
  let source = null;
  const stick = { x: 0, y: 0, ex: 0, ey: 0 }; // shown: pointer drag, or ex/ey from setStick

  function invalidate() {
    if (!raf && !disposed && active) raf = requestAnimationFrame(tick);
  }

  function step(dt) {
    let moving = false;
    const snap = reducedMotion();
    if (lid.p !== lid.target) {
      const d = snap ? 1 : dt / LID_TIME;
      lid.p = lid.target > lid.p ? Math.min(1, lid.p + d) : Math.max(0, lid.p - d);
      moving = true;
      shadowsDirty = true;
    }
    const k = snap ? 1 : 1 - Math.exp(-dt * (pinch || orbit ? 30 : 12));
    for (const [cur, tgt] of [['x', 'tx'], ['y', 'ty'], ['yaw', 'tyaw'], ['pitch', 'tpitch']]) {
      const v = lerp(view[cur], view[tgt], k);
      view[cur] = Math.abs(v - view[tgt]) < 1e-4 ? view[tgt] : v;
      if (view[cur] !== view[tgt]) moving = true;
    }
    const z = view.zoom * Math.pow(view.tz / view.zoom, k);
    view.zoom = Math.abs(z / view.tz - 1) < 1e-4 ? view.tz : z;
    if (view.zoom !== view.tz) moving = true;
    if (device.update(dt)) shadowsDirty = true;
    if (device.busy) moving = true;
    return moving;
  }

  function place() {
    const pk = poseK();
    const lidK = ease(clamp01((lid.p - 0.14) / 0.86));
    device.setLidAngle(lidK * SPEC.OPEN_ANGLE);
    pivot.lerpVectors(closedPivot, SPEC.HINGE, pk);
    device.group.position.copy(pivot).negate();
    eOrbit.set(view.pitch, view.yaw, 0);
    qOrbit.setFromEuler(eOrbit);
    rig.quaternion.slerpQuaternions(qClosed, qOpen, pk).premultiply(qOrbit);
    const cy = view.y + OPEN_CY * pk;
    camera.position.set(view.x, cy, baseDist() / view.zoom);
    camera.lookAt(view.x, cy, 0);
    // the screens light up as the lid finishes opening
    const on = lid.target === 1 ? clamp01((lid.p - 0.85) / 0.15) : 0;
    if (on !== screensOn) {
      screensOn = on;
      device.setPower(on > 0);
    }
    for (const m of [mats.top, mats.bottom]) m.uniforms.level.value = on;
    const c = device.circlePad;
    const sx = stick.drag ? stick.x : stick.ex;
    const sy = stick.drag ? stick.y : stick.ey;
    c.position.x = device.padCenter.x + sx * STICK_SHOW_MM;
    c.position.z = device.padCenter.z - sy * STICK_SHOW_MM;
  }

  function draw() {
    place();
    if (shadowsDirty) {
      renderer.shadowMap.needsUpdate = true;
      shadowsDirty = false;
    }
    renderer.render(scene, camera);
    screenDirty = false;
  }

  function tick(now) {
    raf = 0;
    if (disposed || !active) return;
    const dt = last && now - last < 100 ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
    last = now;
    const moving = step(dt);
    draw();
    if (moving) invalidate();
    else {
      last = 0;
      checkMips();
    }
  }

  function flush() {
    flushQueued = false;
    if (screenDirty && !raf && active && !disposed) draw();
  }
  function frameReady() {
    if (!source || !tex.texture) return;
    // Upload now, so the caller may reuse or close the source as soon as
    // frame() returns; the draw itself can wait for the end of the task.
    tex.update();
    if (active) renderer.initTexture(tex.texture);
    screenDirty = true;
    if (!flushQueued) {
      flushQueued = true;
      queueMicrotask(flush);
    }
  }

  // ── the picture on the screens ─────────────────────────────────────────────
  function bindTexture(t) {
    for (const which of ['top', 'bottom']) {
      const u = mats[which].uniforms;
      u.map.value = t;
      u.hasMap.value = t && rects?.[which] ? 1 : 0;
      if (t) u.texSize.value.set(...sourceSize(t.image));
      const r = rects?.[which];
      if (r) u.rect.value.set(r.x, r.y, r.x + r.w, r.y + r.h);
    }
  }
  function setSource(src, r) {
    source = src;
    rects = r;
    bindTexture(tex.set(src));
    frameReady();
  }
  // Mipmaps only pay off when the frame is drawn well under its own size
  // (a 3x-4x render in a small window). Decided whenever the view comes to rest.
  function checkMips() {
    if (!source || !rects?.top) return;
    const pxPerMm = size.h * renderer.getPixelRatio() / (2 * (baseDist() / view.zoom) * TAN);
    const shrink = rects.top.w / (SPEC.TOP.w * pxPerMm);
    const want = tex.mips ? shrink > 1.3 : shrink > 1.6;
    if (want !== tex.mips) {
      bindTexture(tex.set(source, want));
      tex.update();
      draw();
    }
  }

  // ── size ───────────────────────────────────────────────────────────────────
  function resize() {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    const pr = Math.min(window.devicePixelRatio || 1, pixelRatioCap);
    if (w === size.w && h === size.h && pr === renderer.getPixelRatio()) return;
    size.w = w;
    size.h = h;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    frameDists();
    camera.updateProjectionMatrix();
    clampView();
    shadowsDirty = true;
    // setSize clears the canvas: draw now, before the browser shows it blank
    if (active) draw();
    checkMips();
  }

  // ── pointer input ──────────────────────────────────────────────────────────
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmp = new THREE.Vector3();
  const plane = new THREE.Plane();
  const normal = new THREE.Vector3();
  function aim(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
  }
  function pick(e) {
    aim(e);
    return raycaster.intersectObjects(device.targets, false)[0] || null;
  }
  // Where the ray meets the plane of `mesh` (extended past its edges), in the
  // mesh's own coordinates.
  function onPlaneOf(mesh, planeNormal = new THREE.Vector3(0, 0, 1)) {
    mesh.updateWorldMatrix(true, false);
    normal.copy(planeNormal).transformDirection(mesh.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(normal, mesh.getWorldPosition(tmp));
    if (!raycaster.ray.intersectPlane(plane, tmp)) return null;
    return mesh.worldToLocal(tmp);
  }
  // A point on the bottom screen's plane in 3DS pixels, clamped to the screen.
  function touchPoint() {
    const p = onPlaneOf(device.screens.bottom);
    if (!p) return null;
    const x = (p.x / SPEC.BOT.w + 0.5) * SPEC.BOT.px[0];
    const y = (0.5 - p.y / SPEC.BOT.h) * SPEC.BOT.px[1];
    const S = TOUCH_SLOP;
    return {
      x: clamp(Math.floor(x), 0, SPEC.BOT.px[0] - 1),
      y: clamp(Math.floor(y), 0, SPEC.BOT.px[1] - 1),
      near: x >= -S && x < SPEC.BOT.px[0] + S && y >= -S && y < SPEC.BOT.px[1] + S,
    };
  }
  // the D-pad direction under a hit
  function dirAt(hit) {
    const local = device.group.worldToLocal(hit.point.clone());
    const dx = local.x - device.dpadCenter.x;
    const dz = local.z - device.dpadCenter.z;
    if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? 'right' : 'left';
    return dz > 0 ? 'down' : 'up';
  }
  // the circle pad's deflection under the pointer, -1..1 each way, y up
  function stickAt() {
    const local = onPlaneOf(device.group, new THREE.Vector3(0, 1, 0)); // the console's top face
    if (!local) return { x: 0, y: 0 };
    let x = (local.x - device.padCenter.x) / STICK_MM;
    let y = -(local.z - device.padCenter.z) / STICK_MM;
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    return { x, y };
  }

  const pointers = new Map(); // pointerId → what it is doing
  let touchId = null; // the one pointer on the touch screen
  let orbit = null;
  let pinch = null;
  let lastTap = 0;
  const lidOpen = () => lid.target === 1 && lid.p === 1;

  function capture(e) {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* already gone; its pointerup still arrives */
    }
  }
  function buttonDown(id, name, part) {
    pointers.set(id, { kind: 'button', name, part });
    device.hold(part, true);
    emit.button(name, true);
    invalidate();
  }
  function buttonUp(p) {
    device.hold(p.part, false);
    emit.button(p.name, false);
    invalidate();
  }
  const bgPointers = () => [...pointers.values()].filter((p) => p.kind === 'bg');
  function startPinch() {
    const [a, b] = bgPointers();
    pinch = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    orbit = null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    const hit = pick(e);
    const ud = { ...hit?.object.userData };
    // a finger landing just off the touch screen's edge (on the bezel) means the edge
    if (e.button === 0 && lidOpen() && !ud.action && ud.screen !== 'bottom' && touchPoint()?.near) ud.screen = 'bottom';
    if (e.button === 0 && lidOpen()) {
      if (ud.screen === 'bottom' && touchId === null) {
        touchId = e.pointerId;
        pointers.set(e.pointerId, { kind: 'touch' });
        capture(e);
        const t = touchPoint();
        if (t) {
          pointers.get(e.pointerId).last = t;
          emit.touch(t.x, t.y, true);
        }
        e.preventDefault();
        return;
      }
      if (ud.action === 'dir') {
        capture(e);
        buttonDown(e.pointerId, dirAt(hit), 'dpad');
        return;
      }
      if (ud.action === 'stick') {
        capture(e);
        pointers.set(e.pointerId, { kind: 'stick' });
        stick.drag = true;
        Object.assign(stick, stickAt());
        emit.stick(stick.x, stick.y);
        shadowsDirty = true;
        invalidate();
        return;
      }
      if (ud.action) {
        capture(e);
        buttonDown(e.pointerId, ud.action, ud.button);
        return;
      }
    }
    if (ud.screen === 'bottom') return; // a second finger on the touch screen does nothing
    // background: orbit (left / one finger), pan (middle, right, or shift)
    capture(e);
    const pan = e.button === 1 || e.button === 2 || e.shiftKey;
    pointers.set(e.pointerId, { kind: 'bg', x: e.clientX, y: e.clientY, pan });
    if (bgPointers().length === 2) startPinch();
    else if (bgPointers().length === 1) orbit = { id: e.pointerId, pan };
    // double click or double tap on the background: back to the default view
    const now = performance.now();
    if (now - lastTap < 320 && e.button === 0) resetView();
    lastTap = e.button === 0 ? now : 0;
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') hover(e);
      return;
    }
    if (p.kind === 'touch') {
      aim(e);
      const t = touchPoint();
      if (t && (t.x !== p.last?.x || t.y !== p.last?.y)) {
        p.last = t;
        emit.touch(t.x, t.y, true);
      }
    } else if (p.kind === 'button' && p.part === 'dpad') {
      // a thumb held on the D-pad can roll to another direction
      const hit = pick(e);
      if (hit?.object.userData.action !== 'dir') return;
      const dir = dirAt(hit);
      if (dir !== p.name) {
        buttonUp(p);
        buttonDown(e.pointerId, dir, 'dpad');
      }
    } else if (p.kind === 'stick') {
      aim(e);
      const s = stickAt();
      if (s.x !== stick.x || s.y !== stick.y) {
        Object.assign(stick, s);
        emit.stick(s.x, s.y);
        shadowsDirty = true;
        invalidate();
      }
    } else if (p.kind === 'bg') {
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (pinch) {
        const [a, b] = bgPointers();
        const now = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const r = canvas.getBoundingClientRect();
        panBy(now.x - pinch.x, now.y - pinch.y);
        zoomAt((view.tz * now.d) / pinch.d, now.x - r.left, now.y - r.top);
        pinch = now;
      } else if (orbit?.id === e.pointerId) {
        if (orbit.pan || view.tz > 1.05 && e.pointerType !== 'mouse') panBy(dx, dy);
        else {
          view.tyaw += dx * ORBIT.perPx;
          view.tpitch += dy * ORBIT.perPx;
          clampView();
          invalidate();
        }
      }
    }
  });

  function release(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    if (p.kind === 'touch') {
      touchId = null;
      const t = p.last;
      if (t) emit.touch(t.x, t.y, false);
    } else if (p.kind === 'button') {
      buttonUp(p);
    } else if (p.kind === 'stick') {
      stick.drag = false;
      stick.x = stick.y = 0;
      emit.stick(0, 0);
      shadowsDirty = true;
      invalidate();
    } else if (p.kind === 'bg') {
      pinch = null;
      const rest = bgPointers();
      orbit = rest.length === 1 ? { id: [...pointers.entries()].find(([, v]) => v === rest[0])[0], pan: rest[0].pan } : null;
    }
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, release);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.h : 1;
      const dy = clamp(e.deltaY * unit, -240, 240);
      const r = canvas.getBoundingClientRect();
      zoomAt(view.tz * Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0022)), e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );
  // Safari's trackpad pinch: keep the page itself from zooming
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) canvas.addEventListener(type, (e) => e.preventDefault());

  let hoverQueued = null;
  function hover(e) {
    // at most one raycast per frame
    if (hoverQueued) {
      hoverQueued = e;
      return;
    }
    hoverQueued = e;
    requestAnimationFrame(() => {
      const ev = hoverQueued;
      hoverQueued = null;
      if (disposed || !ev) return;
      const hit = lidOpen() ? pick(ev) : null;
      const ud = hit?.object.userData || {};
      canvas.style.cursor = ud.action ? 'pointer' : ud.screen === 'bottom' ? 'default' : orbitCursor;
    });
  }
  const orbitCursor = 'grab';

  // Let go of everything: the page lost focus mid-press.
  function releaseAll() {
    for (const [id] of [...pointers]) release({ pointerId: id });
  }

  // ── keeping the size right ─────────────────────────────────────────────────
  const ro = new ResizeObserver(() => resize());
  ro.observe(host);
  let dprQuery = null;
  const onDpr = () => {
    watchDpr();
    resize();
  };
  function watchDpr() {
    dprQuery?.removeEventListener('change', onDpr);
    dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    dprQuery.addEventListener('change', onDpr);
  }
  watchDpr();
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    shadowsDirty = true;
    tex.update();
    invalidate();
  });

  resize();
  // compile everything before the first frame is needed
  renderer.compile(scene, camera);
  invalidate();

  const held = new Map(); // shell.press(): name → part, so repeats don't stack
  return {
    canvas,
    setSource,
    frameReady,
    press(name, down) {
      const part = PART[name] || name;
      if (down) {
        if (held.has(name)) return;
        held.set(name, part);
        device.hold(part, true);
      } else {
        if (!held.has(name)) return;
        held.delete(name);
        device.hold(part, false);
      }
      invalidate();
    },
    setStick(x, y) {
      stick.ex = clamp(x, -1, 1);
      stick.ey = clamp(y, -1, 1);
      shadowsDirty = true;
      invalidate();
    },
    setLid(open) {
      lid.target = open ? 1 : 0;
      if (!open) releaseAll();
      invalidate();
    },
    resetView,
    setInsets(v) {
      inset = { top: 0, right: 0, bottom: 0, left: 0, ...v };
      size.w = 0; // force a resize pass
      resize();
    },
    setActive(on) {
      active = on;
      canvas.style.display = on ? 'block' : 'none';
      if (on) {
        size.w = 0; // force a resize pass
        resize();
        invalidate();
      } else {
        releaseAll();
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    releaseAll,
    // where pixel (x, y) of a screen is on the page, in client px (for tests)
    screenToClient(which, x, y) {
      place();
      const m = device.screens[which];
      const S = which === 'top' ? SPEC.TOP : SPEC.BOT;
      m.updateWorldMatrix(true, false);
      const v = new THREE.Vector3((x / S.px[0] - 0.5) * S.w, (0.5 - y / S.px[1]) * S.h, 0);
      v.applyMatrix4(m.matrixWorld).project(camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      dprQuery?.removeEventListener('change', onDpr);
      releaseAll();
      tex.drop();
      device.dispose();
      mats.top.dispose();
      mats.bottom.dispose();
      scene.environment?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
