// What the phone app looks up when it keeps its own data (dist-device): books and groceries only. A film, album or game
// is typed, and no address of MusicBrainz or UPCitemdb is ever asked (see frontend/src/device/answer.js).
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
const page = await context.newPage();
const outside = [];
// The stand-in for the phone's way out: it writes down each address and answers with one book.
await context.exposeFunction('noteOutside', (url) => { outside.push(url); });
await context.addInitScript(() => {
  window.lifeisTryOutside = async (url) => {
    window.noteOutside(url);
    const found = { 'ISBN:9780441172719': { title: 'Dune', authors: [{ name: 'Frank Herbert' }] } };
    return { status: 200, type: 'application/json', header: () => null, json: async () => found, bytes: async () => new Uint8Array() };
  };
});
page.on('pageerror', (e) => check('no page errors', false, e.message));
page.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) outside.push(r.url()); });
const wait = (ms = 700) => page.waitForTimeout(ms);
const text = () => page.locator('main').innerText();
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= 375);

await page.goto(base + '/'); await wait(1500);
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
const first = page.getByRole('dialog');
await first.waitFor({ timeout: 6000 }).catch(() => {});
if (await first.isVisible().catch(() => false)) {
  const all = first.getByRole('button', { name: 'Choose everything myself' });
  for (let i = 0; i < 3 && !(await all.isVisible().catch(() => false)); i += 1) { await first.getByRole('button', { name: 'Next', exact: true }).click(); await wait(800); }
  await all.click(); await wait(800);
  await first.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
}

await page.goto(base + '/settings/connections#lookups'); await wait(1800);
const settings = await text();
check('Settings offers grocery and book lookups', /Grocery lookups/.test(settings) && /Book lookups/.test(settings), settings);
check('and not film, music and game lookups', !/Film, music and game|MusicBrainz|UPCitemdb/.test(settings));
check('Settings fits the phone', await fits());
await page.screenshot({ path: `${shots}/lookups-phone-settings.png` });

for (const [name, address] of [['What Life Is sends', '/what-this-app-sends'], ['The Privacy checkup', '/privacy-check']]) {
  await page.goto(base + address); await wait(1800);
  const words = await page.locator('body').innerText();
  check(`${name} lists book lookups, not film, music and game ones`, /Book lookups/.test(words) && !/Film, music and game|MusicBrainz/.test(words), `${page.url()} ${words}`);
}

const scan = async (code) => {
  await page.goto(base + '/media'); await wait(1200);
  await page.getByRole('button', { name: 'Scan a barcode' }).click(); await wait(600);
  const box = page.getByRole('dialog');
  await box.getByLabel('Or type the number under the bars').fill(code);
  await box.getByRole('button', { name: 'Find' }).click(); await wait(1500);
  return box;
};
let box = await scan('634904052126');
check('a record is not looked up: it offers to add it, keeping the barcode', await box.getByRole('button', { name: 'Add it, keeping the barcode' }).isVisible() && (await box.getByRole('button', { name: 'Turn that on and look it up' }).count()) === 0, await box.innerText());
await page.screenshot({ path: `${shots}/lookups-phone-record.png` });
box = await scan('9780441172719');
check('a book still offers Open Library', /Open Library/.test(await box.innerText()) && await box.getByRole('button', { name: 'Turn that on and look it up' }).isVisible(), await box.innerText());
await box.getByRole('button', { name: 'Turn that on and look it up' }).click(); await wait(1500);
check('and looks it up', /Dune/.test(await box.innerText()) && outside.some((url) => url.startsWith('https://openlibrary.org/')), await box.innerText());
// Off again, so that filling a place has it to offer.
await page.goto(base + '/settings/connections#lookups'); await wait(1800);
await page.getByLabel('Turn on book lookups').uncheck(); await wait(700);

// Filling a place: the offer names books only, and turning it on works.
await page.goto(base + '/things/places'); await wait(1200);
await page.getByRole('button', { name: /New place|Add a place|\+ New/ }).first().click(); await wait(500);
await page.getByLabel(/^Name|What it is called|Called/).first().fill('Shelf');
await page.getByRole('button', { name: /^(Save|Add|Add it)$/ }).last().click(); await wait(1200);
await page.getByRole('link', { name: /Shelf/ }).first().click(); await wait(1200);
await page.goto(`${base}/things/places/${page.url().match(/places\/(\d+)/)?.[1]}/fill`); await wait(1500);
const offer = await text();
check('filling a place offers book look-ups only', /scanned books fill themselves in/.test(offer) && /to Open Library\./.test(offer) && !/MusicBrainz|films/.test(offer), offer);
check('and it fits the phone', await fits());
await page.screenshot({ path: `${shots}/lookups-phone-fill.png` });
await page.getByRole('button', { name: 'Turn look-ups on' }).click(); await wait(900);
check('turning it on works, and the offer goes', !/Turn look-ups on/.test(await text()), await text());

check('nothing was asked of MusicBrainz or UPCitemdb', !outside.some((url) => /musicbrainz|upcitemdb/.test(url)), outside.join(' '));
await browser.close();
