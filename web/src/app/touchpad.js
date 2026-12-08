// On-screen controls for touch screens: a circle pad, a D-pad, the face and
// shoulder buttons, Start and Select. Several fingers work at once. Shown with
// the flat view on phones and tablets, where the 3D console's own buttons are
// too small or off screen.

const html = `
  <div class="tp-cluster tp-left">
    <div class="tp-shoulders"><button data-a="zl">ZL</button><button data-a="l">L</button></div>
    <div class="tp-stick" data-stick><div class="tp-nub"></div></div>
    <div class="tp-dpad" data-dpad aria-label="D-pad">
      <span class="u"></span><span class="d"></span><span class="l"></span><span class="r"></span>
    </div>
  </div>
  <div class="tp-cluster tp-mid">
    <button data-a="select" class="tp-pill">Select</button><button data-a="start" class="tp-pill">Start</button>
  </div>
  <div class="tp-cluster tp-right">
    <div class="tp-shoulders"><button data-a="r">R</button><button data-a="zr">ZR</button></div>
    <div class="tp-face">
      <button data-a="x" class="x">X</button><button data-a="y" class="y">Y</button>
      <button data-a="a" class="a">A</button><button data-a="b" class="b">B</button>
    </div>
  </div>`;

export function createTouchpad(root, input) {
  root.innerHTML = html;
  const vibrate = () => navigator.vibrate?.(8);

  // plain buttons: held while a finger is on them
  for (const b of root.querySelectorAll('button[data-a]')) {
    const action = b.dataset.a;
    const set = (down) => {
      b.classList.toggle('on', down);
      input.setVirtual('touch', action, down);
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      set(true);
      vibrate();
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => set(false));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // D-pad: one control, direction from where the finger is (diagonals allowed)
  const dpad = root.querySelector('[data-dpad]');
  const dirs = ['up', 'down', 'left', 'right'];
  const setDirs = (on) => {
    for (const d of dirs) input.setVirtual('touch', d, on.includes(d));
    dpad.dataset.on = on.join(' ');
  };
  const dpadAt = (e) => {
    const r = dpad.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    const on = [];
    if (Math.hypot(x, y) < 0.1) return on;
    const a = Math.atan2(-y, x) * (180 / Math.PI); // 0 = right, 90 = up
    if (a > 22.5 && a < 157.5) on.push('up');
    if (a < -22.5 && a > -157.5) on.push('down');
    if (a > 112.5 || a < -112.5) on.push('left');
    if (a < 67.5 && a > -67.5) on.push('right');
    return on;
  };
  let dpadId = null;
  dpad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dpadId = e.pointerId;
    dpad.setPointerCapture(e.pointerId);
    setDirs(dpadAt(e));
    vibrate();
  });
  dpad.addEventListener('pointermove', (e) => { if (e.pointerId === dpadId) setDirs(dpadAt(e)); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    dpad.addEventListener(t, (e) => { if (e.pointerId === dpadId) { dpadId = null; setDirs([]); } });
  }

  // circle pad: an analog stick
  const stick = root.querySelector('[data-stick]');
  const nub = stick.querySelector('.tp-nub');
  let stickId = null;
  const moveStick = (e) => {
    const r = stick.getBoundingClientRect();
    const rad = r.width / 2;
    let x = (e.clientX - (r.left + rad)) / (rad * 0.7);
    let y = -(e.clientY - (r.top + rad)) / (rad * 0.7);
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    nub.style.transform = `translate(${x * rad * 0.45}px, ${-y * rad * 0.45}px)`;
    input.setStick('touch', x, y);
  };
  stick.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stick.addEventListener(t, (e) => {
      if (e.pointerId !== stickId) return;
      stickId = null;
      nub.style.transform = '';
      input.setStick('touch', 0, 0);
    });
  }

  return {
    // CSS px the controls cover at each edge, for the screen framing to avoid
    insets() {
      // (offsetParent is always null for a fixed element, so check hidden directly)
      if (root.hidden) return { top: 0, right: 0, bottom: 0, left: 0 };
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rects = [...root.querySelectorAll('button, [data-stick], [data-dpad]')].map((c) => c.getBoundingClientRect());
      if (vw > vh) {
        let left = 0;
        let right = 0;
        for (const r of rects) {
          if (r.left + r.width / 2 < vw / 2) left = Math.max(left, r.right + 8);
          else right = Math.max(right, vw - r.left + 8);
        }
        return { top: 0, right, bottom: 0, left };
      }
      const top = Math.min(...rects.map((r) => r.top));
      return { top: 0, right: 0, bottom: Math.max(0, vh - top + 8), left: 0 };
    },
    release() {
      input.clearVirtual('touch');
      input.setStick('touch', 0, 0);
      for (const b of root.querySelectorAll('.on')) b.classList.remove('on');
      dpad.dataset.on = '';
      nub.style.transform = '';
    },
  };
}
