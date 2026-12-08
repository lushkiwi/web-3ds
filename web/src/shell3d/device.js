// The handheld itself: a clamshell, dual-screen console built from procedural
// geometry. Units are millimetres. The origin sits at the centre of the lower
// half's top face; +x is right, +y is up, +z is toward the player.
//
// Adapted from the portfolio's device.js: the depth slider no longer works,
// ZL / ZR were added beside the shoulder buttons, and the two screens are
// textured meshes (see screens.js) rather than DOM laid on with CSS 3D.
import * as THREE from 'three';
import { paint } from './materials.js';

const DEG = Math.PI / 180;

export const SPEC = {
  W: 160,
  D: 93.5,
  HB: 12.5, // lower half thickness
  LID_H: 8.5,
  LID_Y0: 1.1, // underside of the lid when closed
  HINGE_R: 5.5,
  OPEN_ANGLE: 155 * DEG,
  TOP: { w: 106.2, h: 63.72, px: [400, 240] },
  BOT: { w: 84.96, h: 63.72, px: [320, 240] },
};
SPEC.HINGE = new THREE.Vector3(0, SPEC.LID_Y0 + SPEC.LID_H - SPEC.HINGE_R, -SPEC.D / 2 + SPEC.HINGE_R);

export const SHELL_COLORS = [
  { name: 'Metallic Red', hex: '#961a2b' },
  { name: 'Metallic Black', hex: '#1d1e24' },
  { name: 'Metallic Blue', hex: '#1c4aa8' },
  { name: 'Pearl White', hex: '#dedbd4' },
  { name: 'Violet', hex: '#5a2bb8' },
  { name: 'Forest', hex: '#0e6a45' },
];

// ── geometry helpers ─────────────────────────────────────────────────────────

// A flat slab with a rounded-rectangle footprint and rounded top/bottom edges.
// `r` is the corner radius, or [front, back] to round the +z and -z corners
// differently. `b` is the edge rounding, or [top, bottom]. Caps get their own
// vertices so flat faces keep flat normals.
export function roundedSlab(w, d, h, r, b, arcSeg = 12, bevSeg = 5) {
  const [rf, rb] = Array.isArray(r) ? r : [r, r];
  const [bt, bb] = Array.isArray(b) ? b : [b, b];
  const B = Math.max(bt, bb);
  const inset = (rad) => Math.max(rad - B, 0.001);
  const hw = w / 2 - B;
  const hd = d / 2 - B;
  const outline = [];
  const corners = [
    [1, 1, 0, inset(rf)],
    [-1, 1, 90, inset(rf)],
    [-1, -1, 180, inset(rb)],
    [1, -1, 270, inset(rb)],
  ];
  for (const [sx, sz, a0, ri] of corners) {
    const cx = sx * (hw - ri);
    const cz = sz * (hd - ri);
    for (let i = 0; i <= arcSeg; i++) {
      const a = (a0 + (90 * i) / arcSeg) * DEG;
      outline.push([cx + ri * Math.cos(a), cz + ri * Math.sin(a), Math.cos(a), Math.sin(a)]);
    }
  }
  const n = outline.length;

  // [outward offset, y, normal.y, horizontal normal scale]
  const rings = [];
  for (let j = 0; j <= bevSeg; j++) {
    const a = ((Math.PI / 2) * j) / bevSeg;
    rings.push([B - bt + bt * Math.sin(a), h / 2 - bt + bt * Math.cos(a), Math.cos(a), Math.sin(a)]);
  }
  for (let j = 0; j <= bevSeg; j++) {
    const a = ((Math.PI / 2) * j) / bevSeg;
    rings.push([B - bb + bb * Math.cos(a), -h / 2 + bb - bb * Math.sin(a), -Math.sin(a), Math.cos(a)]);
  }

  const pos = [];
  const nor = [];
  const idx = [];
  for (const [o, y, ny, nh] of rings) {
    for (const [x, z, nx, nz] of outline) {
      pos.push(x + nx * o, y, z + nz * o);
      nor.push(nx * nh, ny, nz * nh);
    }
  }
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < n; i++) {
      const i2 = (i + 1) % n;
      const v00 = k * n + i;
      const v01 = k * n + i2;
      const v10 = (k + 1) * n + i;
      const v11 = (k + 1) * n + i2;
      idx.push(v00, v01, v10, v01, v11, v10);
    }
  }
  for (const sign of [1, -1]) {
    const base = pos.length / 3;
    pos.push(0, (sign * h) / 2, 0);
    nor.push(0, sign, 0);
    const o = B - (sign > 0 ? bt : bb);
    for (const [x, z, nx, nz] of outline) {
      pos.push(x + nx * o, (sign * h) / 2, z + nz * o);
      nor.push(0, sign, 0);
    }
    for (let i = 0; i < n; i++) {
      const i2 = (i + 1) % n;
      if (sign > 0) idx.push(base, base + 1 + i2, base + 1 + i);
      else idx.push(base, base + 1 + i, base + 1 + i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return geo;
}

// A round button: flat top, rounded shoulder, straight wall. Sits on y = 0.
export function domeButton(r, h, bev = 0.5, seg = 40) {
  const pts = [new THREE.Vector2(r, 0)];
  for (let j = 0; j <= 6; j++) {
    const a = ((Math.PI / 2) * j) / 6;
    pts.push(new THREE.Vector2(r - bev + bev * Math.cos(a), h - bev + bev * Math.sin(a)));
  }
  pts.push(new THREE.Vector2(0, h));
  return new THREE.LatheGeometry(pts, seg);
}

// A capped cylinder lying along the x axis, with softened ends.
export function barrel(r, len, bev = 1, seg = 48) {
  const pts = [new THREE.Vector2(0, -len / 2)];
  for (let j = 0; j <= 5; j++) {
    const a = ((Math.PI / 2) * j) / 5;
    pts.push(new THREE.Vector2(r - bev + bev * Math.sin(a), -len / 2 + bev - bev * Math.cos(a)));
  }
  for (let j = 0; j <= 5; j++) {
    const a = ((Math.PI / 2) * j) / 5;
    pts.push(new THREE.Vector2(r - bev + bev * Math.cos(a), len / 2 - bev + bev * Math.sin(a)));
  }
  pts.push(new THREE.Vector2(0, len / 2));
  const geo = new THREE.LatheGeometry(pts, seg);
  geo.rotateZ(Math.PI / 2);
  return geo;
}

export function canvasTexture(wPx, hPx, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(wPx);
  canvas.height = Math.round(hPx);
  const ctx = canvas.getContext('2d');
  draw(ctx, canvas);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export const LABEL_FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
// Markings moulded into the shell read as a paler tint of whatever colour it is.
const ENGRAVE = 'rgba(255,225,228,0.42)';
export const GAP = 'rgba(0,0,0,0.6)'; // the dark seam around a button

// A printed-on detail: a transparent texture laid just over a surface.
export const decalMat = (tex, extra = {}) =>
  new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    roughness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    ...extra,
  });

// The buttons a console can press: add(name, obj, action) makes obj (a mesh or
// group) pressable, tagging its meshes with the action a pointer on them runs.
// press(name) clicks one down and back up; hold(name, on) keeps it down while
// a game holds it; update(dt) animates them and says whether any moved.
export function buttonSet({ snap = false } = {}) {
  const all = new Map();
  return {
    add(name, obj, action) {
      all.set(name, { obj, baseY: obj.position.y, k: 0 });
      obj.traverse((o) => {
        if (o.isMesh) {
          o.userData.action = action;
          o.userData.button = name;
        }
      });
    },
    press(name) {
      const p = all.get(name);
      if (p) p.k = 1;
    },
    hold(name, on) {
      const p = all.get(name);
      if (!p) return;
      p.held = Math.max(0, (p.held || 0) + (on ? 1 : -1));
      if (on) p.k = 1;
    },
    // let go of everything (the page lost focus, say)
    releaseAll() {
      for (const p of all.values()) p.held = 0;
    },
    // something is still springing back up (a held button sits still)
    get busy() {
      for (const p of all.values()) if (p.k > 0 && !p.held) return true;
      return false;
    },
    update(dt) {
      let moved = false;
      for (const p of all.values()) {
        if (p.k <= 0 && !p.held) continue;
        // held: all the way down and still; let go: springs back up
        p.k = p.held ? 1 : snap ? 0 : Math.max(0, p.k - dt * 7);
        const y = p.baseY - 0.55 * Math.sin(Math.min(1, p.k) * Math.PI * 0.5);
        if (y !== p.obj.position.y) moved = true;
        p.obj.position.y = y;
      }
      return moved;
    },
  };
}

// ── the console ──────────────────────────────────────────────────────────────

export function createDevice({ color = SHELL_COLORS[0].hex, screenMaterials, reducedMotion = false } = {}) {
  const { W, D, HB, LID_H, LID_Y0, HINGE_R, HINGE, TOP, BOT } = SPEC;
  const shellHex = color;

  const mat = {
    // outer lid: metallic flake under a glassy clearcoat
    gloss: paint(
      { color: shellHex, metalness: 0.75, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.035 },
      { scale: 6, strength: 0.16 },
    ),
    // body, interior and hinge: the same paint without the lacquer
    satin: paint({ color: shellHex, metalness: 0.62, roughness: 0.5 }, { scale: 5, strength: 0.17 }),
    // the shell-coloured buttons, a touch smoother
    button: paint(
      { color: shellHex, metalness: 0.62, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.35 },
      { scale: 5, strength: 0.14 },
    ),
    bezel: new THREE.MeshStandardMaterial({ color: 0x060607, roughness: 0.4, envMapIntensity: 0.25 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x030304, roughness: 0.3, envMapIntensity: 0.05 }),
    pad: new THREE.MeshStandardMaterial({ color: 0xa7a7ad, roughness: 0.6 }),
    padTop: new THREE.MeshStandardMaterial({ color: 0x9a9aa1, roughness: 0.85 }),
    nub: new THREE.MeshStandardMaterial({ color: 0x8c8c93, roughness: 0.7 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.5 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x2b2f38, metalness: 0.7, roughness: 0.1 }),
    hole: new THREE.MeshBasicMaterial({ color: 0x020202 }),
    ledOff: new THREE.MeshBasicMaterial({ color: 0x2a070c }),
    ledBlue: new THREE.MeshBasicMaterial({ color: 0x45b4ff }),
    ledYellow: new THREE.MeshBasicMaterial({ color: 0xffd23e }),
  };
  const shellMats = [mat.gloss, mat.satin, mat.button];

  const group = new THREE.Group();
  const targets = []; // meshes the pointer can hit
  const buttons = buttonSet({ snap: reducedMotion });
  const lit = []; // lights that come on with the power

  const add = (parent, geo, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const flat = (geo) => geo.rotateX(-Math.PI / 2); // lie a plane on the xz plane, facing up
  const pressable = buttons.add;

  // ── lower half ────────────────────────────────────────────────────────────
  // Two shells with a part line between them, like the real casing.
  const SPLIT = 5.4;
  add(group, roundedSlab(W, D, SPLIT + 0.2, [12, 4.5], [3, 0.45]), mat.satin, 0, -(SPLIT + 0.2) / 2, 0);
  add(group, roundedSlab(W - 0.9, D - 0.9, HB - SPLIT, [11.6, 4.1], [0.45, 3.2]), mat.satin, 0, -(HB + SPLIT) / 2, 0);

  // inner face
  const PLATE = { w: W - 5, d: 79.5, zc: 4.5, top: 0.5 };
  add(group, roundedSlab(PLATE.w, PLATE.d, 1, [9.5, 2], 0.35), mat.satin, 0, PLATE.top - 0.5, PLATE.zc);
  const Y0 = PLATE.top;

  // the raised panel that carries the touch screen and the home button
  const PANEL = { w: 94.6, z0: -35.25, z1: 44.9, top: 0.9 };
  add(
    group,
    roundedSlab(PANEL.w, PANEL.z1 - PANEL.z0, 0.9, [5, 1.2], 0.3),
    mat.satin,
    0,
    PANEL.top - 0.45,
    (PANEL.z0 + PANEL.z1) / 2,
  );
  const Y1 = PANEL.top;

  const BOT_Z = 2.4;
  add(group, roundedSlab(BOT.w + 3.2, BOT.h + 3.2, 0.2, 1.2, 0.08), mat.bezel, 0, Y1 - 0.04, BOT_Z);
  add(group, flat(new THREE.PlaneGeometry(BOT.w, BOT.h)), mat.glass, 0, Y1 + 0.1, BOT_Z);

  const bottomAnchor = new THREE.Object3D();
  bottomAnchor.position.set(0, Y1 + 0.17, BOT_Z);
  bottomAnchor.rotation.x = -Math.PI / 2;
  group.add(bottomAnchor);
  // The picture itself, in the anchor's xy plane facing +z (which the anchor
  // turns to face up). Local x runs -w/2..w/2 left to right, y -h/2..h/2
  // bottom to top: touch.js turns a point on it into 3DS pixels.
  const bottomScreen = new THREE.Mesh(new THREE.PlaneGeometry(BOT.w, BOT.h), screenMaterials.bottom);
  bottomScreen.userData.screen = 'bottom';
  bottomAnchor.add(bottomScreen);

  // where the controls sit
  const PAD = { x: -63.2, z: -16.9 };
  const DPAD = { x: -63.2, z: 7.6 };
  const FACE = { x: 63.2, z: -8.8, off: 8.5 };
  const STICK = { x: 54.7, z: -25.9 };
  const START = { x: 54.4, z: 17.4 };
  const SELECT = { x: 54.4, z: 27.2 };

  // seams around the controls and the moulded START / SELECT lettering
  const ppm = 8;
  const baseDecal = canvasTexture(PLATE.w * ppm, PLATE.d * ppm, (ctx) => {
    const X = (x) => (x + PLATE.w / 2) * ppm;
    const Z = (z) => (z - PLATE.zc + PLATE.d / 2) * ppm;
    const disc = (x, z, r, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(X(x), Z(z), r * ppm, 0, Math.PI * 2);
      ctx.fill();
    };
    const ring = (x, z, r, stroke, width) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width * ppm;
      ctx.beginPath();
      ctx.arc(X(x), Z(z), r * ppm, 0, Math.PI * 2);
      ctx.stroke();
    };

    // circle pad: a raised collar around a dark well
    ring(PAD.x, PAD.z, 11.3, 'rgba(0,0,0,0.22)', 0.5);
    ring(PAD.x, PAD.z, 10.7, 'rgba(255,255,255,0.1)', 0.7);
    disc(PAD.x, PAD.z, 9.4, 'rgba(0,0,0,0.72)');

    // d-pad sits in a cross-shaped cutout
    ctx.fillStyle = GAP;
    for (const [aw, ad] of [[21, 7.8], [7.8, 21]]) {
      ctx.beginPath();
      ctx.roundRect(X(DPAD.x - aw / 2), Z(DPAD.z - ad / 2), aw * ppm, ad * ppm, 1.8 * ppm);
      ctx.fill();
    }

    for (const [dx, dz] of [[1, 0], [0, 1], [0, -1], [-1, 0]]) {
      disc(FACE.x + dx * FACE.off, FACE.z + dz * FACE.off, 4.75, GAP);
    }
    disc(STICK.x, STICK.z, 3.8, GAP);
    disc(START.x, START.z, 2.95, GAP);
    disc(SELECT.x, SELECT.z, 2.95, GAP);

    ctx.fillStyle = ENGRAVE;
    ctx.font = `500 ${2.3 * ppm}px ${LABEL_FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('START', X(START.x + 4.2), Z(START.z + 0.1));
    ctx.fillText('SELECT', X(SELECT.x + 4.2), Z(SELECT.z + 0.1));
  });
  add(group, flat(new THREE.PlaneGeometry(PLATE.w, PLATE.d)), decalMat(baseDecal), 0, Y0 + 0.03, PLATE.zc);

  // circle pad
  const circlePad = add(group, domeButton(7.4, 1.7, 0.75), mat.pad, PAD.x, Y0, PAD.z);
  add(circlePad, flat(new THREE.CircleGeometry(5.6, 40)), mat.padTop, 0, 1.72, 0);
  pressable('circle', circlePad, 'stick');
  circlePad.userData.center = PAD;

  // d-pad
  const dpad = new THREE.Group();
  dpad.position.set(DPAD.x, Y0 + 0.75, DPAD.z);
  add(dpad, roundedSlab(19.6, 6.4, 1.5, 1.2, 0.5), mat.button);
  add(dpad, roundedSlab(6.4, 19.6, 1.5, 1.2, 0.5), mat.button);
  const dpadMarks = canvasTexture(160, 160, (ctx) => {
    ctx.strokeStyle = ENGRAVE;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.beginPath();
      ctx.moveTo(80 + dx * 32, 80 + dy * 32);
      ctx.lineTo(80 + dx * 66, 80 + dy * 66);
      ctx.stroke();
    }
  });
  add(dpad, flat(new THREE.PlaneGeometry(19.6, 19.6)), decalMat(dpadMarks), 0, 0.77, 0);
  group.add(dpad);
  pressable('dpad', dpad, 'dir');
  dpad.children.forEach((c) => (c.userData.center = DPAD));

  // face buttons
  const faceLabel = (letter, color) =>
    canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = color;
      ctx.font = `500 88px ${LABEL_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, 64, 70);
    });
  const faces = [
    ['a', 'A', '#ff9da6', 1, 0],
    ['b', 'B', '#f0c63c', 0, 1],
    ['x', 'X', '#5d9bff', 0, -1],
    ['y', 'Y', '#4fd07f', -1, 0],
  ];
  for (const [name, letter, color, dx, dz] of faces) {
    const btn = add(group, domeButton(4.2, 1.5, 0.8), mat.button, FACE.x + dx * FACE.off, Y0, FACE.z + dz * FACE.off);
    add(btn, flat(new THREE.CircleGeometry(2.9, 24)), decalMat(faceLabel(letter, color)), 0, 1.52, 0);
    pressable(name, btn, name);
  }

  // second stick nub, start / select
  add(group, domeButton(3.1, 1.4, 1), mat.nub, STICK.x, Y0, STICK.z);
  pressable('start', add(group, domeButton(2.5, 1, 0.6), mat.button, START.x, Y0, START.z), 'start');
  pressable('select', add(group, domeButton(2.5, 1, 0.6), mat.button, SELECT.x, Y0, SELECT.z), 'select');

  // home button, set into the screen panel
  const HOME_Z = 40.9;
  const homeSeam = canvasTexture(230, 112, (ctx) => {
    ctx.fillStyle = GAP;
    ctx.beginPath();
    ctx.roundRect(4, 4, 222, 104, 52);
    ctx.fill();
  });
  add(group, flat(new THREE.PlaneGeometry(11.5, 5.6)), decalMat(homeSeam), 0, Y1 + 0.03, HOME_Z);
  const home = add(group, roundedSlab(10.4, 4.5, 0.9, 2.25, 0.35), mat.button, 0, Y1 + 0.25, HOME_Z);
  const homeIcon = canvasTexture(200, 90, (ctx) => {
    ctx.strokeStyle = ENGRAVE;
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(74, 46);
    ctx.lineTo(100, 22);
    ctx.lineTo(126, 46);
    ctx.moveTo(82, 42);
    ctx.lineTo(82, 68);
    ctx.lineTo(118, 68);
    ctx.lineTo(118, 42);
    ctx.stroke();
  });
  add(home, flat(new THREE.PlaneGeometry(10, 4.5)), decalMat(homeIcon), 0, 0.47, 0);
  pressable('home', home, 'home');
  add(group, flat(new THREE.CircleGeometry(0.42, 16)), mat.hole, 38, Y1 + 0.02, 42.9); // microphone

  // status lights along the front lip: power, charge, wireless
  const lights = [
    [50.5, mat.ledBlue],
    [56.5, null],
    [62.5, mat.ledYellow],
  ];
  for (const [x, onMat] of lights) {
    add(group, flat(new THREE.PlaneGeometry(1.5, 1.1)), mat.ledOff, x, Y0 + 0.04, 42.4);
    if (onMat) {
      const glow = add(group, flat(new THREE.PlaneGeometry(1.5, 1.1)), onMat, x, Y0 + 0.07, 42.4);
      glow.visible = false;
      lit.push(glow);
    }
  }

  // front edge: card slot, headphone jack, stylus, power button
  const FRONT = (D - 0.9) / 2 + 0.02;
  const EDGE_Y = -7.55;
  add(group, new THREE.PlaneGeometry(37, 2.1), mat.hole, -45.5, EDGE_Y, FRONT);
  add(group, new THREE.CircleGeometry(1.6, 24), mat.hole, 0, EDGE_Y, FRONT);
  add(group, new THREE.RingGeometry(1.6, 2.05, 24), mat.dark, 0, EDGE_Y, FRONT);
  add(group, roundedSlab(7.4, 1.4, 3.1, 0.6, 0.5), mat.dark, 29.5, EDGE_Y, FRONT - 0.45);
  add(group, domeButton(1.7, 0.9, 0.5).rotateX(Math.PI / 2), mat.button, 48.8, EDGE_Y, FRONT - 0.15); // power

  // shoulder buttons and the hinge knuckles on the lower half
  for (const s of [-1, 1]) {
    const shoulder = add(group, roundedSlab(25, 5, 5.6, 2.4, 1.2), mat.button, s * 64, -3.4, -D / 2 + 1.4);
    pressable(s < 0 ? 'l' : 'r', shoulder, s < 0 ? 'l' : 'r');
    // the second pair of shoulder buttons, inboard of L and R
    const z = add(group, roundedSlab(11, 4, 4.2, 1.6, 1), mat.dark, s * 42.5, -4.6, -D / 2 + 0.9);
    pressable(s < 0 ? 'zl' : 'zr', z, s < 0 ? 'zl' : 'zr');
    add(group, barrel(HINGE_R, 14.5, 1.8), mat.satin, s * 72.25, HINGE.y, HINGE.z);
  }

  // ── lid ───────────────────────────────────────────────────────────────────
  // Lid coordinates are relative to the hinge axis, in the closed pose: +z runs
  // from the hinge toward the lid's free edge, -y is the inner (screen) face.
  const lid = new THREE.Group();
  lid.position.copy(HINGE);
  group.add(lid);

  const LID = { d: 82, zc: 47, yc: LID_Y0 + LID_H / 2 - HINGE.y };
  const lidTop = LID.yc + LID_H / 2;
  const lidInner = 0.8 - HINGE.y; // exposed face of the inner panel

  // A lacquered cover plate over a slightly smaller frame.
  const COVER = 2.6;
  add(lid, roundedSlab(W, LID.d, COVER, [13, 4.5], [2.2, 0.35]), mat.gloss, 0, lidTop - COVER / 2, LID.zc);
  add(
    lid,
    roundedSlab(W - 1.1, LID.d - 1.1, LID_H - COVER + 0.3, [12.5, 4], [0.4, 2.6]),
    mat.satin,
    0,
    LID.yc - (COVER - 0.3) / 2,
    LID.zc,
  );
  add(lid, barrel(HINGE_R, 129, 1), mat.satin);
  add(lid, new THREE.BoxGeometry(129, 7, 8), mat.satin, 0, 1, 4);
  const IN = { w: W - 5, d: LID.d - 5 };
  add(lid, roundedSlab(IN.w, IN.d, 0.6, [10.5, 2], 0.25), mat.satin, 0, lidInner + 0.3, LID.zc);

  // raised frame, black border and glass of the upper screen
  const TOP_Z = 41.2;
  const FRAME = { w: 112.6, z0: 8.9, z1: 76.7 };
  add(lid, roundedSlab(FRAME.w, FRAME.z1 - FRAME.z0, 1, 2.6, 0.45), mat.satin, 0, lidInner - 0.4, (FRAME.z0 + FRAME.z1) / 2);
  add(lid, roundedSlab(TOP.w + 3.2, TOP.h + 3.2, 0.2, 1.2, 0.08), mat.bezel, 0, lidInner - 0.85, TOP_Z);
  add(lid, new THREE.PlaneGeometry(TOP.w, TOP.h).rotateX(Math.PI / 2), mat.glass, 0, lidInner - 1.0, TOP_Z);

  const topAnchor = new THREE.Object3D();
  topAnchor.position.set(0, lidInner - 1.07, TOP_Z);
  topAnchor.rotation.x = Math.PI / 2;
  lid.add(topAnchor);
  const topScreen = new THREE.Mesh(new THREE.PlaneGeometry(TOP.w, TOP.h), screenMaterials.top);
  topScreen.userData.screen = 'top';
  topAnchor.add(topScreen);

  // speakers, inner camera, bumpers and slider lettering around the upper screen
  const lidDecal = canvasTexture(IN.w * ppm, IN.d * ppm, (ctx) => {
    const X = (x) => (x + IN.w / 2) * ppm;
    const Z = (z) => (LID.zc + IN.d / 2 - z) * ppm;
    const dot = (x, z, r, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(X(x), Z(z), r * ppm, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const s of [-1, 1]) {
      // five-hole speaker grille
      for (const [dx, dz] of [[0, 0], [4.4, 0], [-4.4, 0], [0, 4.4], [0, -4.4]]) {
        dot(s * 68.2 + dx, 48.2 + dz, 0.85, 'rgba(0,0,0,0.78)');
      }
      // rubber bumpers: round ones beside the camera, square ones at the corners
      dot(s * 38, 81.6, 1.75, 'rgba(0,0,0,0.3)');
      dot(s * 38 - 0.25, 81.85, 1.2, 'rgba(255,255,255,0.07)');
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      for (const z of [75.6, 11.4]) {
        ctx.beginPath();
        ctx.roundRect(X(s * 69.6) - 1.4 * ppm, Z(z) - 1.4 * ppm, 2.8 * ppm, 2.8 * ppm, 0.7 * ppm);
        ctx.fill();
      }
    }

    // camera and its infrared light
    const cx = X(0);
    const cz = Z(81.6);
    dot(0, 81.6, 2.5, '#050506');
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cz, 2.5 * ppm, 0, Math.PI * 2);
    ctx.stroke();
    const lens = ctx.createRadialGradient(cx - 2, cz - 2, 1, cx, cz, 1.2 * ppm);
    lens.addColorStop(0, '#42558a');
    lens.addColorStop(1, '#05060a');
    ctx.fillStyle = lens;
    ctx.beginPath();
    ctx.arc(cx, cz, 1.15 * ppm, 0, Math.PI * 2);
    ctx.fill();
    dot(5.4, 81.6, 0.95, '#12080d');

    // lettering beside the volume and depth sliders
    ctx.fillStyle = ENGRAVE;
    ctx.strokeStyle = ENGRAVE;
    ctx.lineWidth = 1.5;
    ctx.textBaseline = 'middle';
    for (const [s, label] of [[-1, 'VOL.'], [1, '3D']]) {
      ctx.font = `500 ${2.3 * ppm}px ${LABEL_FONT}`;
      ctx.textAlign = s < 0 ? 'left' : 'right';
      ctx.fillText(label, X(s * 73.2), Z(31.4));
      ctx.font = `500 ${1.8 * ppm}px ${LABEL_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('OFF', X(s * 74), Z(19.6));
      // the wedge that shows which way is "more"
      ctx.beginPath();
      ctx.moveTo(X(s * 75.3), Z(22.4));
      ctx.lineTo(X(s * 75.3), Z(33.6));
      ctx.lineTo(X(s * 74.1), Z(33.6));
      ctx.closePath();
      ctx.stroke();
    }
  });
  add(lid, new THREE.PlaneGeometry(IN.w, IN.d).rotateX(Math.PI / 2), decalMat(lidDecal), 0, lidInner - 0.03, LID.zc);

  // slider knobs on the lid's edges
  add(lid, new THREE.BoxGeometry(1.6, 2.2, 7), mat.dark, -W / 2 + 0.3, LID.yc - 1, 27);
  add(lid, new THREE.BoxGeometry(1.9, 2.3, 6), mat.nub, W / 2 - 0.25, LID.yc - 1, 22.6); // depth slider, at off

  // the two outer cameras: a centred pair, about a centimetre in from the
  // lid's free edge
  for (const x of [-17.5, 17.5]) {
    add(lid, flat(new THREE.CircleGeometry(3.15, 40)), mat.dark, x, lidTop + 0.03, 78);
    add(lid, flat(new THREE.CircleGeometry(2.45, 40)), mat.lens, x, lidTop + 0.05, 78);
    add(lid, flat(new THREE.CircleGeometry(0.85, 24)), mat.hole, x, lidTop + 0.07, 78);
  }

  // ── behaviour ─────────────────────────────────────────────────────────────
  group.traverse((o) => {
    if (!o.isMesh) return;
    targets.push(o);
    // printed-on details are flat overlays; everything solid takes part in shadows
    const solid = !o.material.transparent && !o.userData.screen;
    o.castShadow = solid;
    o.receiveShadow = solid;
  });

  return {
    group,
    lid,
    screens: { top: topScreen, bottom: bottomScreen },
    circlePad,
    padCenter: PAD,
    dpadCenter: DPAD,
    targets,
    setLidAngle(a) {
      lid.rotation.x = -a;
    },
    setShellColor(hex) {
      shellMats.forEach((m) => m.color.set(hex));
    },
    setPower(on) {
      lit.forEach((m) => (m.visible = on));
    },
    // press(name), hold(name, on) and update(dt): see buttonSet
    press: buttons.press,
    hold: buttons.hold,
    releaseAll: buttons.releaseAll,
    update: buttons.update,
    get busy() {
      return buttons.busy;
    },
    dispose() {
      const seen = new Set();
      group.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        for (const m of [o.material].flat()) {
          if (seen.has(m) || Object.values(screenMaterials).includes(m)) continue;
          seen.add(m);
          m.map?.dispose();
          m.dispose();
        }
      });
    },
  };
}
