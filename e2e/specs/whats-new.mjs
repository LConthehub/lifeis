// "What's new" after an update, on a 375px phone. Someone new sees nothing. Someone from before the update sees it once over Home, not over
// another page, and not again after Got it or the X. In Spanish too. Pictures: light, dark, Spanish and a computer.
import { mkdirSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8071';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' - ' + extra : ''}`); };
process.on('exit', () => { console.log(results.join(String.fromCharCode(10))); });
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ ...browserChoice, headless: true });
const phone = () => browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
const watch = (page, who) => { page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message)); page.on('dialog', (d) => d.accept()); };
async function signIn(page, name, make) {
  await page.goto(base + '/'); await wait(1000);
  await page.getByRole('textbox').first().fill(name);
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: make ? /Make my account|Sign in/ : /Sign in/ }).click(); await wait(2000);
  const first = page.getByRole('dialog');
  if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }
}
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json };
}, [method, url, body]);
const words = async (page, scope = 'main') => (await page.locator(scope).innerText()).replace(/\s+/g, ' ');
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const short = (page, scope) => page.locator(`${scope} button, ${scope} a, ${scope} input`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)));


const NOTE = '[data-whats-new]';
const boss = await (await phone()).newPage(); watch(boss, 'boss');
await signIn(boss, 'boss', true);
await boss.goto(base + '/'); await wait(1800);
check('someone new sees nothing', (await boss.locator(NOTE).count()) === 0);
const mark = (await api(boss, 'GET', '/api/whats-new')).json.last;
check('and the note of the day is written down as seen', /^\d{4}-\d{2}$/.test(mark), String(mark));

const before = () => api(boss, 'PUT', '/api/whats-new', { last: 'before' });
await before();
await boss.goto(base + '/groceries'); await wait(1500);
check('it does not cover another page', (await boss.locator(NOTE).count()) === 0);
await boss.goto(base + '/'); await wait(1800);
const dialog = boss.getByRole('dialog', { name: "What's new" });
check('someone from before the update sees it over Home', await dialog.isVisible());
const lines = await dialog.locator('li').count();
check('two to four lines', lines >= 2 && lines <= 4, String(lines));
check('one button, and the X', (await dialog.getByRole('button').count()) === 2);
check('nothing about the unlock on a hosted Life Is', !/unlock/i.test(await dialog.innerText()));
check('nothing is wider than the phone', (await sideways(boss)) <= 0);
const small = await short(boss, '[role=dialog]');
check('buttons are 44px tall', small.length === 0, small.join(', '));
await boss.screenshot({ path: `${shots}/whats-new-light.png` });
await dialog.getByRole('button', { name: 'Got it' }).click(); await wait();
check('Got it closes it', (await boss.locator(NOTE).count()) === 0);
await boss.reload(); await wait(1800);
check('it does not come back', (await boss.locator(NOTE).count()) === 0 && (await api(boss, 'GET', '/api/whats-new')).json.last === mark);

await before(); await boss.emulateMedia({ colorScheme: 'dark' });
await boss.goto(base + '/'); await wait(1800);
await boss.screenshot({ path: `${shots}/whats-new-dark.png` });
await dialog.getByRole('button', { name: 'Close' }).click(); await wait();
await boss.reload(); await wait(1800);
check('the X counts as seen too', (await boss.locator(NOTE).count()) === 0);

await before(); await boss.emulateMedia({ colorScheme: 'light' });
await boss.evaluate(() => localStorage.setItem('lifeis.language', 'es'));
await boss.goto(base + '/'); await wait(2000);
const es = boss.getByRole('dialog', { name: 'Novedades' });
check('it is in Spanish', await es.isVisible() && (await es.innerText()).includes('Lista de deseos de la casa'));
check('Spanish fits the phone', (await sideways(boss)) <= 0);
await boss.screenshot({ path: `${shots}/whats-new-es.png` });
await boss.evaluate(() => localStorage.removeItem('lifeis.language'));
await boss.setViewportSize({ width: 1280, height: 800 });
await boss.goto(base + '/'); await wait(1800);
await boss.screenshot({ path: `${shots}/whats-new-1280.png` });
await browser.close();
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
