// puppeteer-core is not vendored: `npm i puppeteer-core@24` in any scratch dir and set PUPPETEER_DIR to it.
import { createRequire } from 'node:module';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const puppeteer = createRequire(`${process.env.PUPPETEER_DIR || process.cwd()}/`)('puppeteer-core');
import fs from 'node:fs';
const S = process.env.SCRATCH || os.tmpdir(); // needs $S/iotest-3.5GB.bin (see README) and a fresh Chrome profile dir
const dir = fs.mkdtempSync(`${S}/chrome-profile-`);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, userDataDir: dir, args: ['--use-angle=metal', '--enable-gpu'] });
const p = await b.newPage();
await p.goto('http://localhost:8766/?args=--io-selftest');
const t0 = Date.now();
await (await p.$('#file')).uploadFile(`${S}/iotest-3.5GB.bin`);
await p.waitForFunction(() => /io-selftest:/.test(document.getElementById('log').textContent), { timeout: 120000 });
console.log('ms', Date.now() - t0);
console.log((await p.evaluate(() => document.getElementById('log').textContent)).split('\n').filter((l) => /io-selftest|ROM|copia/.test(l)).join('\n'));
await b.close(); fs.rmSync(dir, { recursive: true, force: true });
