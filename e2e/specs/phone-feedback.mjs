// What testing on a real iPhone and iPad turned up: food for the pantry from the Ask box (Yes, No and Yes to all), the
// link to the Siri guide beside Personal keys, and the page staying put when a box is tapped on an iPhone.
// Claude itself is never called: the assistant's two addresses are answered here, as in claude-chat.mjs. Yes goes to
// Life Is's real address for changes (/api/assistant/do).
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8032';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, userAgent: IPHONE })).newPage();
const bad = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') bad.push('console: ' + m.text().slice(0, 300)); });
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 800) => page.waitForTimeout(ms);

await page.goto(base + '/'); await wait(1200);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await wait(2500);
const dialog = page.getByRole('dialog');
if (await dialog.isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }

const viewport = (p) => p.locator('meta[name=viewport]').getAttribute('content');
say('on an iPhone the page does not zoom in when a box is tapped', /maximum-scale=1/.test(await viewport(page)));
const other = await (await browser.newContext({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' })).newPage();
await other.goto(base + '/'); await other.waitForTimeout(800);
say('on Android the page can still be pinched', !/maximum-scale/.test(await viewport(other)));

await page.route('**/api/assistant', async (route) => {
  if (route.request().method() !== 'GET') return route.continue();
  const real = await (await route.fetch()).json();
  await route.fulfill({ json: { ...real, enabled: true, saved: true, source: 'address', url: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5', photo_model: 'claude-sonnet-5-5', cloud_ok: true, key_saved: true, local: false, chat: true, areas: ['kitchen'], show: 'home' } });
});
const food = (name, amount, unit, words) => ({ kind: 'tool', tool: 'add_to_pantry', removes: false, args: { items: [{ name, ...(amount ? { amount, unit } : {}) }] }, text: `Add to the pantry: ${name}${words ? `, ${words}` : ''}` });
await page.route('**/api/assistant/ask', (route) => route.fulfill({ json: {
  answer: 'Here is what you brought home. Tap Yes on each one to add it.', given: { question: 'x', earlier_messages_sent: 0, looked_up: [] },
  suggestions: [food('black beans', 3, 'can', '3 cans'), food('rice', null, null, ''), food('peanut butter', 1, 'jar', '1 jar'), food('cereal', 2, 'box', '2 boxes')],
} }));
await page.evaluate(async () => { await fetch('/api/assistant', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: true, source: 'address', url: 'http://127.0.0.1:9/v1', model: 'none', areas: ['kitchen'] }) }); });
await page.goto(base + '/'); await wait(1500);
const chat = page.locator('[data-chat]');
const pantry = () => page.evaluate(async () => Object.fromEntries((await (await fetch('/api/kitchen/pantry')).json()).items.map((i) => [i.name, i.amount])));
await chat.getByLabel('Ask about your household').fill('I went to the food bank today');
await chat.getByRole('button', { name: 'Ask' }).click(); await wait(800);
const cards = page.locator('[data-suggestion="tool"]');
say('each food has its own Yes and No, and nothing is added yet', (await cards.count()) === 4 && Object.keys(await pantry()).length === 0);
say('Yes to all counts the ones still waiting', /Yes to all 4/.test(await page.locator('[data-yes-all]').innerText()));
await page.screenshot({ path: shots + '/pantry-cards-375.png', fullPage: true });
await cards.nth(1).getByRole('button', { name: 'No' }).click(); await wait(300);
await page.locator('[data-yes-all]').evaluate((b) => { b.click(); b.click(); }); await wait(2000);
const now = await pantry();
say('Yes to all, tapped twice, adds each once and leaves out the No: ' + JSON.stringify(now), now['black beans'] === '3 cans' && now['peanut butter'] === '1 jar' && now.cereal === '2 boxes' && !('rice' in now));
say('the cards say so, and Yes to all is gone', (await cards.getByText('Done.').count()) === 3 && (await page.locator('[data-yes-all]').count()) === 0);
const wide = await page.evaluate(() => document.documentElement.scrollWidth);
say('fits 375 wide with no sideways scroll (' + wide + ')', wide <= 375);
await page.screenshot({ path: shots + '/pantry-added-375.png', fullPage: true });

await page.goto(base + '/settings/account'); await wait(1500);
const keys = page.locator('[data-keys]');
say('Personal keys links to the Siri guide', (await keys.getByRole('link', { name: 'How to build the shortcuts' }).getAttribute('href')) === 'https://lifeis.living/docs/siri.html');
await keys.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/keys-link-375.png' });
console.log(bad.length ? 'PROBLEMS SEEN:\n' + [...new Set(bad)].join('\n') : 'no page errors');
await browser.close();
