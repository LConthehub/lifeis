// What the phone app looks up when it keeps its own data (dist-device): books and groceries only. A film, album or game
// is typed, a thing's owner's manual is not looked for (a link kept before still shows), and no address of MusicBrainz,
// UPCitemdb or the Internet Archive is ever asked (see frontend/src/device/answer.js).
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
import * as core from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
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
check("nor owner's manual lookups", !/Owner's manual|Internet Archive/.test(settings));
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

// Owner's manuals: a backup from a hosted Life Is, with the switch on and a link kept, is brought back on a new phone.
// Nothing can be looked for there; the link still shows, opens on archive.org and can be taken off.
const PASS = 'a passphrase for trying it 8112';
const made = await (async () => {
  const db = memoryDb();
  await core.migrate(db);
  const me = (await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('me', 'none', 1, 1, '2046-03-05T09:00:00+00:00')")).lastId;
  await core.life(db, me).saveProfile(['eating', 'keeping', 'enjoying']);
  const hosted = core.inventory(db, me, () => new Date());
  const kind = (await hosted.createKind({ name: 'Appliances' })).find((k) => k.name === 'Appliances').id;
  const thing = async (name, model) => (await hosted.createItem({ kind_id: kind, name, records: { model } })).id;
  const [washer, oven] = [await thing('Washer', 'Whirlpool WTW5000DW'), await thing('Oven', 'Bosch HBL8453')];
  await core.lookups(db, me, () => new Date(), async () => { throw new Error('nothing is asked here'); }).setManuals(true);
  await core.thingManual(db, me).keep(washer, { id: 'whirlpool_wtw5000dw', title: 'Whirlpool WTW5000DW Use and Care' });
  return { washer, oven, file: Buffer.from(await core.makeBackup(db, PASS, () => new Date())) };
})();
const next = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
await next.exposeFunction('noteOutside', (url) => { outside.push(url); });
await next.addInitScript(() => { window.lifeisTryOutside = async (url) => { window.noteOutside(url); throw new Error('not reached'); }; });
next.on('pageerror', (e) => check('no page errors on the second phone', false, e.message));
next.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) outside.push(r.url()); });
next.on('dialog', (d) => d.accept());
await next.goto(base + '/'); await next.waitForTimeout(1500);
await next.getByRole('button', { name: 'I have a backup' }).click(); await next.waitForTimeout(500);
await next.getByLabel('The backup file').setInputFiles({ name: 'hosted.lifeis', mimeType: 'application/octet-stream', buffer: made.file });
await next.getByLabel('Its passphrase').fill(PASS);
await next.getByRole('button', { name: /^Bring it back/ }).click(); await next.waitForTimeout(6000);
const manual = next.locator('[data-owners-manual]');
await next.goto(`${base}/things/${made.oven}`); await next.waitForTimeout(2500);
check('a thing with a model has no Find the manual', /HBL8453/.test(await next.locator('main').innerText()) && (await manual.count()) === 0, await next.locator('main').innerText());
await next.goto(`${base}/things/${made.washer}`); await next.waitForTimeout(2500);
check('a manual kept before still shows, and opens on archive.org', (await manual.locator('[data-kept-manual] a').getAttribute('href')) === 'https://archive.org/details/whirlpool_wtw5000dw');
check('with Remove, and no way to look for another', await manual.getByRole('button', { name: "Remove the owner's manual" }).isVisible() && (await manual.getByRole('button').count()) === 1, await manual.innerText());
check('and it fits the phone', await next.evaluate(() => document.documentElement.scrollWidth <= 375));
await manual.scrollIntoViewIfNeeded(); await next.screenshot({ path: `${shots}/lookups-phone-manual.png` });
await manual.getByRole('button', { name: "Remove the owner's manual" }).click(); await next.waitForTimeout(1000);
check('removed, nothing is left there', (await manual.count()) === 0);
await next.goto(base + '/settings/connections#manual-lookup'); await next.waitForTimeout(1800);
const there = await next.locator('main').innerText();
check('Settings has no switch for it, though the backup had it on', /Book lookups/.test(there) && !/Owner's manual/.test(there), there);
await next.goto(base + '/settings'); await next.waitForTimeout(1500);
await next.getByRole('searchbox').first().fill("owner's manual"); await next.waitForTimeout(700);
check('and searching Settings does not find it', !/Owner's manual lookups/.test(await next.locator('main').innerText()), await next.locator('main').innerText());
for (const [name, address] of [['What Life Is sends', '/what-this-app-sends'], ['The Privacy checkup', '/privacy-check']]) {
  await next.goto(base + address); await next.waitForTimeout(1800);
  const words = await next.locator('body').innerText();
  check(`${name} does not list owner's manuals`, /Book lookups/.test(words) && !/Owner's manual|Internet Archive/.test(words), words);
}
check('nothing was asked of archive.org', !outside.some((url) => /archive\.org/.test(url)), outside.join(' '));

// The phone app signed in to a hosted Life Is has both, because the hosted one does the looking.
await fetch(`${base}/api/auth/setup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'trial', password: 'trial-only-password-8021' }) });
const linked = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
await linked.goto(base + '/'); await linked.waitForTimeout(1500);
await linked.getByRole('button', { name: 'I host my own Life Is' }).click(); await linked.waitForTimeout(500);
await linked.getByLabel('The address of your Life Is').fill(base);
await linked.getByRole('button', { name: 'Connect' }).click(); await linked.waitForTimeout(2500);
await linked.getByRole('textbox').first().fill('trial');
await linked.locator('input[type=password]').fill('trial-only-password-8021');
await linked.getByRole('button', { name: 'Sign in' }).click(); await linked.waitForTimeout(2500);
await linked.goto(base + '/settings/connections#manual-lookup'); await linked.waitForTimeout(2500);
const both = await linked.locator('body').innerText();
check('signed in to a hosted Life Is, the app offers film lookups and owner\'s manuals', /Film, music and game lookups/.test(both) && await linked.getByLabel("Turn on owner's manual lookups").isVisible(), both);

check('nothing was asked of MusicBrainz or UPCitemdb', !outside.some((url) => /musicbrainz|upcitemdb/.test(url)), outside.join(' '));
await browser.close();
