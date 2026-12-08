// Flat mode: no model, just the two screens stacked, drawn with a 2D canvas
// whose every pixel is a device pixel. No WebGL, so it suits small and
// low-power devices.
//
// Scaling, counted in 3DS pixels (the top screen is 400 wide):
//  - 'integer': the largest whole multiple that fits. Every 3DS pixel is an
//    exact square of device pixels.
//  - 'fit': as large as fits. A fractional scale is done "sharp": the frame is
//    first blown up by the next whole multiple with nearest sampling, then
//    shrunk to size with smoothing, so pixels stay square with at most a
//    one-pixel soft seam between them.
//  - 'auto' (default): integer, unless that would throw away more than 20%
//    of the size (a phone, where 2.9x would become 2x), then fit.
// A frame drawn smaller than its own resolution (say a 3x render in a small
// window) is just smoothed down.

export const LAYOUT = { topW: 400, botW: 320, h: 240, gap: 8 };

export function createFlat(host, { scaling = 'auto', background = null, insets } = {}) {
  let inset = { top: 0, right: 0, bottom: 0, left: 0, ...insets }; // CSS px
  const canvas = document.createElement('canvas');
  canvas.className = 'shell3d-flat';
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    display: 'block',
    touchAction: 'none',
    // if the backing store and the box ever disagree, stay blocky, not blurry
    imageRendering: 'pixelated',
    userSelect: 'none',
    webkitUserSelect: 'none',
  });
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d', { alpha: !background });
  const scratch = { top: document.createElement('canvas'), bottom: document.createElement('canvas') };
  let box = { top: null, bottom: null, s: 1 };
  let laidOut = '';
  let onResize = () => {};

  function layout() {
    const k = canvas.width / Math.max(1, canvas.clientWidth); // device px per CSS px
    const L = Math.round(inset.left * k);
    const T = Math.round(inset.top * k);
    const W = Math.max(1, canvas.width - L - Math.round(inset.right * k));
    const H = Math.max(1, canvas.height - T - Math.round(inset.bottom * k));
    const fullH = LAYOUT.h * 2 + LAYOUT.gap;
    const fit = Math.min(W / LAYOUT.topW, H / fullH);
    const whole = Math.floor(fit);
    const s = whole >= 1 && (scaling === 'integer' || (scaling === 'auto' && whole >= fit * 0.8)) ? whole : fit;
    const x0 = L + Math.round((W - LAYOUT.topW * s) / 2);
    const y0 = T + Math.round((H - fullH * s) / 2);
    const R = Math.round;
    box = {
      s,
      top: { x: x0, y: y0, w: R(LAYOUT.topW * s), h: R(LAYOUT.h * s) },
      bottom: {
        x: x0 + R(((LAYOUT.topW - LAYOUT.botW) / 2) * s),
        y: y0 + R((LAYOUT.h + LAYOUT.gap) * s),
        w: R(LAYOUT.botW * s),
        h: R(LAYOUT.h * s),
      },
    };
  }

  // Size the backing store to the box in device pixels. ResizeObserver can say
  // exactly (devicePixelContentBoxSize); where it can't, round.
  let devW = 0;
  let devH = 0;
  const ro = new ResizeObserver((entries) => {
    const e = entries[entries.length - 1];
    const dpr = window.devicePixelRatio || 1;
    const exact = e.devicePixelContentBoxSize?.[0];
    devW = exact ? exact.inlineSize : Math.round(e.contentRect.width * dpr);
    devH = exact ? exact.blockSize : Math.round(e.contentRect.height * dpr);
    if (devW === canvas.width && devH === canvas.height && laidOut) return;
    canvas.width = Math.max(1, devW);
    canvas.height = Math.max(1, devH);
    laidOut = '';
    onResize();
  });
  try {
    ro.observe(canvas, { box: 'device-pixel-content-box' });
  } catch {
    ro.observe(canvas);
  }

  function drawScreen(src, r, d, which) {
    if (!src || !r) {
      ctx.fillStyle = '#030304';
      ctx.fillRect(d.x, d.y, d.w, d.h);
      return;
    }
    const f = d.w / r.w; // device px per source px
    if (f <= 1 || Math.abs(f - Math.round(f)) < 1e-6) {
      ctx.imageSmoothingEnabled = f < 1;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, r.x, r.y, r.w, r.h, d.x, d.y, d.w, d.h);
      return;
    }
    const n = Math.ceil(f);
    const sc = scratch[which];
    const sw = Math.round(r.w * n);
    const sh = Math.round(r.h * n);
    if (sc.width !== sw || sc.height !== sh) {
      sc.width = sw;
      sc.height = sh;
    }
    const sx = sc.getContext('2d');
    sx.imageSmoothingEnabled = false;
    sx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, sw, sh);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sc, 0, 0, sw, sh, d.x, d.y, d.w, d.h);
  }

  return {
    canvas,
    set onResize(fn) {
      onResize = fn;
    },
    setScaling(v) {
      scaling = v;
      laidOut = '';
    },
    setInsets(v) {
      inset = { top: 0, right: 0, bottom: 0, left: 0, ...v };
      laidOut = '';
    },
    draw(src, rects, on) {
      if (!canvas.width || !canvas.height) return;
      const sig = `${canvas.width}x${canvas.height}:${scaling}`;
      if (sig !== laidOut) {
        layout();
        laidOut = sig;
        if (background) {
          ctx.fillStyle = background;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        } else {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      }
      drawScreen(on ? src : null, rects?.top, box.top, 'top');
      drawScreen(on ? src : null, rects?.bottom, box.bottom, 'bottom');
    },
    // A point on the page in 3DS bottom-screen pixels (fractional, unclamped),
    // and whether it is on that screen.
    toBottom(clientX, clientY) {
      const b = canvas.getBoundingClientRect();
      if (!b.width || !b.height || !box.bottom) return null;
      const px = ((clientX - b.left) / b.width) * canvas.width;
      const py = ((clientY - b.top) / b.height) * canvas.height;
      const d = box.bottom;
      const x = ((px - d.x) / d.w) * LAYOUT.botW;
      const y = ((py - d.y) / d.h) * LAYOUT.h;
      return { x, y, inside: x >= 0 && x < LAYOUT.botW && y >= 0 && y < LAYOUT.h };
    },
    get scale() {
      return box.s;
    },
    get boxes() {
      return box;
    },
    dispose() {
      ro.disconnect();
      canvas.remove();
      scratch.top.width = scratch.bottom.width = 0;
    },
  };
}
