// The kitchen and the calendar are the household's, on a 375px phone, with two adults and a kid signed in: one adult adds a grocery item and a
// calendar event marked "Just me" (and one that is not); the other adult sees the grocery item and the shared event, and not the just-me one,
// not on the calendar, not in search, not in the calendar link, not in the download; the kid reads what is shared and never a just-me one. Pictures at 375px of the event
// form with the Just me box, the plan form with the box, and the second adult's calendar.
import { mkdirSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
import { readZip } from '../../core/src/exportAll.ts';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8091';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => { console.log(results.join(String.fromCharCode(10))); });
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const phone = () => browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
const watch = (page, who) => {
  page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message));
  page.on('dialog', (d) => d.accept());
};
async function signIn(page, name, make) {
  await page.goto(base + '/'); await wait(1000);
  await page.getByRole('textbox').first().fill(name);
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: make ? /Make my account|Sign in/ : /Sign in/ }).click(); await wait(2000);
  const first = page.getByRole('dialog');
  if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const short = (page, scope) => page.locator(`${scope} button, ${scope} a, ${scope} input, ${scope} select`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => (e.textContent || e.getAttribute('aria-label') || e.type).trim().slice(0, 30)));
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = ymd(new Date());

// ---- the first sign-in, a second adult, and a kid ----
const bossContext = await phone();
const boss = await bossContext.newPage();
watch(boss, 'boss');
await signIn(boss, 'boss', true);
check('a second adult is made', (await api(boss, 'POST', '/api/users', { username: 'ana', password: PASS })).status === 201);
await api(boss, 'POST', '/api/things/upkeep/members', { name: 'Charlie' });
const child = ((await api(boss, 'GET', '/api/household')).json?.people ?? []).find((p) => p.name === 'Charlie');
if (child) check('a kid sign-in is made', (await api(boss, 'POST', '/api/household/signins', { kind: 'kid', username: 'charlie', password: PASS, child: child.id })).status === 201);
else check('a kid sign-in is made', false, 'no child to make it for');

// ---- the first adult adds a grocery item (on the page) and a shared event and a just-me event (in the form) ----
await boss.goto(`${base}/groceries`); await wait(1200);
const adder = boss.getByPlaceholder(/milk|add|what/i).first();
await adder.fill('Oat milk'); await adder.press('Enter'); await wait(1000);
check('the first adult has the grocery item', /Oat milk/i.test(await boss.locator('body').innerText()));
await boss.goto(`${base}/calendar`); await wait(1200);
async function addEvent(title, justMe, shoot) {
  await boss.getByRole('button', { name: '+ Add' }).click(); await wait(500);
  const dialog = boss.getByRole('dialog');
  await dialog.getByLabel(/^What/).fill(title);
  const box = dialog.getByRole('checkbox', { name: /Just me/ });
  check(`the event form has the Just me box, off to begin with (${title})`, (await box.count()) === 1 && !(await box.isChecked()));
  if (justMe) await box.check();
  if (shoot) {
    await box.scrollIntoViewIfNeeded();
    await boss.screenshot({ path: `${shots}/household-wide-event-form-375.png`, fullPage: false });
    const tall = await dialog.locator('label', { hasText: 'Just me' }).evaluate((l) => l.getBoundingClientRect().height);
    check('the event form fits 375px and the Just me line is 44px tall', (await sideways(boss)) <= 0 && tall >= 43.5, String(tall));
    check('the box says in plain words what it does', /Others in the household won't see this/.test(await dialog.innerText()));
  }
  await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1000);
}
await addEvent('Team lunch', false, false);
await addEvent('Surprise fitting', true, true);
const mine = (await boss.locator('body').innerText());
check('the first adult sees both events', /Team lunch/.test(mine) && /Surprise fitting/.test(mine));
const dayEntries = async (page) => (await api(page, 'GET', `/api/calendar?start=${today}&days=1`)).json?.map((e) => e.title) ?? [];
// The events were made today (the form starts on today).
check('the first adult has both on the calendar in the API', (await dayEntries(boss)).includes('Surprise fitting'));
// A plan form has the box too.
await boss.goto(`${base}/plans`); await wait(1200);
await boss.getByRole('button', { name: '+ New' }).click(); await wait(600);
const planBox = boss.getByRole('dialog').getByRole('checkbox', { name: /Just me/ });
check('the plan form has the Just me box too', (await planBox.count()) === 1 && !(await planBox.isChecked()));
await planBox.scrollIntoViewIfNeeded();
await boss.screenshot({ path: `${shots}/household-wide-plan-form-375.png`, fullPage: false });
await boss.keyboard.press('Escape'); await wait(300);
check('a just-me plan is made', (await api(boss, 'POST', '/api/plans', { name: 'Secret trip', start_day: today, just_me: true })).status === 201);
check('and a shared one', (await api(boss, 'POST', '/api/plans', { name: 'Garden day', start_day: today })).status === 201);

// ---- the second adult ----
const anaContext = await phone();
const ana = await anaContext.newPage();
watch(ana, 'ana');
await signIn(ana, 'ana', false);
await ana.goto(`${base}/groceries`); await wait(1200);
check('the second adult sees the first one\'s grocery item', /Oat milk/i.test(await ana.locator('body').innerText()));
const added = await api(ana, 'POST', '/api/kitchen/grocery', { label: 'Eggs' });
check('the second adult adds to the same list', added.status < 300);
await boss.goto(`${base}/groceries`); await wait(1200);
check('and the first adult sees it', /Eggs/i.test(await boss.locator('body').innerText()));
await ana.goto(`${base}/calendar`); await wait(1400);
const theirs = await ana.locator('body').innerText();
check('the second adult sees the shared event', /Team lunch/.test(theirs));
check('and not the just-me one', !/Surprise fitting/.test(theirs));
await ana.screenshot({ path: `${shots}/household-wide-calendar-375.png`, fullPage: false });
const titles = await dayEntries(ana);
check('not in the calendar address either', titles.includes('Team lunch') && !titles.includes('Surprise fitting'), titles.join(', '));
const found = (await api(ana, 'GET', '/api/search?q=Surprise')).json ?? [];
check('not in search', found.length === 0, JSON.stringify(found));
const plansSeen = (await api(ana, 'GET', '/api/plans')).json?.map((p) => p.name) ?? [];
check('the shared plan is seen and the just-me plan is not', plansSeen.includes('Garden day') && !plansSeen.includes('Secret trip'), plansSeen.join(', '));
const eventId = (await api(boss, 'GET', `/api/calendar?start=${today}&days=1`)).json.find((e) => e.title === 'Surprise fitting')?.id;
check('the just-me event is not there to open, change or delete', (await api(ana, 'GET', `/api/calendar/events/${eventId}`)).status === 404 && (await api(ana, 'PUT', `/api/calendar/events/${eventId}`, { title: 'x', day: today })).status === 404);
await api(ana, 'DELETE', `/api/calendar/events/${eventId}`);
check('and deleting it does nothing', (await dayEntries(boss)).includes('Surprise fitting'));
const link = (await api(ana, 'PUT', '/api/calendar/link', { kinds: ['event', 'plan'] })).json;
if (link?.token) {
  const file = await (await anaContext.request.get(`${base}/cal/${link.token}.ics`)).text();
  check('the second adult\'s calendar link has the shared event and not the just-me one', /Team lunch/.test(file) && !/Surprise fitting/.test(file) && !/Secret trip/.test(file));
} else check('the second adult\'s calendar link works', false, JSON.stringify(link));
const download = await anaContext.request.get(`${base}/api/export/everything.zip`);
check('the download is made', download.status() === 200);
const zip = download.status() === 200 ? await readZip(new Uint8Array(await download.body())) : [];
const csv = (name) => new TextDecoder().decode(zip.find((f) => f.path.endsWith(name))?.bytes ?? new Uint8Array());
check('the download holds the shared grocery item and event, and not the just-me ones', /Oat milk/i.test(csv('grocery-list.csv')) && /Team lunch/.test(csv('events.csv')) && !/Surprise fitting/.test(csv('events.csv')) && !/Secret trip/.test(csv('plans.csv')), csv('events.csv').slice(0, 200));
const bossZip = await readZip(new Uint8Array(await (await bossContext.request.get(`${base}/api/export/everything.zip`)).body()));
const bossEvents = new TextDecoder().decode(bossZip.find((f) => f.path.endsWith('events.csv'))?.bytes ?? new Uint8Array());
check('the first adult has the just-me event in their own download, with its box on', /Surprise fitting[^\n]*,yes/.test(bossEvents), bossEvents.slice(0, 200));
check('the second adult\'s calendar page fits 375px', (await sideways(ana)) <= 0);

// ---- the kid ----
const kidContext = await phone();
const kid = await kidContext.newPage();
watch(kid, 'kid');
await signIn(kid, 'charlie', false);
const kidList = (await api(kid, 'GET', '/api/kitchen/grocery')).json ?? [];
check('the kid reads the household\'s grocery list', Array.isArray(kidList) && kidList.some((g) => g.label === 'Eggs'), JSON.stringify(kidList).slice(0, 120));
const kidDay = await dayEntries(kid);
check('and its calendar, but never a just-me event or plan', kidDay.includes('Team lunch') && !kidDay.includes('Surprise fitting') && !kidDay.includes('Secret trip'), kidDay.join(', '));
const kidPlans = ((await api(kid, 'GET', '/api/plans')).json ?? []).map((p) => p.name);
check('and the shared plan but not the just-me one', kidPlans.includes('Garden day') && !kidPlans.includes('Secret trip'), kidPlans.join(', '));
check('and money is still for adults', (await api(kid, 'GET', '/api/money')).status === 403);
await browser.close();
