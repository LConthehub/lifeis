// Meters, on a 375px phone. Add a water meter, log the first reading, then a lower one: the page asks what happened and each answer works (a typo
// here, a typo in the earlier one, the dial rolled over, a new meter). A reading logged late for an earlier day. Then a home with a year of
// readings: the jump on the meter's page and on Home, the chart and the same numbers as a list, and "Seen it". A kid has no way in.
// Pictures: the empty page, the question, the list, the meter's page light, dark and in three themes, Home, and a wide screen.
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
const short = (page, scope) => page.locator(`${scope} button, ${scope} a, ${scope} input:not([type=checkbox]):not([type=radio]), ${scope} summary, ${scope} select`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)));
// A day so many days ago, as the phone counts them.
const ago = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const boss = await (await phone()).newPage(); watch(boss, 'boss');
await signIn(boss, 'boss', true);

// ---- the way in, and the first meter ----
await boss.goto(`${base}/manual`); await wait(1500);
await boss.getByRole('link', { name: 'Meters' }).first().click(); await wait(1200);
check('House Manual opens Meters', new URL(boss.url()).pathname === '/manual/meters');
check('an empty page gives the first step', (await words(boss)).includes('Add your power, water or gas meter'));
await boss.screenshot({ path: `${shots}/meters-empty.png` });
await boss.getByRole('button', { name: '+ Add a meter' }).click(); await wait();
const form = boss.getByRole('dialog');
await form.getByRole('radio', { name: 'Water' }).check();
check('a water meter counts in gallons and is called Water until you say otherwise', (await form.getByLabel('Unit').inputValue()) === 'gal' && (await form.getByLabel('Name').inputValue()) === 'Water');
await form.getByLabel('Name').fill('House water');
await boss.screenshot({ path: `${shots}/meters-add.png` });
await form.getByRole('button', { name: 'Save' }).click(); await wait(1000);

const number = boss.getByLabel('New reading for House water');
const day = boss.getByLabel('Day of the reading for House water');
const save = boss.getByRole('button', { name: 'Save the reading for House water' });
const last = async () => (await boss.locator('[data-last-reading]').first().innerText()).trim();
const log = async (value, when) => { await number.fill(value); if (when) await day.fill(when); await save.click(); await wait(800); };
check('the number brings up a number keypad', (await number.getAttribute('inputmode')) === 'decimal');
check('today is filled in', (await day.inputValue()) === ago(0), await day.inputValue());
await log('99,950', ago(20));
check('the first reading is in view', (await last()).startsWith('Last reading: 99,950 gallons on'), await last());
check('the form is empty again, with today in it', (await number.inputValue()) === '' && (await day.inputValue()) === ago(0));

// ---- a lower number ----
await log('120');
const asks = boss.locator('[data-what-happened]');
check('a lower number asks what happened, in plain words', (await asks.innerText()).includes('120 is lower than the reading before it, 99,950'), await asks.innerText().catch(() => ''));
check('and nothing is saved yet', (await last()).includes('99,950'));
check('the question fits a phone, with tall buttons', (await sideways(boss)) <= 0 && (await short(boss, '[data-what-happened]')).length === 0);
await asks.getByRole('button', { name: 'The dial passed its highest number and started over' }).click(); await wait(300);
check('the highest number is suggested', (await asks.getByLabel('Highest number on the dial').inputValue()) === '99999');
await boss.screenshot({ path: `${shots}/meters-question.png` });
await asks.getByRole('button', { name: '120 is a typo' }).click(); await wait(300);
check('a typo goes back to the number', (await number.evaluate((e) => document.activeElement === e)) && (await asks.count()) === 0);
await log('120');
await asks.getByRole('button', { name: 'The dial passed its highest number and started over' }).click(); await wait(300);
await asks.getByRole('button', { name: 'Save', exact: true }).click(); await wait(900);
check('a dial that rolled over is saved', (await last()).includes('120 gallons'), await last());
await boss.getByRole('link', { name: 'House water' }).click(); await wait(1500);
let text = await words(boss);
check('its use is added up across the roll over', text.includes('170 gallons in 20 days, 8.5 a day') && text.includes('The dial started over'), text.slice(0, 500));
// ---- a late one, a corrected one, a new meter ----
await log('99,990', ago(10));
text = await words(boss);
check('a reading logged late fits in where its day falls', text.includes('130 gallons in 10 days, 13 a day') && text.includes('40 gallons in 10 days, 4 a day'), text.slice(0, 700));
await boss.locator(`[data-reading="${ago(10)}"]`).getByRole('button').click(); await wait();
await boss.getByRole('dialog').getByLabel('Reading (gallons)').fill('99980');
await boss.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(900);
check('a corrected reading is right on both sides', (await words(boss)).includes('140 gallons in 10 days') && (await words(boss)).includes('30 gallons in 10 days'));
await boss.locator(`[data-reading="${ago(10)}"]`).getByRole('button').click(); await wait();
await boss.getByRole('dialog').getByRole('button', { name: 'Remove' }).click(); await wait(900);
check('a removed one leaves the use over both weeks', (await words(boss)).includes('170 gallons in 20 days, 8.5 a day'));
await log('5');
await asks.getByRole('button', { name: 'It was read earlier that day' }).waitFor({ timeout: 2000 }).then(() => check('one from today that is lower still may be read earlier', false), () => check('one lower than any earlier day is not "earlier that day"', true));
await asks.getByRole('button', { name: 'The meter was replaced' }).click(); await wait(900);
text = await words(boss);
check('a new meter starts again and shows no use below zero', text.includes('New meter') && !/-\d/.test(text), text.slice(0, 400));
await boss.goto(`${base}/manual/meters`); await wait(1200);
// The number before was the wrong one: put it right and save both.
await api(boss, 'POST', '/api/meters', { kind: 'gas', name: 'Gas', unit: 'therm' });
const gas = (await api(boss, 'GET', '/api/meters')).json.find((m) => m.name === 'Gas').id;
await api(boss, 'POST', `/api/meters/${gas}/readings`, { value: 5120, day: ago(30) });
await boss.goto(`${base}/manual/meters/${gas}`); await wait(1200);
await boss.getByLabel('New reading for Gas').fill('540.5');
await boss.getByRole('button', { name: 'Save the reading for Gas' }).click(); await wait(800);
await asks.getByRole('button', { name: '5,120 is a typo' }).click(); await wait(300);
await asks.getByRole('textbox').fill('512');
await asks.getByRole('button', { name: 'Save both' }).click(); await wait(1200);
check('a typo in the earlier reading is fixed on the spot', (await words(boss)).includes('28.5 therms in 30 days, 0.95 a day'), (await words(boss)).slice(0, 500));

// ---- a year of readings, and a jump ----
const power = (await api(boss, 'POST', '/api/meters', { kind: 'power', name: 'Power', unit: 'kwh' })).json.id;
let kwh = 41200;
await api(boss, 'POST', `/api/meters/${power}/readings`, { value: kwh, day: ago(364) });
for (let week = 51; week >= 0; week--) { kwh += Math.round(7 * (week < 2 ? 43 : 21 + 6 * Math.cos((week / 52) * 4 * Math.PI) + (week % 3))); await api(boss, 'POST', `/api/meters/${power}/readings`, { value: kwh, day: ago(week * 7) }); }
const water = (await api(boss, 'POST', '/api/meters', { kind: 'water', name: 'Garden water', unit: 'gal' })).json.id;
let gal = 1000;
for (const [n, use] of [[95, 0], [65, 180], [36, 175], [25, 190], [14, 186], [7, 330], [0, 322]]) { gal += use * ({ 65: 30, 36: 29, 25: 11, 14: 11, 7: 7, 0: 7 }[n] ?? 0); await api(boss, 'POST', `/api/meters/${water}/readings`, { value: gal, day: ago(n) }); }
await boss.goto(`${base}/`); await wait(2000);
const line = boss.locator(`[data-line="meter-${water}"]`);
check('Home has one quiet line for the jump', /Garden water/.test(await line.innerText().catch(() => '')) && /about 326 gallons a day since .*, usually 18\d/.test(await line.innerText().catch(() => '')), await line.innerText().catch(() => 'no line'));
await line.scrollIntoViewIfNeeded().catch(() => {});
await boss.screenshot({ path: `${shots}/meters-home.png` });
await line.getByRole('link').click(); await wait(1500);
check('the line opens the meter', new URL(boss.url()).pathname === `/manual/meters/${water}`);
text = await words(boss, '[data-meter-jump]');
check('the jump says how much now, how much is usual, and since when', /About 326 gallons a day since \w+ \d+\. Usual is about 18\d\. A steady jump can be a leak worth checking\./.test(text), text);
await boss.screenshot({ path: `${shots}/meters-water.png`, fullPage: true });
await boss.getByRole('button', { name: 'Seen it: Garden water' }).click(); await wait(900);
check('seen, it leaves the page', (await boss.locator('[data-meter-jump]').count()) === 0);
await boss.goto(`${base}/`); await wait(1800);
check('and it leaves Home', (await line.count()) === 0);

// ---- the chart ----
await boss.goto(`${base}/manual/meters/${power}`); await wait(1500);
const chart = boss.locator('[data-meter-chart] svg');
check('the chart says what it shows and its unit', /Power: use a day from .* to .*, lately 43 kWh/.test(await chart.getAttribute('aria-label')), await chart.getAttribute('aria-label'));
const box = await chart.boundingBox();
check('the chart fits a phone', box.x >= 0 && box.x + box.width <= 375, JSON.stringify(box));
await chart.focus(); await boss.keyboard.press('ArrowLeft'); await wait(200);
check('arrow keys read out one stretch at a time', /43 kWh a day/.test(await boss.locator('[data-meter-chart] [role=status]').innerText()));
await boss.screenshot({ path: `${shots}/meters-chart-tip.png` });
await boss.keyboard.press('Escape');
await boss.getByText('The same numbers as a list').click(); await wait(300);
const uses = await boss.locator('[data-meter-uses] li').count();
check('the same numbers are a list, one line for each step', uses > 20 && uses === (await chart.locator('rect').count()), String(uses));
await boss.getByText('The same numbers as a list').click(); await wait(200);
check('every control is tall enough', (await short(boss, '[data-meter-page]')).length === 0, (await short(boss, '[data-meter-page]')).join(', '));
check('the page fits a phone', (await sideways(boss)) <= 0, String(await sideways(boss)));
await boss.screenshot({ path: `${shots}/meters-power-light.png`, fullPage: true });
const dress = (theme, dark) => boss.evaluate(([th, d]) => { if (th) document.documentElement.dataset.theme = th; else delete document.documentElement.dataset.theme; document.documentElement.classList.toggle('dark', d); }, [theme, dark]);
await dress('', true); await wait(300);
await boss.screenshot({ path: `${shots}/meters-power-dark.png`, fullPage: true });
for (const [theme, dark] of [['cyber', true], ['term', true], ['azalea', false], ['school', false], ['cute', false], ['ship', true]]) {
  await dress(theme, dark); await wait(400);
  check(`it fits in the ${theme} theme`, (await sideways(boss)) <= 0, String(await sideways(boss)));
  await boss.screenshot({ path: `${shots}/meters-theme-${theme}.png` });
}
await dress('', false);
await boss.goto(`${base}/manual/meters`); await wait(1500);
check('the list fits a phone, with tall controls', (await sideways(boss)) <= 0 && (await short(boss, '[data-meters]')).length === 0, (await short(boss, '[data-meters]')).join(', '));
await boss.screenshot({ path: `${shots}/meters-list.png`, fullPage: true });
await boss.setViewportSize({ width: 1280, height: 900 }); await boss.goto(`${base}/manual/meters/${power}`); await wait(1500);
await boss.screenshot({ path: `${shots}/meters-wide.png` });
await boss.setViewportSize({ width: 375, height: 812 }); await wait(500);
check('it redraws when the screen narrows', (await sideways(boss)) <= 0, String(await sideways(boss)));

// ---- in Spanish ----
await api(boss, 'POST', `/api/meters/${power}/readings`, { value: kwh, day: ago(0) });
await boss.evaluate(() => window.localStorage.setItem('lifeis.language', 'es'));
await boss.goto(`${base}/`); await wait(2000);
text = (await boss.locator(`[data-line="meter-${power}"]`).innerText().catch(() => '')).replace(/\s+/g, ' ');
check('the line on Home is in Spanish', /unos 43 kWh al día desde el .*, normalmente 2\d/.test(text), text);
await boss.goto(`${base}/manual/meters/${water}`); await wait(1500);
text = await words(boss);
check('so is the meter page, with its unit', text.includes('galones') && text.includes('Última lectura') && !/gallons|a day/.test(text), text.slice(0, 400));
await boss.screenshot({ path: `${shots}/meters-spanish.png`, fullPage: true });
await boss.evaluate(() => window.localStorage.setItem('lifeis.language', 'en'));
await boss.goto(`${base}/manual/meters/${power}`); await wait(1500);

// ---- removed, and brought back from the trash ----
await boss.getByRole('button', { name: 'Change Power' }).click(); await wait();
await boss.getByRole('dialog').getByRole('button', { name: 'Delete' }).click(); await wait(1200);
check('a deleted meter is gone', new URL(boss.url()).pathname === '/manual/meters' && (await boss.locator('[data-meter="Power"]').count()) === 0);
const gone = (await api(boss, 'GET', '/api/trash')).json.find((x) => x.label === 'Power');
await api(boss, 'POST', `/api/trash/${gone.id}/back`);
check('and comes back whole', (await api(boss, 'GET', `/api/meters/${power}`)).json.reading_count === 53);

// ---- a kid ----
const child = (await api(boss, 'POST', '/api/things/upkeep/members', { name: 'Hank' })).json.find((m) => m.name === 'Hank');
await api(boss, 'POST', '/api/household/signins', { kind: 'kid', child: child.id, username: 'hank', password: PASS });
const kid = await (await phone()).newPage(); watch(kid, 'kid');
await signIn(kid, 'hank');
await kid.goto(`${base}/manual/meters`); await wait(1500);
check('a kid does not see the meters', !(await words(kid, 'body')).includes('Garden water') && (await api(kid, 'GET', '/api/meters')).status === 403);
await browser.close();
