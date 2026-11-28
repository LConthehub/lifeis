// A big made-up household (about 1,500 titles, 400 recipes, 5 years of records) that visitors never see, opened at phone
// width: the main pages must load without an error, without sideways scroll, and in a few seconds.
// Run by e2e/run.mjs against a Life Is started with DEMO_MODE=1 and DEMO_BIG=1 (see server/src/bigHousehold.ts).
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

/** A page that takes longer than this to settle is called slow. */
const SLOW_MS = 6000;
const PAGES = ['/', '/recipes', '/recipes/1', '/week', '/groceries', '/pantry', '/things', '/things/places', '/things/upkeep', '/things/report', '/things/pets', '/projects', '/projects/1',
  '/calendar', '/plans', '/media', '/media/books', '/media/lists', '/money', '/money/year', '/garden', '/jottings', '/checkups', '/routines', '/medicines', '/tags', '/settings'];
const PICTURES = new Set(['/', '/recipes', '/media', '/money', '/calendar']);

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
const page = await context.newPage();
let errors = [];
page.on('pageerror', (e) => errors.push(`page error: ${e.message.slice(0, 120)}`));
let calls = [];
page.on('requestfinished', (r) => { const t = r.timing(); if (r.url().includes('/api/') && t.responseEnd > 0) calls.push(`${new URL(r.url()).pathname} ${Math.round(t.responseEnd)} ms`); });
page.on('response', (r) => { if (r.status() >= 500) errors.push(`${r.status()} from ${new URL(r.url()).pathname}`); });
await page.goto(base + '/'); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Try the demo' }).click(); await page.waitForTimeout(3000);
const dialog = page.getByRole('dialog');
if (await dialog.isVisible().catch(() => false)) await page.keyboard.press('Escape');

for (const path of PAGES) {
  errors = [];
  calls = [];
  const started = Date.now();
  let settled = true;
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => { settled = false; });
  await page.locator('main').first().waitFor({ timeout: 20_000 }).catch(() => { settled = false; });
  const took = Date.now() - started;
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch(() => 0);
  const words = (await page.locator('main').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  check(`${path} opens with something on it`, words.length > 20, words.slice(0, 60));
  check(`${path} has no error`, errors.length === 0, errors.slice(0, 2).join('; '));
  check(`${path} has no sideways scroll at 375px`, wide <= 1, `${wide}px too wide`);
  const slowest = calls.map((c) => [c, Number(c.split(' ').at(-2))]).sort((a, b) => b[1] - a[1]).slice(0, 2).map((c) => c[0]).join(', ');
  check(`${path} settles in under ${SLOW_MS / 1000} seconds`, settled && took < SLOW_MS, `${took} ms; slowest calls: ${slowest}`);
  if (PICTURES.has(path)) await page.screenshot({ path: `${shots}/big-household-${path === '/' ? 'home' : path.slice(1).replace(/\//g, '-')}-375.png` });
}
await browser.close();
