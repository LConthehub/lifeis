// The themes (Settings > Look > Theme), checked at phone size: every main page in every theme, light and dark, with
// pictures, no sideways scroll at 375px, and the words checked against WCAG AA. A word that is already too faint in the
// classic look is reported there, not here: this script only fails for what a theme makes worse. Then the picker itself.
//
//   node e2e/theme-shots.mjs [theme ...]     (build the pages first: cd frontend && npx vite build)
//
// Pictures go to e2e/shots/themes. Like e2e/run.mjs it starts its own Life Is with throwaway data (the demo household).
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
const shots = path.join(here, 'shots', 'themes');
mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
const asked = process.argv.slice(2);
const THEMES = asked.length ? asked : ['plain', 'cyber', 'school', 'term', 'cute', 'cape', 'ship', 'motel', 'frog', 'island'];
const PAGES = ['/', '/recipes', '/groceries', '/things', '/projects', '/media', '/calendar', '/money', '/settings/home'];
const PICTURES = new Set(['/', '/groceries', '/things', '/settings/home']);

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer(); probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
async function start(extra = {}) {
  const data = mkdtempSync(path.join(tmpdir(), 'lifeis-themes-'));
  const port = await freePort(); const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['server/src/main.ts'], { cwd: root, stdio: 'ignore',
    env: { ...process.env, DATA_DIR: data, PORT: String(port), HOST: '127.0.0.1', STATIC_DIR: 'frontend/dist', ...extra } });
  for (let i = 0; i < 400; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }
  return { base, stop: async () => { server.kill(); await new Promise((r) => { server.once('exit', r); setTimeout(r, 3000); }); rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } };
}

// Every word against what is really behind it (as in redesign-shots.mjs). Words over a picture or gradient are skipped.
const audit = () => {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const page = parse(getComputedStyle(document.body).backgroundColor) ?? { r: 255, g: 255, b: 255, a: 1 };
  const bad = [];
  for (const el of document.querySelectorAll('main *, nav[aria-label] *')) {
    if (el.closest('header')) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const box = el.getBoundingClientRect(); if (box.width === 0 || box.height === 0) continue;
    const st = getComputedStyle(el); if (st.visibility === 'hidden' || st.opacity === '0') continue;
    const layers = []; let skip = false;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage !== 'none' && n !== document.body) { skip = true; break; }
      const bg = parse(cs.backgroundColor); if (bg && bg.a > 0) layers.unshift(bg);
      if (bg && bg.a === 1) break;
    }
    if (skip) continue;
    let back = page; for (const l of layers) back = over(l, back);
    let fore = parse(st.color); if (!fore) continue;
    fore = over({ ...fore, a: fore.a * (parseFloat(st.opacity) || 1) }, back);
    const r = ratio(fore, back), size = parseFloat(st.fontSize), heavy = parseInt(st.fontWeight, 10) >= 700;
    const need = size >= 24 || (size >= 18.66 && heavy) ? 3 : 4.5;
    if (r < need) bad.push({ r: +r.toFixed(2), text: el.textContent.trim().slice(0, 30), cls: String(el.className).slice(0, 60) });
  }
  return bad;
};

const browser = await chromium.launch({ ...browserChoice, headless: true });
const demo = await start({ DEMO_MODE: '1', DEMO_PASSWORD: 'a-demo-password-for-walk-throughs' });
try {
  const classicBad = {};
  for (const theme of ['', ...THEMES]) {
    for (const mode of ['light', 'dark']) {
      const name = `${theme || 'classic'} ${mode}`;
      const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
      await context.addInitScript(([t, m]) => { try { localStorage.setItem('lifeis.theme', m); if (t) localStorage.setItem('lifeis.look', t); else localStorage.removeItem('lifeis.look'); } catch { /* none */ } }, [theme, mode]);
      const page = await context.newPage();
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(demo.base + '/'); await page.waitForTimeout(800);
      await page.getByRole('button', { name: 'Try the demo' }).click(); await page.waitForTimeout(2200);
      if (theme) check(`${name}: the theme is on`, (await page.evaluate(() => document.documentElement.dataset.theme)) === theme);
      const wide = [], faint = [];
      for (const p of PAGES) {
        await page.goto(demo.base + p); await page.waitForTimeout(1300);
        const w = await page.evaluate(() => document.documentElement.scrollWidth);
        if (w > 375) wide.push(`${p} ${w}px`);
        const bad = await page.evaluate(audit);
        if (!theme) { classicBad[`${mode} ${p}`] = new Set(bad.map((b) => b.text)); continue; }
        const known = classicBad[`${mode} ${p}`] ?? new Set();
        for (const b of bad) if (!known.has(b.text)) faint.push(`${p} ${b.r} "${b.text}" [${b.cls}]`);
        if (PICTURES.has(p)) await page.screenshot({ path: `${shots}/${theme}-${mode}-${p === '/' ? 'home' : p.split('/')[1]}.png` });
      }
      check(`${name}: every page fits 375px`, wide.length === 0, wide.join(', '));
      if (theme) check(`${name}: no words fainter than in the classic look`, faint.length === 0, faint.slice(0, 8).join(' | ') + (faint.length > 8 ? ` (+${faint.length - 8})` : ''));
      check(`${name}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
      await context.close();
    }
  }

  // The picker: on a hosted Life Is every theme is kept; Classic takes it away; printing is always the classic paper.
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto(demo.base + '/'); await page.getByRole('button', { name: 'Try the demo' }).click(); await page.waitForTimeout(2000);
  await page.goto(demo.base + '/settings/home'); await page.waitForTimeout(1300);
  const choices = page.locator('[data-theme-choices]');
  await choices.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await page.screenshot({ path: `${shots}/picker-classic-light.png` });
  check('Settings > Look shows eleven themes, and not the one held back', (await choices.getByRole('radio').count()) === 11 && (await choices.getByRole('radio', { name: 'Azalea Swamp Princess' }).count()) === 0);
  check('Classic is checked to begin with', await choices.getByRole('radio', { name: 'Classic' }).isChecked());
  await choices.getByRole('radio', { name: 'Cyberpunk' }).check(); await page.waitForTimeout(300);
  await page.waitForTimeout(400); await page.screenshot({ path: `${shots}/picker-cyber-light.png` });
  check('choosing Cyberpunk puts it on at once', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'cyber');
  check('on a hosted Life Is it is kept (no unlock needed there)', (await page.evaluate(() => localStorage.getItem('lifeis.look'))) === 'cyber');
  check('and no "trying" note shows', (await page.locator('[data-theme-trying]').count()) === 0);
  await page.reload(); await page.waitForTimeout(1300);
  check('it is still on after a reload', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'cyber');
  await page.locator('[data-theme-choices]').getByRole('radio', { name: 'Classic' }).check(); await page.waitForTimeout(300);
  check('Classic takes the theme away', (await page.evaluate(() => document.documentElement.dataset.theme ?? null)) === null);
  await page.locator('[data-theme-choices]').getByRole('radio', { name: 'Terminal' }).check(); await page.waitForTimeout(300);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  check('printing puts the theme away', (await page.evaluate(() => document.documentElement.dataset.theme ?? null)) === null);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  check('and brings it back after', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'term');
  await context.close();
} finally {
  await browser.close(); await demo.stop();
}
console.log(results.join('\n'));
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
