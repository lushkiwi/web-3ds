// Drives the Azahar WebAssembly engine (engines/azahar, staged into public/engine/).
//
// The emulator runs in a module worker plus its pthreads. It draws with WebGL2 straight
// into an OffscreenCanvas transferred from `canvas` (400x480: top screen above, bottom
// screen centred below), and reads input / publishes stats through a SharedState struct
// in its shared wasm memory (offsets below must match frontend/gaemboy3ds_web.cpp).
//
//   const engine = new Engine();
//   await engine.boot(file, { canvas });      // file: a File/Blob the user picked
//   engine.setInput({ buttons, lx, ly, rx, ry });  // every animation frame
//   engine.touch(x, y, down);                  // bottom screen, 0..319 x 0..239
//   engine.frames                              // emulated frames so far (poll for new frames)
//   await engine.saveState(1); await engine.loadState(1);
//   engine.setPaused(true);                    // stop the frame loop until setPaused(false)
//
// One engine runs one game for the life of the page: the canvas can't be taken back
// from the worker, so switching games means reloading.

const OFF = {
  status: 0, throttle: 20, buttons: 24, pointerX: 28, pointerY: 32, pointerDown: 36,
  analogLX: 40, analogLY: 44, framesTotal: 48, audioFrames: 52, lastFrameMs: 56, avgFrameMs: 60,
  emuFps: 64, loadMs: 68, messageSeq: 72, message: 76, analogRX: 332, analogRY: 336,
  audioRingPtr: 340, audioRingFrames: 344,
};
const STATE_SIZE = 360;
const AUDIO_HZ = 32728;
export const STATUS = { BOOT: 0, LOADING: 1, RUNNING: 2, ERROR: 3 };

// libretro joypad bits as the core reads them
export const BIT = {
  b: 0, y: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7,
  a: 8, x: 9, l: 10, r: 11, zl: 12, zr: 13, home: 14,
};

const AXIS = 0x7fff;
const clamp1 = (v) => Math.max(-1, Math.min(1, v || 0));

export function isSupported() {
  const problems = [];
  if (!self.crossOriginIsolated) problems.push('the page is not cross-origin isolated (COOP/COEP headers missing)');
  if (typeof SharedArrayBuffer === 'undefined') problems.push('SharedArrayBuffer is unavailable');
  if (typeof WebAssembly !== 'object') problems.push('WebAssembly is unavailable');
  if (!HTMLCanvasElement.prototype.transferControlToOffscreen) problems.push('OffscreenCanvas is unavailable');
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) problems.push('WebGL2 is unavailable');
  return problems;
}

export class Engine extends EventTarget {
  constructor({ base = new URL('engine/', document.baseURI).href } = {}) {
    super();
    this.base = base;
    this.worker = null;
    this.memory = null;
    this.ptr = 0;
    this.requests = new Map();
    this.nextId = 1;
    this.lastMessageSeq = 0;
    this.audio = null;
    this.muted = false;
    this.volume = 1;
  }

  get i32() { return new Int32Array(this.memory.buffer); }
  get f32() { return new Float32Array(this.memory.buffer); }
  readI(k) { return this.memory ? Atomics.load(this.i32, (this.ptr + OFF[k]) >> 2) : 0; }
  writeI(k, v) { if (this.memory) Atomics.store(this.i32, (this.ptr + OFF[k]) >> 2, v | 0); }
  readF(k) { return this.memory ? this.f32[(this.ptr + OFF[k]) >> 2] : 0; }

  get status() { return this.readI('status'); }
  get frames() { return this.readI('framesTotal'); }
  get stats() {
    return {
      status: this.readI('status'),
      frames: this.readI('framesTotal'),
      fps: this.readF('emuFps'),
      frameMs: this.readF('avgFrameMs'),
      loadMs: this.readF('loadMs'),
    };
  }

  // Resolves once the core is up (status RUNNING) or rejects with a readable error.
  boot(file, { canvas, software = false, cpuClock = 0, keepCopy = false, extraArgs = [] } = {}) {
    if (this.worker) throw new Error('This engine already runs a game.');
    const args = [...extraArgs];
    if (cpuClock >= 25 && cpuClock <= 400 && cpuClock !== 100) args.push(`--opt=citra_cpu_clock_percentage=${cpuClock}`);
    let offscreen = null;
    if (!software && canvas) {
      try { offscreen = canvas.transferControlToOffscreen(); } catch { offscreen = null; }
    }
    if (!offscreen) args.push('--sw');
    this.software = !offscreen;

    this.worker = new Worker(new URL('gaemboy3ds-worker.js', this.base), { type: 'module' });
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (message) => {
        this.emit('error', { message });
        for (const { reject: r } of this.requests.values()) r(new Error(message));
        this.requests.clear();
        if (!settled) { settled = true; reject(new Error(message)); }
      };
      this.worker.onerror = (e) => fail(e.message || 'The emulator worker stopped.');
      this.worker.onmessageerror = () => this.emit('log', { lines: ['[web-3ds] unreadable message from the worker'] });
      this.worker.onmessage = ({ data }) => {
        switch (data.type) {
          case 'ready': {
            if (data.stateSize !== STATE_SIZE) return fail(`Engine/page mismatch: state struct is ${data.stateSize} bytes, expected ${STATE_SIZE}. Rebuild and restage the engine.`);
            this.memory = data.memory;
            this.ptr = data.state;
            this.storageError = data.storageError || null;
            this.writeI('throttle', 1);
            if (this.audio) this.initAudio();
            // the core reports RUNNING or ERROR shortly after main() returns
            const t0 = performance.now();
            const wait = () => {
              const s = this.status;
              if (s === STATUS.RUNNING) { settled = true; this.emit('running'); resolve(this); return; }
              if (s === STATUS.ERROR) return fail(this.lastMessage() || 'The game could not be started.');
              if (performance.now() - t0 > 60000) return fail('The game took too long to start.');
              setTimeout(wait, 30);
            };
            wait();
            break;
          }
          case 'error': fail(data.message); break;
          case 'warning': this.emit('warning', { message: data.message }); break;
          case 'logs': this.emit('log', { lines: data.lines }); break;
          case 'saved': this.emit('saved', data); break;
          case 'perf': this.emit('perf', data); break;
          case 'response': {
            const req = this.requests.get(data.id);
            if (!req) break;
            this.requests.delete(data.id);
            if (data.ok) req.resolve(data.result); else req.reject(new Error(data.error));
            break;
          }
          default: break;
        }
      };
      navigator.storage?.persist?.().catch(() => {});
      const msg = { type: 'boot', file, extraArgs: args, keepCopy };
      if (offscreen) {
        msg.canvas = offscreen;
        this.worker.postMessage(msg, [offscreen]);
      } else {
        this.worker.postMessage(msg);
      }
    });
  }

  lastMessage() {
    if (!this.memory) return '';
    const start = this.ptr + OFF.message;
    const bytes = new Uint8Array(this.memory.buffer, start, 256);
    const end = bytes.indexOf(0);
    // TextDecoder refuses views on shared memory: copy first
    return new TextDecoder().decode(bytes.slice(0, end < 0 ? 256 : end));
  }

  // New core message since the last call (or '').
  pollMessage() {
    const seq = this.readI('messageSeq');
    if (seq === this.lastMessageSeq) return '';
    this.lastMessageSeq = seq;
    return this.lastMessage();
  }

  setInput({ buttons = 0, lx = 0, ly = 0, rx = 0, ry = 0 }) {
    if (!this.memory) return;
    this.writeI('buttons', buttons);
    // the core's sticks grow downwards; callers pass y up
    this.writeI('analogLX', Math.round(clamp1(lx) * AXIS));
    this.writeI('analogLY', Math.round(-clamp1(ly) * AXIS));
    this.writeI('analogRX', Math.round(clamp1(rx) * AXIS));
    this.writeI('analogRY', Math.round(-clamp1(ry) * AXIS));
  }

  // Bottom-screen touch, x 0..319, y 0..239. The core takes a libretro pointer across
  // the whole 400x480 frame, where the bottom screen sits at (40, 240).
  // A tap shorter than a few emulated frames would be missed (the game polls the
  // touch screen once per frame), so a release is held back until it has been seen.
  touch(x, y, down) {
    if (!this.memory) return;
    clearTimeout(this.touchRelease);
    if (down) {
      if (!this.touchDown) this.touchFrame = this.frames;
      this.touchDown = true;
      this.writeI('pointerX', Math.round((((40 + x + 0.5) / 400) * 2 - 1) * AXIS));
      this.writeI('pointerY', Math.round((((240 + y + 0.5) / 480) * 2 - 1) * AXIS));
      this.writeI('pointerDown', 1);
      return;
    }
    const release = () => {
      if (this.frames - this.touchFrame < 3) {
        this.touchRelease = setTimeout(release, 8);
        return;
      }
      this.touchDown = false;
      this.writeI('pointerDown', 0);
    };
    release();
  }

  setFastForward(on) { this.writeI('throttle', on ? 0 : 1); }
  // Stops or restarts the frame loop. Commands (save states, syncs) still work while paused.
  setPaused(on) { this.worker?.postMessage({ type: 'pause', paused: !!on }); }

  command(action, data = {}) {
    if (!this.worker) return Promise.reject(new Error('No game is running.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.requests.set(id, { resolve, reject });
      this.worker.postMessage({ type: 'command', id, action, ...data });
    });
  }
  slots() { return this.command('slots').then((r) => r.slots); }
  saveState(slot) { return this.command('save-state', { slot }).then((r) => r.slots); }
  loadState(slot) { return this.command('load-state', { slot }).then((r) => r.slots); }
  deleteState(slot) { return this.command('delete-state', { slot }).then((r) => r.slots); }
  exportSaves() { return this.command('export-saves'); }
  sync() { this.worker?.postMessage({ type: 'sync' }); }

  // Audio needs a user gesture before it can start; call this from one.
  async enableAudio() {
    if (this.audio) { if (this.audio.ctx.state !== 'running') await this.audio.ctx.resume(); return; }
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule(new URL('gaemboy3ds-audio.js', this.base));
    const node = new AudioWorkletNode(ctx, 'gaemboy3ds-audio', { outputChannelCount: [2] });
    const gain = ctx.createGain();
    node.connect(gain).connect(ctx.destination);
    this.audio = { ctx, node, gain };
    this.applyVolume();
    if (this.memory) this.initAudio();
    await ctx.resume();
  }
  initAudio() {
    this.audio.node.port.postMessage({
      type: 'init', buffer: this.memory.buffer, state: this.ptr, srcRate: AUDIO_HZ,
      ringPtr: this.readI('audioRingPtr'), ringFrames: this.readI('audioRingFrames'),
    });
  }
  setMuted(muted) { this.muted = muted; this.applyVolume(); }
  setVolume(v) { this.volume = v; this.applyVolume(); }
  applyVolume() {
    if (!this.audio) return;
    this.audio.node.port.postMessage({ type: 'mute', muted: this.muted });
    this.audio.gain.gain.value = this.volume;
  }
  suspendAudio() { this.audio?.ctx.suspend(); }
  resumeAudio() { if (this.audio && !this.muted) this.audio.ctx.resume(); }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}
