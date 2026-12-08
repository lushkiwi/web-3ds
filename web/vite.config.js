import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// The emulator runs its CPU threads on SharedArrayBuffer, which browsers only
// allow on cross-origin-isolated pages: both servers send COOP/COEP.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  server: { headers: isolation },
  preview: { headers: isolation },
  build: {
    rollupOptions: {
      // every top-level page that exists
      input: Object.fromEntries(
        ['index', 'shell-demo']
          .map((name) => [name, resolve(import.meta.dirname, `${name}.html`)])
          .filter(([, file]) => existsSync(file)),
      ),
    },
  },
});
