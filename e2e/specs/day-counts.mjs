// Day counts, on a 375px phone. The empty page, adding a past day and a day ahead, the words for each, Again today and its undo, setting
// another day, the card on Home (only once there is one), sharing with another adult and a kid, the trash, Spanish with one and many, and dark.
import { mkdirSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8072';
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
const short = (page, scope) => page.locator(`${scope} button, ${scope} a, ${scope} input:not([type=checkbox]), ${scope} summary`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)));
const pad = (n) => String(n).padStart(2, '0');
const dayFrom = (offset) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const said = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };

const boss = await (await phone()).newPage(); watch(boss, 'boss');
await signIn(boss, 'boss', true);
const child = (await api(boss, 'POST', '/api/things/upkeep/members', { name: 'Hank' })).json.find((m) => m.name === 'Hank');
await api(boss, 'POST', '/api/household/signins', { kind: 'kid', child: child.id, username: 'hank', password: PASS });
check('a second adult is made', (await api(boss, 'POST', '/api/users', { username: 'sam', password: PASS })).status < 300);

// ---- empty ----
check('Home has no card while there are none', (await boss.locator('[data-day-counts-card]').count()) === 0);
await boss.goto(`${base}/routines`); await wait(1500);
await boss.getByRole('link', { name: 'Day counts' }).click(); await wait(1200);
check('the chip on Routines opens it', new URL(boss.url()).pathname === '/day-counts');
check('the empty page gives the first step', (await words(boss)).includes('Add a day, like your last haircut or your next trip, to see how far away it is.'));
await boss.screenshot({ path: `${shots}/day-counts-empty.png` });

// ---- add ----
const add = async (name, day, share = false) => {
  await boss.getByRole('button', { name: '+ Add' }).click(); await wait(400);
  const form = boss.getByRole('dialog');
  await form.getByLabel('Name *').fill(name);
  await form.getByLabel('Day, past or ahead *').fill(day);
  if (share) await form.getByLabel(/Just me/).uncheck();
};
const save = async () => { await boss.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(900); };
await add('Haircut', dayFrom(-44));
check('a new one starts as just for the person', await boss.getByRole('dialog').getByLabel(/Just me/).isChecked() && (await words(boss, '[role=dialog]')).includes("Others in the household won't see this."));
await boss.screenshot({ path: `${shots}/day-counts-form.png` });
check('the form fits, with controls tall enough', (await short(boss, '[role=dialog]')).length === 0 && (await sideways(boss)) <= 0, (await short(boss, '[role=dialog]')).join(', '));
await save();
await add('Beach trip', dayFrom(12), true);
check('sharing says who sees it', (await words(boss, '[role=dialog]')).includes('Everyone in the household sees it, and any adult can change it.'));
await save();
await add('New toothbrush for the upstairs bathroom', dayFrom(-1)); await save();
await add('First day at the lake house', dayFrom(-800)); await save();
let text = await words(boss);
check('a past day reads as time since, with its date', text.includes('Haircut, 6 weeks ago') && text.includes(said(dayFrom(-44))), text.slice(0, 400));
check('a day ahead reads as time until, and says it is shared', text.includes('12 days until Beach trip') && text.includes(`${said(dayFrom(12))} · Shared with the household`));
check('yesterday and years read as a person would say them', text.includes('upstairs bathroom, yesterday') && text.includes('lake house, 2 years ago'));
check('days ahead come first, then the latest past', (await boss.locator('[data-day-count]').evaluateAll((els) => els.map((e) => e.dataset.dayCount)))[0] === 'Beach trip');
check('a day ahead has no Again today', (await boss.getByRole('button', { name: 'Again today: Beach trip' }).count()) === 0);
await boss.screenshot({ path: `${shots}/day-counts-list.png`, fullPage: true });
check('every control is tall enough', (await short(boss, '[data-day-counts]')).length === 0, (await short(boss, '[data-day-counts]')).join(', '));
check('the page fits a phone', (await sideways(boss)) <= 0, String(await sideways(boss)));

// ---- again today, undo, another day ----
const where = () => boss.locator('[data-day-count=Haircut]').evaluate((e) => Math.round(e.getBoundingClientRect().top));
const before = await where();
await boss.getByRole('button', { name: 'Again today: Haircut' }).click(); await wait(800);
check('one tap says it happened again today, and it stays in its place', (await words(boss)).includes('Haircut, today') && Math.abs((await where()) - before) < 3);
await boss.screenshot({ path: `${shots}/day-counts-again.png`, fullPage: true });
await boss.reload(); await wait(1500);
await boss.getByRole('button', { name: 'Undo: Haircut' }).click(); await wait(800);
check('undo still works after a reload, and gives the day back', (await words(boss)).includes('Haircut, 6 weeks ago'));
await boss.getByRole('button', { name: 'Change Haircut' }).click(); await wait(500);
await boss.getByRole('dialog').getByLabel('Day, past or ahead *').fill(dayFrom(-3)); await save();
check('another day can be set', (await words(boss)).includes('Haircut, 3 days ago'));

// ---- Home ----
await boss.goto(`${base}/`); await wait(1800);
const card = boss.locator('section', { has: boss.locator('[data-day-counts-card]') });
text = (await card.innerText()).replace(/\s+/g, ' ');
check('Home has a small card with them', text.includes('12 days until Beach trip') && text.includes('Haircut, 3 days ago'), text);
await card.scrollIntoViewIfNeeded(); await wait(300);
await boss.screenshot({ path: `${shots}/day-counts-home.png` });
check('Home fits a phone', (await sideways(boss)) <= 0);
await card.getByRole('link').click(); await wait(1000);
check('the card opens the page', new URL(boss.url()).pathname === '/day-counts');

// ---- another adult, and a kid ----
const sam = await (await phone()).newPage(); watch(sam, 'sam');
await signIn(sam, 'sam');
await sam.goto(`${base}/day-counts`); await wait(1500);
text = await words(sam);
check('another adult sees the shared one, and who added it, and nothing else', text.includes('12 days until Beach trip') && /Added by boss/i.test(text) && !text.includes('Haircut'), text.slice(0, 300));
await sam.getByRole('button', { name: 'Change Beach trip' }).click(); await wait(500);
check('only its maker says who sees it', (await sam.getByRole('dialog').getByLabel(/Just me/).count()) === 0);
const kid = await (await phone()).newPage(); watch(kid, 'kid');
await signIn(kid, 'hank');
await kid.goto(`${base}/`); await wait(1500);
await kid.getByRole('link', { name: 'Day counts' }).first().click(); await wait(1500);
text = await words(kid);
check('a kid sees the shared one and has nothing to press', text.includes('12 days until Beach trip') && !text.includes('Haircut') && (await kid.locator('[data-day-counts] button').count()) === 0, text.slice(0, 300));
await kid.screenshot({ path: `${shots}/day-counts-kid.png` });

// ---- removed, and back ----
await boss.getByRole('button', { name: 'Change Haircut' }).click(); await wait(500);
await boss.getByRole('dialog').getByRole('button', { name: 'Remove' }).click(); await wait(1000);
check('a removed one is gone', !(await words(boss)).includes('Haircut'));
const gone = (await api(boss, 'GET', '/api/trash')).json.find((t) => t.label === 'Haircut');
check('it waits in the trash and comes back', (await api(boss, 'POST', `/api/trash/${gone?.id}/back`)).status === 200);

// ---- dark, then Spanish with one and many ----
for (const [name, day] of [['Corte de pelo', dayFrom(-8)], ['Viaje a la playa', dayFrom(1)], ['Dentista', dayFrom(-14)], ['Boda', dayFrom(75)], ['Prueba', dayFrom(-375)]]) await api(boss, 'POST', '/api/day-counters', { name, day });
await boss.evaluate(() => localStorage.setItem('lifeis.theme', 'dark'));
await boss.reload(); await wait(1500);
check('it is dark', await boss.evaluate(() => document.documentElement.classList.contains('dark')));
await boss.screenshot({ path: `${shots}/day-counts-dark.png`, fullPage: true });
await boss.goto(`${base}/`); await wait(1800);
await boss.locator('[data-day-counts-card]').scrollIntoViewIfNeeded(); await wait(300);
await boss.screenshot({ path: `${shots}/day-counts-home-dark.png` });
await boss.evaluate(() => { localStorage.removeItem('lifeis.theme'); localStorage.setItem('lifeis.language', 'es'); });
await boss.goto(`${base}/day-counts`); await wait(1800);
text = await words(boss);
for (const line of ['Viaje a la playa, mañana', 'Corte de pelo, hace 8 días', 'Dentista, hace 2 semanas', 'Faltan 2 meses para Boda', 'Prueba, hace 1 año', 'Faltan 12 días para Beach trip', 'Conteo de días', 'Otra vez hoy']) check(`Spanish says "${line}"`, text.includes(line), text.slice(0, 700));
check('the Spanish page fits a phone', (await sideways(boss)) <= 0);
await boss.screenshot({ path: `${shots}/day-counts-spanish.png`, fullPage: true });
await browser.close();
