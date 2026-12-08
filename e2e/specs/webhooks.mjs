// Webhooks in Settings > Connections: one is made to a stand-in receiver (e2e/fixtures/hooks.mjs), says what it sends before
// it is made, sends a test, hears a grocery line added (signed, with no name in it), shows what was sent, and is deleted.
// At phone width (375px), with pictures.
import { createHmac } from 'node:crypto';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
const outside = new Set();
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(base).origin && u.protocol.startsWith('http')) outside.add(u.host); });
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const seen = async () => (await fetch('http://127.0.0.1:8105/__seen')).json();
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label'))); } }
  return small;
};
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = async (name) => { await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: `${shots}/webhooks-${name}-375.png` }); };
const card = page.locator('[data-webhooks]');

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

await page.goto(base + '/settings/connections#webhooks'); await wait(1500);
let t = await card.innerText();
say('it starts with none, off until one is made', /You have no webhooks\./.test(t) && /Off until you make one\./.test(t));
say('it says what is sent before anything is made: ' + JSON.stringify(t.match(/Sends to[^\n]*/)?.[0]), /Sends to the web address you give: which part of Life Is changed, whether something was added, changed or deleted, its number, and when\. Never names, notes or amounts\./.test(t));
say('How this works starts closed', !(await card.locator('[data-how]').evaluate((d) => d.open ?? d.hasAttribute('open')).catch(() => false)));
await shot('empty');

// ---------- Make one ----------
await card.getByRole('button', { name: 'Make a webhook' }).click(); await wait(300);
await card.getByLabel('Web address it sends to').fill('http://127.0.0.1:8105/hook');
await card.getByLabel('Name (for you)').fill('Kitchen display');
t = await card.locator('[data-new-hook-sends]').innerText();
say('before it is made, it names where it sends: ' + JSON.stringify(t), /sends to 127\.0\.0\.1:8105 which part changed/.test(t));
await shot('making');
await card.getByRole('button', { name: 'Make the webhook' }).click(); await wait(1000);
const hook = card.locator('[data-hook]').first();
t = await hook.innerText();
say('it is listed, on, with its secret and what it hears about', /Kitchen display/.test(t) && /On/.test(t) && /whsec_[0-9a-f]{48}/.test(t) && /Hears about: Grocery list and shopping\./.test(t));
const secret = t.match(/whsec_[0-9a-f]{48}/)[0];

// ---------- A test ----------
await card.getByRole('button', { name: 'Send a test to Kitchen display' }).click(); await wait(1200);
let got = await seen();
say('the test arrived', got.length === 1 && got[0].event === 'test');
say('it says it was delivered', /Last sent .*: Delivered/.test(await hook.innerText()));

// ---------- A real change ----------
await send('POST', '/api/kitchen/grocery', { label: 'Oat milk' });
await wait(1200);
got = await seen();
const last = got.at(-1);
say('a grocery line added was heard: ' + (last?.body ?? 'nothing'), last?.event === 'groceries.added' && JSON.parse(last.body).action === 'added');
say('with no name in it', !/oat milk/i.test(last?.body ?? ''));
say('signed with the secret', last?.signature === 'sha256=' + createHmac('sha256', secret).update(last?.body ?? '').digest('hex'));
await send('POST', '/api/money/entries', { label: 'Coffee', cents: 450, day: '2046-03-05' }).catch(() => null);
await wait(800);
say('money sends nothing', (await seen()).length === got.length);

await page.goto(base + '/'); await wait(400);
await page.goto(base + '/settings/connections#webhooks'); await wait(1500);
await card.getByRole('button', { name: 'What was sent' }).click(); await wait(300);
t = await hook.innerText();
say('what was sent is listed, newest first', /groceries\.added · Delivered[\s\S]*test · Delivered/.test(t));
await shot('sent');

// ---------- The list of what Life Is sends ----------
await page.goto(base + '/what-this-app-sends'); await wait(1500);
t = await page.locator('main').innerText();
say('What this app sends lists Webhooks as on, with its sentence', /Webhooks[\s\S]{0,80}On/.test(t) && /Sends to the web address you give/.test(t));

// ---------- Delete ----------
await page.goto(base + '/settings/connections#webhooks'); await wait(1500);
await card.getByRole('button', { name: 'Delete Kitchen display' }).click(); await wait(300);
say('deleting asks first', /Delete "Kitchen display"\? Nothing more is sent to it\./.test(await card.innerText()));
await card.getByRole('button', { name: 'Yes, delete it' }).click(); await wait(1000);
say('then it is gone', /You have no webhooks\./.test(await card.innerText()));

say('Settings fits 375px with no sideways scroll', await noSideways());
say('controls are at least 44px tall: ' + JSON.stringify(await tooSmall([card.locator('button'), card.locator('input')])), (await tooSmall([card.locator('button'), card.locator('input')])).length === 0);
say('the browser itself never talked to anyone but Life Is: ' + ([...outside].join(', ') || 'no one'), outside.size === 0);
console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
await browser.close();
