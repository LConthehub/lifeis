// API keys in Settings > Connections: one is made for groceries (read) and jottings (read and change), shown once, used
// by a script with no cookie, refused where it may not go, turned off, and deleted. At phone width (375px), with pictures.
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
const card = page.locator('[data-api-keys]');
const shot = async (name) => { await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: `${shots}/apikeys-${name}-375.png` }); };
/** A script somewhere else: Node's own fetch, with the key and no cookie. */
const script = async (key, method, address, body) => {
  const r = await fetch(base + address, { method, headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, text };
};
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label'))); } }
  return small;
};

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

await page.goto(base + '/settings/connections#api-keys'); await wait(1500);
let t = await card.innerText();
say('it starts with none, off until one is made', /You have no API keys\./.test(t) && /Off until you make a key\./.test(t));
say('it says who can use a key, on the screen', /Anyone with a key can do what it allows, as you\./.test(t));
await shot('empty');

// ---------- Make one ----------
await card.getByRole('button', { name: 'Make an API key' }).click(); await wait(300);
await card.getByLabel('What is it for? (a name)').fill('Kitchen script');
await card.getByLabel('Grocery list and shopping').selectOption('read');
await card.getByLabel('Jottings').selectOption('change');
t = await card.locator('[data-new-api-key-reaches]').innerText();
say('before it is made, it says what anyone with it can do: ' + JSON.stringify(t), /anyone with this key reads and changes jottings, and reads grocery list and shopping\./.test(t));
await card.getByLabel('Your password, to make it').fill('trial-only-password-8021');
await shot('making');
say('each "What it may reach" box stays inside the form on a phone', await card.locator('form[aria-label="Make an API key"]').evaluate((form) => {
  const edge = form.getBoundingClientRect().right;
  return [...form.querySelectorAll('fieldset select')].every((s) => s.getBoundingClientRect().right <= edge);
}));
await card.getByRole('button', { name: 'Make the key' }).click(); await wait(1000);
t = await card.locator('[data-new-api-key]').innerText();
const key = t.match(/lip_[A-Za-z0-9_-]{43}/)?.[0];
say('the key is shown once, to copy', Boolean(key) && /This is the only time Life Is shows it\./.test(t));
await shot('shown');
await card.getByRole('button', { name: "I've copied it" }).click(); await wait(300);
t = await card.locator('[data-api-key]').first().innerText();
say('then it is listed by its last four letters, never in full', t.includes(key.slice(-4)) && !(await card.innerText()).includes(key) && /Reads and changes jottings\. Reads grocery list and shopping\./.test(t));

// ---------- A script uses it ----------
let r = await script(key, 'GET', '/api/kitchen/grocery');
say('a script reads the grocery list with it: ' + r.status, r.status === 200);
r = await script(key, 'POST', '/api/kitchen/grocery', { label: 'Eggs' });
say('but may not add to it: ' + r.text, r.status === 403 && /can only read/.test(r.text));
r = await script(key, 'POST', '/api/jottings', { text: 'From my script' });
say('it adds a jotting: ' + r.status, r.status === 201);
r = await script(key, 'GET', '/api/money/budget');
say('money is never reached: ' + r.text, r.status === 403);

// ---------- Change, off, delete ----------
await page.goto(base + '/'); await wait(400);
await page.goto(base + '/settings/connections#api-keys'); await wait(1500);
say('it shows when it was last used', /Last used/.test(await card.locator('[data-api-key]').first().innerText()));
await card.getByRole('button', { name: 'Turn off Kitchen script' }).click(); await wait(800);
r = await script(key, 'GET', '/api/kitchen/grocery');
say('turned off, it stops at once: ' + r.status, r.status === 401);
await card.getByRole('button', { name: 'Change what Kitchen script may reach' }).click(); await wait(300);
await card.locator('[data-api-key]').first().getByLabel('Jottings').selectOption('');
await card.getByRole('button', { name: 'Save' }).click(); await wait(800);
say('what it reaches can be changed', /^Reads grocery list and shopping\.$/.test((await card.locator('[data-api-key-reaches]').first().innerText()).trim()));
await shot('listed');
await card.getByRole('button', { name: 'Delete Kitchen script' }).click(); await wait(300);
say('deleting asks first', /Delete "Kitchen script"\? It stops working at once\./.test(await card.innerText()));
await card.getByRole('button', { name: 'Yes, delete it' }).click(); await wait(1000);
say('then it is gone', /You have no API keys\./.test(await card.innerText()));

// ---------- A key that acts as a kid ----------
const asAdult = async (method, address, body) => { const r = await page.request.fetch(base + address, { method, data: body }); return { status: r.status(), json: await r.json().catch(() => null) }; };
const kids = (await asAdult('POST', '/api/things/upkeep/members', { name: 'Charlie' })).json;
const charlie = kids.find((m) => m.name === 'Charlie');
say('a child is in the household', Boolean(charlie));
say('Charlie gets a kid sign-in', (await asAdult('POST', '/api/household/signins', { kind: 'kid', username: 'charlie-keys', password: 'kid-only-password-4417', child: charlie.id })).status === 201);
await asAdult('POST', '/api/media', { type: 'film', title: 'Family Picnic Film', copy: { format: 'DVD' } });
await asAdult('POST', '/api/media', { type: 'film', title: 'Late Night Grown-ups Film', grown_ups: true, copy: { format: 'DVD' } });
await page.goto(base + '/'); await wait(400);
await page.goto(base + '/settings/connections#api-keys'); await wait(1500);
const kidShot = async (name) => { await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: `${shots}/kidkeys-${name}-375.png` }); };
await card.getByRole('button', { name: 'Make an API key' }).click(); await wait(300);
await card.getByLabel('For', { exact: true }).selectOption({ label: 'Charlie' }); await wait(200);
t = await card.innerText();
say('it says the key acts as Charlie and sees only what he can see', /This key acts as Charlie. It sees only what Charlie can see./.test(t));
say('only parts a kid may reach are offered', (await card.getByLabel('Media').count()) > 0 && (await card.getByLabel('Things and places').count()) === 0 && (await card.getByLabel('Jottings').count()) === 0 && (await card.getByLabel('Projects').count()) === 0);
await card.getByLabel('What is it for? (a name)').fill('Hall display');
await card.getByLabel('Media').selectOption('read');
await card.getByLabel('Your password, to make it').fill('trial-only-password-8021');
await kidShot('making');
await card.getByRole('button', { name: 'Make the key' }).click(); await wait(1000);
const kidKey = (await card.locator('[data-new-api-key]').innerText()).match(/lip_[A-Za-z0-9_-]{43}/)?.[0];
say('the kid key is shown once', Boolean(kidKey));
await card.getByRole('button', { name: "I've copied it" }).click(); await wait(300);
t = await card.locator('[data-api-key]').first().innerText();
say('the list marks it "For Charlie"', /For Charlie/.test(t) && /acts as Charlie/.test(t));
await kidShot('listed');
r = await script(kidKey, 'GET', '/api/media');
say('the kid key sees the family title and not the grown-ups one', r.status === 200 && r.text.includes('Family Picnic Film') && !r.text.includes('Grown-ups Film'));
r = await script(kidKey, 'GET', '/api/money/budget');
say('and no money', r.status === 403);
await card.getByRole('button', { name: 'Turn off Hall display' }).click(); await wait(800);
r = await script(kidKey, 'GET', '/api/media');
say('turned off, the kid key stops at once: ' + r.status, r.status === 401);
await card.getByRole('button', { name: 'Delete Hall display' }).click(); await wait(300);
await card.getByRole('button', { name: 'Yes, delete it' }).click(); await wait(1000);

say('Settings fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const small = await tooSmall([card.locator('button'), card.locator('input'), card.locator('select')]);
say('controls are at least 44px tall: ' + JSON.stringify(small), small.length === 0);
console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
await browser.close();
