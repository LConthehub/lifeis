// Every page in Spanish on the demo household, at phone width. It checks that no page breaks or scrolls sideways, and
// writes down the words on screen that are still the English of a translated sentence, or look like English.
//
//   node e2e/spanish-shots.mjs [es]      (build the pages first: cd frontend && npx vite build)
//
// Pictures and words.txt go to e2e/shots/<language>. It starts its own Life Is, with its data in a folder thrown away afterwards.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { browserChoice } from './browser.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const code = process.argv[2] ?? 'es';
const shots = path.join(here, 'shots', code);
mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' (' + extra + ')' : ''}`); };

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer(); probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const data = mkdtempSync(path.join(tmpdir(), 'lifeis-lang-'));
const port = await freePort(); const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/src/main.ts'], { cwd: root, stdio: 'ignore',
  env: { ...process.env, DATA_DIR: data, PORT: String(port), HOST: '127.0.0.1', STATIC_DIR: 'frontend/dist', DEMO_MODE: '1', DEMO_PASSWORD: 'a-demo-password-for-walk-throughs' } });
for (let i = 0; i < 100; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }

const PAGES = ['/', '/calendar', '/routines', '/plans', '/plans/holidays', '/plans/trips', '/projects', '/activities', '/medicines', '/care', '/checkups', '/measures', '/incidents',
  '/week', '/groceries', '/recipes', '/pantry', '/prices', '/manual', '/things', '/things/1', '/things/upkeep', '/things/places', '/things/map', '/things/tags', '/things/report', '/things/fill', '/things/stickers', '/things/guns', '/pets', '/garden', '/renting', '/licenses', '/services', '/walk-through',
  '/money', '/budgeting', '/splits', '/media', '/media/lists', '/media/print', '/media/servers', '/jottings', '/check-in', '/mail', '/privacy', '/trash', ...(process.env.PAGES ?? '').split(',').filter(Boolean)];
const SETTINGS = ['home', 'look', 'people', 'account', 'ai', 'tools', 'connections', 'data', 'reminders', 'kitchen', 'about'];
// Common English words that are not also Spanish ones. A line with two of them is worth a look; what the demo's people wrote is in there too.
const ENGLISH = /\b(the|and|you|your|with|for|from|this|that|is|are|was|not|yet|when|what|to|of|it|on|in|by|due|last|next|ago|days?|weeks?|left|add|nothing)\b/gi;
const browser = await chromium.launch(browserChoice);
const words = [];
try {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 1 });
  const page = await context.newPage();
  let at = '';
  page.on('pageerror', (e) => check(`${at}: no page error`, false, e.message));
  await page.goto(base + '/'); await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Try the demo' }).click(); await page.waitForTimeout(2500);
  await page.evaluate((c) => window.localStorage.setItem('lifeis.language', c), code);
  for (const to of [...PAGES, ...SETTINGS.map((s) => `/settings/${s}`)]) {
    at = to;
    await page.goto(base + to); await page.waitForTimeout(1300);
    if (new URL(page.url()).pathname !== to) words.push(`== ${to} went to ${new URL(page.url()).pathname}`); else words.push(`== ${to}`);
    await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; })); await page.waitForTimeout(300);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${to}: nothing scrolls sideways`, wide <= 0, `${wide}px over`);
    const lines = (await page.evaluate(() => { const m = document.querySelector('main'); if (!m) return ''; const aria = [...m.querySelectorAll('[aria-label],[placeholder],[title]')].flatMap((e) => ['aria-label', 'placeholder', 'title'].map((a) => e.getAttribute(a)).filter(Boolean)); return `${m.innerText}\n${aria.join('\n')}`; })).split('\n').map((l) => l.trim());
    for (const line of new Set(lines)) if ((line.match(ENGLISH) ?? []).length >= 2) words.push(`   ${line.slice(0, 220)}`);
    await page.screenshot({ path: path.join(shots, `${to.replace(/\W+/g, '-').replace(/^-/, '') || 'home'}.png`), fullPage: true });
  }
} finally {
  await browser.close(); server.kill(); await new Promise((r) => setTimeout(r, 1500));
  rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
writeFileSync(path.join(shots, 'words.txt'), words.join('\n'));
console.log(results.filter((r) => r.startsWith('FAIL')).join('\n')); console.log(`${results.filter((r) => r.startsWith('PASS')).length} of ${results.length} checks passed`);
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
