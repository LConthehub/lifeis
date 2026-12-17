// Pictures of the Azalea Swamp Princess colors (Settings > Look > Colors), for judging them: the front page, Settings,
// a recipe and the grocery list, at phone and desktop width, in light and dark. It checks the words on each page
// against the 4.5:1 contrast of WCAG AA (3:1 for big words), walks the Colors choice in Settings, and takes the same
// pictures in the usual browns, so they can be held against pictures from before the change.
//
//   node e2e/azalea-shots.mjs         (build the pages first: cd frontend && npx vite build)
//
// Pictures go to e2e/shots/azalea. Like e2e/redesign-shots.mjs, it starts its own Life Is with the made-up demo
// household, in a folder that is thrown away afterwards. E2E_BROWSER_ARGS can carry a JSON list of browser flags.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { browserChoice } from './browser.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const shots = process.env.SHOTS_DIR ?? path.join(here, 'shots', 'azalea');
mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer(); probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
async function start(extra = {}) {
  const data = mkdtempSync(path.join(tmpdir(), 'lifeis-azalea-'));
  const port = await freePort(); const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['server/src/main.ts'], { cwd: root, stdio: 'ignore',
    env: { ...process.env, DATA_DIR: data, PORT: String(port), HOST: '127.0.0.1', STATIC_DIR: process.env.STATIC_DIR ?? 'frontend/dist', ...extra } });
  for (let i = 0; i < 100; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }
  return { base, stop: async () => { server.kill(); await new Promise((r) => { server.once('exit', r); setTimeout(r, 3000); }); rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } };
}

// The contrast of every piece of text, against what is really behind it (the same check as e2e/redesign-shots.mjs,
// with the header's bar included where it is one plain color, and buttons that cannot be pressed yet left out).
const audit = () => {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const page = parse(getComputedStyle(document.body).backgroundColor);
  // A gradient of one color, top to bottom (the header's bar), counts as that color.
  const plainGradient = (img) => { const all = img.match(/rgba?\([^)]+\)/g); return all && all.every((c) => c === all[0]) ? parse(all[0]) : null; };
  const bad = []; let count = 0;
  for (const el of document.querySelectorAll('main *, nav[aria-label] *, header *')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.opacity === '0' || el.closest('[aria-hidden="true"]')) continue;
    // A button that cannot be pressed yet (an empty box) is dimmed on purpose; WCAG leaves those out.
    if (el.closest('button:disabled')) continue;
    const layers = []; let skip = false;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      let bg = parse(cs.backgroundColor);
      if (cs.backgroundImage !== 'none') { const g = plainGradient(cs.backgroundImage); if (!g) { skip = true; break; } bg = g; }
      if (bg && bg.a > 0) layers.unshift(bg);
      if (bg && bg.a === 1) break;
    }
    if (skip) continue;
    let back = page; for (const l of layers) back = over(l, back);
    let fore = parse(st.color); if (!fore) continue;
    fore = over({ ...fore, a: fore.a * (parseFloat(st.opacity) || 1) }, back);
    const r = ratio(fore, back); count += 1;
    const size = parseFloat(st.fontSize), heavy = parseInt(st.fontWeight, 10) >= 700;
    const need = size >= 24 || (size >= 18.66 && heavy) ? 3 : 4.5;
    if (r < need) bad.push({ r: +r.toFixed(2), text: el.textContent.trim().slice(0, 30), cls: String(el.className).slice(0, 70), size });
  }
  return { count, bad: bad.sort((a, b) => a.r - b.r).slice(0, 8), total: bad.length };
};

const extraArgs = process.env.E2E_BROWSER_ARGS ? JSON.parse(process.env.E2E_BROWSER_ARGS) : undefined;
const browser = await chromium.launch({ ...browserChoice, ...(extraArgs ? { args: extraArgs } : {}), headless: true });
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 900 } };
const LOOKS = ['light', 'dark'];
const SETS = (process.env.COLOR_SETS ?? 'azalea,life').split(',');

const demo = await start({ DEMO_MODE: '1', DEMO_PASSWORD: 'a-demo-password-for-walk-throughs' });
const contrast = {};
try {
  for (const set of SETS) {
    for (const [sizeName, viewport] of Object.entries(SIZES)) {
      for (const look of LOOKS) {
        const context = await browser.newContext({ viewport, hasTouch: sizeName === 'phone', deviceScaleFactor: sizeName === 'phone' ? 2 : 1 });
        await context.addInitScript(([l, s]) => {
          try {
            if (!sessionStorage.getItem('seen')) {
              localStorage.setItem('lifeis.theme', l);
              if (s === 'azalea') localStorage.setItem('lifeis.colors', 'azalea'); else localStorage.removeItem('lifeis.colors');
              sessionStorage.setItem('seen', '1');
            }
          } catch { /* none */ }
        }, [look, set]);
        const page = await context.newPage();
        page.on('pageerror', (e) => check('no page errors', false, e.message));
        const name = (what) => `${shots}/${set}-${what}-${look}-${sizeName}.png`;
        const snap = async (what, opts = {}) => { await page.waitForTimeout(700); await page.screenshot({ path: name(what), ...opts }); };
        const audited = async (what) => { if (set !== 'azalea') return; const a = await page.evaluate(audit); (contrast[`${sizeName} ${look}`] ??= []).push([what, a]); };

        await page.goto(demo.base + '/'); await page.waitForTimeout(1000);
        await snap('signin');
        await page.getByRole('button', { name: 'Try the demo' }).click(); await page.waitForTimeout(2500);
        const worn = await page.evaluate(() => document.documentElement.getAttribute('data-colors'));
        check(`${set} ${look} ${sizeName}: the page wears the ${set} colors`, set === 'azalea' ? worn === 'azalea' : worn === null, String(worn));
        await snap('home'); await audited('home');
        if (sizeName === 'phone') await snap('home-whole', { fullPage: true });
        await page.goto(demo.base + '/recipes'); await page.waitForTimeout(1200);
        await page.getByRole('link', { name: /Leek and potato soup/ }).first().click(); await page.waitForTimeout(1500);
        await snap('recipe'); await audited('recipe');
        await page.goto(demo.base + '/groceries'); await page.waitForTimeout(1500);
        await snap('groceries'); await audited('groceries');
        await page.goto(demo.base + (sizeName === 'phone' ? '/settings/home' : '/settings')); await page.waitForTimeout(1500);
        // The Look section, top first (pages from before this change have no Colors choice)
        await page.locator('#look').evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await page.evaluate(() => window.scrollBy(0, -90));
        await snap('settings'); await audited('settings');
        await page.locator('#look').screenshot({ path: name('settings-look') });
        await context.close();
      }
    }
  }

  // The Colors choice itself: two choices, applied at once, kept after a reload, and light or dark still works.
  if (SETS.includes('azalea')) {
  const context = await browser.newContext({ viewport: SIZES.phone, hasTouch: true, colorScheme: 'light' });
  const page = await context.newPage();
  const worn = () => page.evaluate(() => document.documentElement.getAttribute('data-colors'));
  const dark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));
  await page.goto(demo.base + '/'); await page.getByRole('button', { name: 'Try the demo' }).click(); await page.waitForTimeout(2000);
  check('the usual browns are worn before anything is picked', (await worn()) === null);
  await page.goto(demo.base + '/settings/home'); await page.waitForTimeout(1500);
  const choices = page.locator('[data-color-choices]');
  check('Settings > Look has a Colors choice with Life Is and Azalea Swamp Princess', (await choices.getByRole('radio').count()) === 2 && (await choices.innerText()).includes('Azalea Swamp Princess'));
  check('Life Is is the one checked at first', await choices.getByRole('radio', { name: /Life Is/ }).isChecked());
  await choices.getByRole('radio', { name: /Azalea Swamp Princess/ }).check(); await page.waitForTimeout(300);
  check('picking Azalea Swamp Princess puts it on at once', (await worn()) === 'azalea');
  check('and it is kept as lifeis.colors', (await page.evaluate(() => localStorage.getItem('lifeis.colors'))) === 'azalea');
  check('the phone bar color follows it', (await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.content)) === '#2F4A3A');
  await page.reload(); await page.waitForTimeout(1500);
  check('still on after a reload, and checked', (await worn()) === 'azalea' && await page.locator('[data-color-choices]').getByRole('radio', { name: /Azalea Swamp Princess/ }).isChecked());
  await page.locator('#look').getByRole('radio', { name: 'Dark' }).check(); await page.waitForTimeout(300);
  check('Dark still works with it', (await dark()) && (await worn()) === 'azalea');
  check('the phone bar is dusk in dark', (await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.content)) === '#5E2A43');
  await page.locator('[data-color-choices]').getByRole('radio', { name: /Life Is/ }).check(); await page.waitForTimeout(300);
  check('picking Life Is brings the browns back', (await worn()) === null && (await page.evaluate(() => localStorage.getItem('lifeis.colors'))) === null);
  check('no sideways scrolling on a phone', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await context.close();
  }
} finally {
  await browser.close(); await demo.stop();
}

for (const [where, pages] of Object.entries(contrast)) {
  const total = pages.reduce((n, [, a]) => n + a.count, 0), bad = pages.flatMap(([what, a]) => a.bad.map((b) => ({ what, ...b })));
  const bads = pages.reduce((n, [, a]) => n + a.total, 0);
  check(`contrast azalea ${where}: ${total} pieces of text, all at AA`, bads === 0, bads ? `${bads} below: ` + bad.map((b) => `${b.what} ${b.r} "${b.text}" [${b.cls}] ${b.size}px`).join(' | ') : '');
}
console.log(results.join('\n'));
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
