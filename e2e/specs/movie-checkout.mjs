// Checking a movie out to someone in the house: pick a person, one tap back on the shelf, the Checked out list grouped
// by person, and the offer after scanning a copy's barcode. At phone width (375px), with pictures.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const sideways = async () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
const small = async (scope) => {
  const out = [];
  for (const el of await scope.locator('button, a[href], input').all()) {
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    if (box && box.height < 43.5) out.push((await el.innerText().catch(() => '')).slice(0, 30) || 'input');
  }
  return out;
};

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const ids = await page.evaluate(async () => {
  const send = async (method, path, body) => (await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  await send('POST', '/api/things/upkeep/members', { name: 'Sam' });
  await send('POST', '/api/things/upkeep/members', { name: 'Mia' });
  const moana = await send('POST', '/api/media', { type: 'film', title: 'Moana', year: 2016, copy: { format: 'DVD', barcode: '786936840115' } });
  const up = await send('POST', '/api/media', { type: 'film', title: 'Up', year: 2009, copy: { format: 'Blu-ray' } });
  const cars = await send('POST', '/api/media', { type: 'film', title: 'Cars', year: 2006, copy: { format: 'DVD' } });
  return { moana: moana.id, up: up.id, cars: cars.id, moanaCopy: moana.copies[0].id, upCopy: up.copies[0].id, carsCopy: cars.copies[0].id };
});

// ---- Picking a person on the title page ----
await page.goto(base + `/media/${ids.moana}`); await wait(900);
const copies = page.locator('section').filter({ hasText: 'Your copies' });
await copies.getByRole('button', { name: 'Check out', exact: true }).click(); await wait(600);
const dialog = page.getByRole('dialog');
let t = await dialog.innerText();
say('it asks who is taking it, with the household and a box for someone else: ' + t.replace(/\n/g, ' ').slice(0, 100), /Who is taking Moana/.test(t) && /Sam/.test(t) && /Mia/.test(t) && /Someone else/.test(t));
say('every control in the picker is tall enough: ' + (await small(dialog)).join(','), (await small(dialog)).length === 0);
await page.screenshot({ path: `${shots}/movie-pick-person.png` });
await dialog.getByRole('button', { name: 'Sam', exact: true }).click(); await wait(800);
t = await copies.innerText();
say('one tap on Sam checks it out: ' + t.replace(/\n/g, ' ').slice(0, 100), /with Sam since/.test(t) && /Back on the shelf/.test(t));

// A name for someone outside the house.
await page.goto(base + `/media/${ids.up}`); await wait(800);
await copies.getByRole('button', { name: 'Check out', exact: true }).click(); await wait(500);
await dialog.getByLabel('Someone else').fill('Aunt Joan');
await dialog.getByRole('button', { name: 'Check out', exact: true }).click(); await wait(800);
say('a typed name works too', /with Aunt Joan since/.test(await copies.innerText()));
await page.goto(base + `/media/${ids.cars}`); await wait(800);
await copies.getByRole('button', { name: 'Check out', exact: true }).click(); await wait(500);
await dialog.getByRole('button', { name: 'Sam', exact: true }).click(); await wait(800);

// ---- The Checked out list ----
await page.goto(base + '/media'); await wait(900);
await page.getByRole('button', { name: 'Checked out' }).click(); await wait(800);
const list = page.locator('[data-checked-out-list]');
t = await list.innerText();
say('the list is grouped by person: ' + t.replace(/\n/g, ' ').slice(0, 160),
  /Aunt Joan \(1\)/.test(t) && /Sam \(2\)/.test(t) && t.indexOf('Sam') > t.indexOf('Aunt Joan') && /Moana/.test(t) && /Cars/.test(t) && /Up/.test(t));
say('no sideways scroll, and every control tall enough: ' + (await small(list)).join(','), !(await sideways()) && (await small(list)).length === 0);
await page.screenshot({ path: `${shots}/movie-checked-out-list.png`, fullPage: true });
await list.getByRole('button', { name: 'Back on the shelf' }).first().click(); await wait(800);
t = await list.innerText();
say('one tap puts one back on the shelf: ' + t.replace(/\n/g, ' ').slice(0, 120), !/Aunt Joan/.test(t) && /Sam \(2\)/.test(t));

// ---- Scanning a copy's barcode ----
await page.goto(base + '/media'); await wait(800);
await page.getByRole('button', { name: 'Scan a barcode' }).click(); await wait(600);
const scan = page.getByRole('dialog');
await scan.getByLabel('Or type the number under the bars').fill('786936840115');
await scan.getByRole('button', { name: 'Find' }).click(); await wait(1500);
t = await scan.innerText();
say('a scan of a copy that is out offers to put it back: ' + t.replace(/\n/g, ' ').slice(0, 120), /Moana/.test(t) && /With Sam/.test(t) && await scan.getByRole('button', { name: 'Back on the shelf' }).isVisible());
await page.screenshot({ path: `${shots}/movie-scan-offer.png` });
await scan.getByRole('button', { name: 'Back on the shelf' }).click(); await wait(800);
t = await scan.innerText();
say('it is back on the shelf, and now offers Check out to: ' + t.replace(/\n/g, ' ').slice(0, 120), /On the shelf/.test(t) && await scan.getByRole('button', { name: 'Check out to…' }).isVisible());
await scan.getByRole('button', { name: 'Check out to…' }).click(); await wait(600);
await scan.getByRole('button', { name: 'Mia', exact: true }).click(); await wait(900);
t = await scan.innerText();
say('and Check out to Mia works from the scan: ' + t.replace(/\n/g, ' ').slice(0, 120), /With Mia/.test(t));
await page.keyboard.press('Escape'); await wait(300);

// ---- Search and the home page still say who has it ----
await page.goto(base + '/media'); await wait(900);
t = await page.locator('main').innerText();
say('the collection shows who has each one', /with Mia/.test(t) && /with Sam/.test(t));

console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
await browser.close();
