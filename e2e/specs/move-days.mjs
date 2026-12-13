// Moving things to another day: a meal on the week menu and an event on the calendar. Dragging with a mouse, press and hold then drag
// with a finger (a plain swipe must not move anything), and the Move button with the keyboard. The time of an event stays. An event
// that comes every year says it moves every year. Events from another calendar are shown only. After a move there is a note with Undo.
// Sample data only.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8021';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 600) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monday = (() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); d.setHours(12); return d; })();
const dayOf = (plus) => { const d = new Date(monday); d.setDate(d.getDate() + plus); return iso(d); };

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 1800 }, hasTouch: true, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const api = (method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const cdp = await context.newCDPSession(page);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const center = async (loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); return { x: b.x + Math.min(40, b.width / 2), y: b.y + b.height / 2 }; };
const mealDay = async (id) => (await api('GET', `/api/kitchen/plan?start=${dayOf(0)}&days=7`)).json.find((m) => m.id === id)?.day;

await page.goto(base + '/'); await wait(1000);
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1800);

const soup = (await api('POST', '/api/kitchen/plan', { day: dayOf(0), meal: 'dinner', title: 'Sample soup' })).json;
const stew = (await api('POST', '/api/kitchen/plan', { day: dayOf(0), meal: 'lunch', title: 'Sample stew' })).json;
const dentist = (await api('POST', '/api/calendar/events', { title: 'Sample dentist', day: dayOf(0), time: '14:30' })).json;
const birthday = (await api('POST', '/api/calendar/events', { title: 'Sample birthday', day: `${monday.getFullYear() - 9}-${dayOf(1).slice(5)}`, yearly: true })).json;
const trip = (await api('POST', '/api/calendar/events', { title: 'Sample trip', day: dayOf(1), end_day: dayOf(2) })).json;
check('sample meals and events are made', Boolean(soup?.id && stew?.id && dentist?.id && birthday?.id && trip?.id));

// ---- the week menu: a finger ----
await page.goto(base + '/week'); await wait(1500);
const card = (key) => page.locator(`section[data-day="${key}"]`);
const row = (title) => page.locator('li[data-draggable]', { hasText: title });
check('both meals can be dragged', (await row('Sample soup').count()) === 1 && (await row('Sample stew').count()) === 1);
// A plain swipe: the finger moves at once, so it is a scroll and nothing moves.
let from = await center(row('Sample soup').locator('[data-meal-label]'));
let to = await center(card(dayOf(2)));
await touch('touchStart', from.x, from.y); await touch('touchMove', from.x, from.y + 60); await touch('touchMove', to.x, to.y); await touch('touchEnd');
await wait(700);
check('a swipe does not move the meal', (await mealDay(soup.id)) === dayOf(0));
// Press and hold, then drag.
from = await center(row('Sample soup').locator('[data-meal-label]'));
to = await center(card(dayOf(2)));
await touch('touchStart', from.x, from.y); await wait(600);
await touch('touchMove', from.x + 4, from.y + 30); await touch('touchMove', to.x, to.y - 20); await wait(150);
check('while held, a card follows the finger and the day lights up', await page.locator('[data-drag-ghost]').isVisible() && /ring-4/.test(await card(dayOf(2)).getAttribute('class')));
await page.screenshot({ path: `${shots}/move-days-holding.png` });
await touch('touchEnd'); await wait(900);
check('hold and drag moves the meal to that day', (await mealDay(soup.id)) === dayOf(2), await mealDay(soup.id));
const note = page.locator('p[role=status]');
check('a note says so, with Undo', /Moved Sample soup to/.test(await note.innerText()) && await note.getByRole('button', { name: 'Undo' }).isVisible());
check('its Undo is at least 44px tall', (await note.getByRole('button', { name: 'Undo' }).boundingBox()).height >= 43.5);
await page.screenshot({ path: `${shots}/move-days-meal-moved.png` });
await note.getByRole('button', { name: 'Undo' }).click(); await wait(800);
check('Undo puts the meal back', (await mealDay(soup.id)) === dayOf(0));

// ---- the week menu: Move button, by keyboard ----
// A meal row keeps one main button and a More button; Move is under More.
const stewMore = page.getByRole('button', { name: 'More for Sample stew' });
check('a meal row shows at most two buttons: its main one and More', (await page.locator('li', { hasText: 'Sample stew' }).first().locator('[data-meal-actions] > button').count()) <= 2 && (await stewMore.getAttribute('aria-expanded')) === 'false');
await stewMore.click(); await wait(200);
check('More says it is open', (await stewMore.getAttribute('aria-expanded')) === 'true');
await page.keyboard.press('Escape'); await wait(200);
check('Escape closes More', (await stewMore.getAttribute('aria-expanded')) === 'false');
await stewMore.click(); await wait(200);
await page.locator('h1').first().click(); await wait(200);
check('a tap outside closes More', (await stewMore.getAttribute('aria-expanded')) === 'false');
await stewMore.click(); await wait(200);
const moveBtn = page.getByRole('button', { name: 'Move Sample stew to another day' });
check('Move is at least 44px tall', (await moveBtn.boundingBox()).height >= 43.5);
await moveBtn.focus(); await page.keyboard.press('Enter'); await wait(500);
const picker = page.getByRole('dialog');
check('Move opens a day picker, with focus inside it', await picker.isVisible() && await page.evaluate(() => document.querySelector('[role=dialog]').contains(document.activeElement)));
check('the picker fits 375px and its buttons are 44px tall', (await sideways()) <= 0 && (await picker.getByRole('button').evaluateAll((all) => all.every((b) => b.getBoundingClientRect().height >= 43.5))));
check('the day it is on cannot be picked', await picker.locator(`[data-move-to="${dayOf(0)}"]`).isDisabled());
await page.screenshot({ path: `${shots}/move-days-picker.png` });
await picker.locator(`[data-move-to="${dayOf(3)}"]`).focus(); await page.keyboard.press('Enter'); await wait(900);
check('the keyboard moves the meal', (await mealDay(stew.id)) === dayOf(3));
check('the picker closed', (await page.getByRole('dialog').count()) === 0);
await page.getByRole('button', { name: 'Undo' }).click(); await wait(800);
check('Undo works after a Move button move too', (await mealDay(stew.id)) === dayOf(0));
check('the week fits 375px', (await sideways()) <= 0);

// ---- the calendar: a mouse and a finger ----
const desk = await browser.newContext({ viewport: { width: 1100, height: 900 } });
const big = await desk.newPage();
await big.goto(base + '/'); await wait(800);
await big.getByRole('textbox').first().fill('trial');
await big.locator('input[type=password]').fill(PASS);
await big.getByRole('button', { name: 'Sign in' }).click(); await wait(1800);
await big.goto(`${base}/calendar?day=${dayOf(0)}`); await wait(1500);
const dentistNow = async () => (await api('GET', `/api/calendar/events/${dentist.id}`)).json;
const bigRow = (t) => big.locator('li', { has: big.locator('[data-draggable]'), hasText: t }).locator('[data-draggable]');
const a = await bigRow('Sample dentist').boundingBox();
const b = await big.locator(`section[data-day="${dayOf(4)}"]`).boundingBox();
await big.mouse.move(a.x + 20, a.y + 10); await big.mouse.down(); await big.mouse.move(a.x + 40, a.y + 40, { steps: 4 }); await big.mouse.move(b.x + 60, b.y + 60, { steps: 8 });
check('a mouse drag lights up the day it is over', /ring-4/.test(await big.locator(`section[data-day="${dayOf(4)}"]`).getAttribute('class')));
await big.mouse.up(); await wait(900);
let now = await dentistNow();
check('a mouse drag moves the event and keeps its time', now.day === dayOf(4) && now.time === '14:30', JSON.stringify(now));
check('the click that ends a drag did not open the event', (await big.getByRole('dialog').count()) === 0);
const bigNote = big.locator('p[role=status]');
check('a note with Undo', /Moved Sample dentist to/.test(await bigNote.innerText()));
await bigNote.getByRole('button', { name: 'Undo' }).click(); await wait(800);
check('Undo puts the event back', (await dentistNow()).day === dayOf(0));

// A plain click still opens the event.
await big.getByRole('button', { name: /Sample dentist/ }).first().click(); await wait(500);
check('a plain click still opens the event to edit', await big.getByRole('dialog').isVisible());
await big.keyboard.press('Escape'); await wait(300);

// Every year: says so, and moves every year.
await big.getByRole('button', { name: 'Move Sample birthday to another day' }).click(); await wait(400);
check('a yearly date warns that it moves every year', /every year/.test(await big.getByRole('dialog').innerText()));
await big.getByRole('dialog').locator(`[data-move-to="${dayOf(5)}"]`).click(); await wait(900);
check('a yearly date keeps its first year and takes the new day', (await api('GET', `/api/calendar/events/${birthday.id}`)).json.day === `${monday.getFullYear() - 9}-${dayOf(5).slice(5)}`);
check('the note says it moved every year', /moved every year/.test(await bigNote.innerText()));

// A several-day event moves as a whole.
await big.getByRole('button', { name: 'Move Sample trip to another day' }).first().click(); await wait(400);
await big.getByRole('dialog').locator(`[data-move-to="${dayOf(4)}"]`).click(); await wait(900);
const movedTrip = (await api('GET', `/api/calendar/events/${trip.id}`)).json;
check('a several-day event moves whole', movedTrip.day === dayOf(4) && movedTrip.end_day === dayOf(5), JSON.stringify(movedTrip));

// Shown only: an event from another calendar, and meals on the calendar, have no Move and do not drag.
await big.route(/\/api\/calendar\?/, async (route) => {
  const response = await route.fetch(); const json = await response.json();
  json.push({ kind: 'outside', day: dayOf(1), time: '09:00', title: 'Sample outside', detail: null, link: null, id: null, tag_list: [] });
  await route.fulfill({ response, json });
});
await big.goto(`${base}/calendar?day=${dayOf(0)}`); await wait(1500);
check('an event from another calendar shows', await big.getByText('Sample outside').first().isVisible());
check('it has no Move button and does not drag', (await big.getByRole('button', { name: /Move Sample outside/ }).count()) === 0 && (await big.locator('li[data-draggable], [data-draggable]', { hasText: 'Sample outside' }).count()) === 0);
check('meals on the calendar are not draggable here', (await big.locator('[data-draggable]', { hasText: 'Sample soup' }).count()) === 0);
await big.unroute(/\/api\/calendar\?/);

// ---- the calendar at phone size: a finger, and the Move button size ----
await page.goto(`${base}/calendar?day=${dayOf(0)}`); await wait(1500);
const crow = page.locator('[data-draggable]', { hasText: 'Sample dentist' });
from = await center(crow); to = await center(page.locator(`section[data-day="${dayOf(2)}"]`));
await touch('touchStart', from.x, from.y); await wait(600); await touch('touchMove', from.x, from.y + 30); await touch('touchMove', to.x, to.y - 20); await touch('touchEnd'); await wait(900);
now = await dentistNow();
check('a finger holding then dragging moves the event, time kept', now.day === dayOf(2) && now.time === '14:30', JSON.stringify(now));
const moveEv = page.getByRole('button', { name: 'Move Sample dentist to another day' });
check('the calendar Move button is at least 44px tall', (await moveEv.boundingBox()).height >= 43.5);
check('the calendar fits 375px', (await sideways()) <= 0);
await page.screenshot({ path: `${shots}/move-days-calendar-moved.png` });
check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
