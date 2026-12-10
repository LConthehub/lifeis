// Search: one answer is a big card with the full place path; the mic shows only where the voice stays on the device.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base] = process.argv.slice(2);
const PASS = 'trial-only-password-8031';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

await page.evaluate(async () => {
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const kind = (await post('/api/things/kinds', { name: 'Household', icon: '🏠' }))[0].id;
  let places = await post('/api/things/places', { name: 'Kitchen' });
  const kitchen = places.find((p) => p.name === 'Kitchen').id;
  places = await post('/api/things/places', { name: 'Junk drawer', parent_id: kitchen });
  const drawer = places.find((p) => p.name === 'Junk drawer').id;
  await post('/api/things/items', { kind_id: kind, name: 'Duct tape', place_id: drawer });
  await post('/api/things/items', { kind_id: kind, name: 'Packing tape', place_id: drawer });
});
await page.reload(); await page.waitForTimeout(1200);

const open = async () => { await page.getByRole('button', { name: 'Search everything in Life Is' }).click(); await page.waitForTimeout(300); };
await open();
await page.getByLabel('Search everything', { exact: true }).fill('duct'); await page.waitForTimeout(1200);
const card = page.locator('[data-answer-card]');
check('one answer shows the big card', await card.count() === 1);
const text = (await card.innerText()).replace(/\s+/g, ' ');
check('the card has the name and the full place path', text.includes('Duct tape') && text.includes('Kitchen › Junk drawer'), text);
const box = await card.boundingBox();
check('the card is at least 44px tall and fits the phone', box.height >= 44 && box.x >= 0 && box.x + box.width <= 375, JSON.stringify(box));
await page.getByLabel('Search everything', { exact: true }).fill('tape'); await page.waitForTimeout(1200);
check('two answers stay a list, with no card', await page.locator('[data-answer-card]').count() === 0 && (await page.getByRole('list', { name: 'What was found' }).getByRole('button').count()) === 2);
check('no mic where the browser has no on-device voice typing', await page.getByRole('button', { name: 'Search by voice' }).count() === 0 && await page.locator('[data-voice-note]').count() === 0);
const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
check('no sideways scroll', fits);
await page.keyboard.press('Escape');

// A browser that says its voice typing is on the device: the mic and its note show. One that does not: hidden.
const withVoice = async (state) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await ctx.addInitScript((answer) => {
    window.SpeechRecognition = class { static available() { return Promise.resolve(answer); } start() { this.onresult?.({ results: [[{ transcript: 'duct tape' }]] }); this.onend?.(); } stop() {} abort() {} };
  }, state);
  const p = await ctx.newPage();
  await p.goto(base + '/'); await p.waitForTimeout(800);
  await p.getByRole('textbox').first().fill('ana');
  await p.locator('input[type=password]').fill(PASS);
  await p.getByRole('button', { name: /Sign in/ }).click(); await p.waitForTimeout(2000);
  await p.getByRole('button', { name: 'Search everything in Life Is' }).click(); await p.waitForTimeout(500);
  return { p, ctx };
};
{
  const { p, ctx } = await withVoice('available');
  const mic = p.getByRole('button', { name: 'Search by voice' });
  check('the mic shows when voice typing is on the device', await mic.count() === 1);
  const note = (await p.locator('[data-voice-note]').innerText()).replace(/\s+/g, ' ');
  check('the note says where the voice goes, before first use', /own voice typing/.test(note) && /stays on this device/.test(note), note);
  const b = await mic.boundingBox();
  check('the mic is at least 44px', b.width >= 44 && b.height >= 44);
  await mic.click(); await p.waitForTimeout(1200);
  check('what is heard fills the search box', (await p.getByLabel('Search everything', { exact: true }).inputValue()) === 'duct tape');
  await ctx.close();
}
for (const state of ['downloadable', 'unavailable']) {
  const { p, ctx } = await withVoice(state);
  check(`the mic is hidden when voice typing is "${state}"`, await p.getByRole('button', { name: 'Search by voice' }).count() === 0);
  await ctx.close();
}
await browser.close();
