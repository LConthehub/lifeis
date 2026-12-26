// The owner's manual of a thing, against a stand-in for the Internet Archive: what the button says while the switch is
// off, turning it on, results, nothing found, the service down, picking one, changing and removing it, and the
// stand-in's own log to confirm that only the words in the box were sent. At phone width, in light and dark.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const stand = 'http://127.0.0.1:8112';
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
const bad = [];
const outside = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && !/manual\/find/.test(r.url())) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) outside.push(r.url()); });
page.on('dialog', (d) => d.accept());
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const flat = (s) => s.replace(/\s+/g, ' ');
const log = async () => (await fetch(`${stand}/log`)).json();

await page.goto(base + '/');
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click();
await wait(1200);
{ const skip = page.getByRole('dialog').getByRole('button', { name: 'Skip, show me everything' }); if (await skip.isVisible().catch(() => false)) { await skip.click(); await wait(900); } }

const ids = await page.evaluate(async () => {
  const send = (method, url, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const kinds = await send('POST', '/api/things/kinds', { name: 'Appliances', fields: [{ name: 'Brand', type: 'text' }] });
  const kind = kinds.find((k) => k.name === 'Appliances');
  const guns = (await send('POST', '/api/things/kinds', { name: 'Firearms' })).find((k) => k.name === 'Firearms');
  const thing = (name, more) => send('POST', '/api/things/items', { kind_id: kind.id, name, ...more }).then((t) => t.id);
  return {
    washer: await thing("Grandma's washer", { note: 'Lid is scratched', values: { [kind.fields[0].id]: 'Whirlpool' }, records: { model: 'WTW5000DW', serial: 'SN-77120', bought_at: 'Hillside Appliance', price_cents: 64900 } }),
    lamp: await thing('Lamp', {}),
    gun: await thing('Rifle', { kind_id: guns.id, records: { model: 'M77' } }),
  };
});
const box = page.locator('[data-owners-manual]');
const open = async (id) => { await page.goto(`${base}/things/${id}`); await wait(1300); };
const fits = async (what) => {
  say(`${what} fits 375px`, await page.evaluate(() => document.documentElement.scrollWidth <= 375));
  const short = (await box.locator('button, a[href], input').evaluateAll((els) => els.filter((e) => e.offsetParent && !e.closest('p')).map((e) => [e.innerText || e.tagName, e.getBoundingClientRect().height]))).filter(([, h]) => h < 43.5);
  say(`${what}: controls are at least 44px tall ${JSON.stringify(short)}`, short.length === 0);
};
const both = async (name) => {
  await box.scrollIntoViewIfNeeded();
  for (const mode of ['light', 'dark']) { await page.emulateMedia({ colorScheme: mode }); await wait(250); await box.screenshot({ path: `${shots}/manual-lookup-${name}-${mode}.png` }); }
  await page.emulateMedia({ colorScheme: 'light' });
};

// ---- Where it is offered
await open(ids.gun);
say('a gun has no owner\'s manual to find', (await box.count()) === 0 && (await page.locator('main').innerText()).includes('Rifle'));
await open(ids.lamp);
say('a thing with no model has none either', (await box.count()) === 0);

// ---- Off
await open(ids.washer);
await box.getByRole('button', { name: 'Find the manual' }).click(); await wait();
let t = flat(await box.innerText());
say('off: it says what would be sent and to whom, and that nothing is sent yet: ' + t.slice(0, 160),
  /Internet Archive/.test(t) && /nothing is sent until you turn it on/.test(t) && /archive\.org/.test(t) && /make and model/.test(t) && /Nothing else about the thing is sent/.test(t));
say('off: there is no box to search from', (await box.locator('input').count()) === 0);
say('off: nothing was sent', (await log()).length === 0);
await fits('off'); await both('off');
await box.getByRole('link', { name: 'Go to the switch' }).click(); await wait(1500);
const row = page.locator('[data-service-row]').filter({ hasText: "Owner's manual lookups" });
t = flat(await row.innerText());
say('the link opens the switch in Settings, off, with what is sent: ' + t.slice(0, 120), /Off/.test(t) && /archive\.org/.test(t) && await row.getByLabel("Turn on owner's manual lookups").isVisible());
await row.getByLabel("Turn on owner's manual lookups").click(); await wait(900);
say('turned on', /On/.test(flat(await row.innerText())) && await row.getByLabel("Turn on owner's manual lookups").isChecked());
say('Settings fits 375px', await page.evaluate(() => document.documentElement.scrollWidth <= 375));
await row.scrollIntoViewIfNeeded(); await row.screenshot({ path: `${shots}/manual-lookup-settings.png` });

// ---- On: the words are there to see and change, and go only on Search
await open(ids.washer);
await box.getByRole('button', { name: 'Find the manual' }).click(); await wait();
const words = box.getByLabel('Make and model');
say('the box starts as the make and model', (await words.inputValue()) === 'Whirlpool WTW5000DW');
say('on: still nothing sent before Search', (await log()).length === 0);
await fits('on'); await both('on');
await box.getByRole('button', { name: 'Search' }).click(); await wait(900);
t = flat(await box.innerText());
say('results say they may not be the exact model', /These may not be your exact model/.test(t));
say('three manuals to choose from, the unsafe one left out', (await box.getByRole('list', { name: 'Manuals found' }).getByRole('listitem').count()) === 3 && !/not safe to link/.test(t));
say('details to tell them apart', /Whirlpool · 2014 · English · 40 scanned pages/.test(t) && /Whirlpool Corporation · 2013 · English/.test(t));
say('it says there are more', /The first 3 of 31/.test(t));
const links = await box.getByRole('link', { name: /Look at it on archive.org/ }).evaluateAll((els) => els.map((e) => [e.href, e.target, e.rel]));
say('every link opens the Archive\'s own site in a new tab', links.length === 3 && links.every(([h, w, r]) => h.startsWith('https://archive.org/details/') && w === '_blank' && r === 'noopener noreferrer'));
await fits('results'); await both('results');

// ---- Nothing found, and the service down
await words.fill('Nothing X1'); await box.getByRole('button', { name: 'Search' }).click(); await wait(900);
say('nothing found: what to try next', /Nothing found\. Try only the model number/.test(flat(await box.innerText())));
await both('nothing');
await words.fill('Down X1'); await box.getByRole('button', { name: 'Search' }).click(); await wait(900);
say('down: said plainly, with nothing listed', (await box.getByRole('alert').innerText()) === "The Internet Archive couldn't answer just now. Try again in a little while." && (await box.locator('[data-manual-found]').count()) === 0);
await fits('down'); await both('down');
await words.fill('Page X1'); await box.getByRole('button', { name: 'Search' }).click(); await wait(900);
say('an answer that is not data: said plainly', /answer couldn't be read/.test(await box.getByRole('alert').innerText()));

// ---- Pick, change, remove
await words.fill('Whirlpool WTW5000DW'); await box.getByRole('button', { name: 'Search' }).click(); await wait(900);
await box.getByRole('button', { name: /Keep this one\s*: Whirlpool WTW5000DW/ }).click(); await wait(900);
await open(ids.washer);
const kept = box.locator('[data-kept-manual]');
say('the one picked is there next time, and says where it opens', (await kept.getByRole('link').getAttribute('href')) === 'https://archive.org/details/manual_WTW5000DW_use_and_care' && /Opens archive\.org/.test(await kept.innerText()));
await fits('kept'); await both('kept');
await page.locator('section', { has: box }).last().screenshot({ path: `${shots}/manual-lookup-records.png` });
await box.getByRole('button', { name: 'Find another' }).click(); await wait();
await box.getByRole('button', { name: 'Search' }).click(); await wait(900);
await box.getByRole('button', { name: /Keep this one\s*: Top Load/ }).click(); await wait(900);
say('another takes its place', (await kept.getByRole('link').getAttribute('href')) === 'https://archive.org/details/top_load_washer_parts' && (await kept.count()) === 1);
await box.getByRole('button', { name: "Remove the owner's manual" }).click(); await wait(900);
say('removed: back to Find the manual', (await kept.count()) === 0 && await box.getByRole('button', { name: 'Find the manual' }).isVisible());

// ---- The places that list what is sent
for (const [name, address] of [['What Life Is sends', '/what-this-app-sends'], ['The Privacy checkup', '/privacy-check']]) {
  await page.goto(base + address); await wait(1800);
  const body = flat(await page.locator('body').innerText());
  say(`${name} lists it, with what is sent`, /Owner's manual lookups/.test(body) && /sent to the Internet Archive \(archive\.org\)/.test(body));
}

// ---- What the stand-in saw
const seen = await log();
const all = decodeURIComponent(JSON.stringify(seen)).replace(/\+/g, ' ');
say(`${seen.length} searches, one for each tap`, seen.length === 6 && seen.every((s) => s.method === 'GET' && s.url.startsWith('/advancedsearch.php?')));
say('the words, and nothing else about the thing', all.includes('"Whirlpool" AND "WTW5000DW"') && !/Grandma|scratched|SN-77120|Hillside|649|trial|Appliances/i.test(all));
say('no cookie, no address of where it came from, and an app that says its name', seen.every((s) => !s.headers.cookie && !s.headers.referer && !s.headers.authorization && /^LifeIs\//.test(s.headers['user-agent'])));
say('the page itself asked nobody outside', outside.length === 0);
for (const line of bad) say(line, false);
await browser.close();
