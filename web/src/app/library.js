// Recently played games, kept in IndexedDB. Only the name, size, time and (in
// Chromium browsers) a file handle are stored: the game itself never leaves the
// user's disk. With a handle, a game starts again with one click; without one,
// the user picks the file again.

const DB = 'clamshell';
const STORE = 'recent';
const KEEP = 12;

export const ACCEPT = ['.3ds', '.cci', '.cxi', '.app', '.3dsx', '.elf', '.axf'];
export const canKeepHandles = typeof window.showOpenFilePicker === 'function';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const result = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(result?.result ?? result);
      t.onerror = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

const idOf = (file) => `${file.name}|${file.size}`;

export async function listRecent() {
  try {
    const all = await tx('readonly', (s) => s.getAll());
    return all.sort((a, b) => b.played - a.played);
  } catch {
    return [];
  }
}

export async function remember(file, handle = null) {
  try {
    const entry = { id: idOf(file), name: file.name, size: file.size, played: Date.now(), handle };
    if (!handle) {
      // keep a handle from an earlier session if this is the same file
      const old = (await listRecent()).find((g) => g.id === entry.id);
      if (old?.handle) entry.handle = old.handle;
    }
    await tx('readwrite', (s) => s.put(entry));
    const all = await listRecent();
    if (all.length > KEEP) await tx('readwrite', (s) => { for (const g of all.slice(KEEP)) s.delete(g.id); });
  } catch { /* the list is a convenience */ }
}

export async function forget(id) {
  try { await tx('readwrite', (s) => s.delete(id)); } catch { /* ignore */ }
}

// From a user gesture: the file behind a remembered handle, or null if the
// browser has no handle or the user refused access.
export async function reopen(entry) {
  const h = entry.handle;
  if (!h?.getFile) return null;
  let state = await h.queryPermission?.({ mode: 'read' });
  if (state !== 'granted') state = await h.requestPermission?.({ mode: 'read' });
  if (state !== 'granted') return null;
  const file = await h.getFile();
  return { file, handle: h };
}

// Shows the system file picker. Resolves { file, handle } or null if cancelled.
export async function pickFile(fallbackInput) {
  if (canKeepHandles) {
    try {
      const [handle] = await window.showOpenFilePicker({
        id: 'clamshell-games',
        types: [{ description: 'Game files', accept: { 'application/octet-stream': ACCEPT } }],
        excludeAcceptAllOption: false,
      });
      return { file: await handle.getFile(), handle };
    } catch (err) {
      if (err?.name === 'AbortError') return null;
      // e.g. a cross-origin iframe: fall through to the plain input
    }
  }
  // the input's own change listener (in main.js) starts the game
  fallbackInput.value = '';
  fallbackInput.click();
  return null;
}

// A dropped file, with its handle where the browser offers one.
export async function fromDrop(dataTransfer) {
  const item = [...(dataTransfer.items || [])].find((i) => i.kind === 'file');
  if (item?.getAsFileSystemHandle) {
    try {
      const handle = await item.getAsFileSystemHandle();
      if (handle?.kind === 'file') return { file: await handle.getFile(), handle };
    } catch { /* fall back to the plain file */ }
  }
  const file = dataTransfer.files?.[0];
  return file ? { file, handle: null } : null;
}

// Catches files the engine can't run before it starts, with a useful reason.
export function checkFile(file) {
  const name = file.name.toLowerCase();
  const ext = name.slice(name.lastIndexOf('.'));
  if (ext === '.cia') return 'CIA files are installers, not games the emulator can boot. Use a decrypted .3ds/.cci/.cxi dump of the game instead.';
  if (['.zip', '.7z', '.rar'].includes(ext)) return 'Compressed archives aren’t supported. Extract the game file first.';
  if (['.nds', '.gba', '.gb', '.gbc'].includes(ext)) return 'That looks like a game for an older handheld. This emulator only runs 3DS games and homebrew.';
  if (file.size < 1024) return 'That file is too small to be a game.';
  return '';
}

export function formatSize(bytes) {
  if (bytes >= 1 << 30) return `${(bytes / (1 << 30)).toFixed(1)} GB`;
  if (bytes >= 1 << 20) return `${(bytes / (1 << 20)).toFixed(bytes >= 100 << 20 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatWhen(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  if (d < 7) return d === 1 ? 'yesterday' : `${d} days ago`;
  return new Date(t).toLocaleDateString();
}
