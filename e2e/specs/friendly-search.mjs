// Search: one answer is a big card with the full place path; the mic shows only where the voice stays on the device, and in the Android app only once voice search is turned on.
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
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Skip, show me everything' }).click(); await page.waitForTimeout(1500); }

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

// The Android app: the phone's own voice typing (a stand-in here for the plugin). It may send the sound to Google, so
// the mic asks first, says what is sent, and listens only once turned on. The switch is kept on this phone.
{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await ctx.addInitScript(() => {
    const v = { asked: 0, started: 0, refuse: false };
    v.available = async () => ({ available: true });
    v.checkPermissions = async () => ({ speechRecognition: v.asked > 0 && !v.refuse ? 'granted' : 'prompt' });
    v.requestPermissions = async () => { v.asked += 1; return { speechRecognition: v.refuse ? 'denied' : 'granted' }; };
    v.start = async () => { v.started += 1; return { matches: ['duct tape'] }; };
    v.stop = async () => {};
    window.lifeisTryPhoneVoice = v;
    // A web view that offers the browser's voice typing. Asking it whether it can run on the device closed the Android app,
    // so inside the phone apps it is never asked.
    window.webAsked = 0;
    window.SpeechRecognition = class { static available() { window.webAsked += 1; return Promise.resolve('available'); } start() {} stop() {} abort() {} };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => check('no page errors in the phone app', false, e.message));
  await p.goto(base + '/'); await p.waitForTimeout(800);
  await p.getByRole('textbox').first().fill('ana');
  await p.locator('input[type=password]').fill(PASS);
  await p.getByRole('button', { name: /Sign in/ }).click(); await p.waitForTimeout(2000);
  // Signed in as in a browser, then the pages are told they are inside the app, as the other phone walk-throughs do.
  await ctx.addInitScript(() => { window.lifeisApp = { place: { kind: 'device' }, chooseAgain() {} }; });
  await p.goto(base + '/'); await p.waitForTimeout(1500);
  const tried = () => p.evaluate(() => ({ asked: window.lifeisTryPhoneVoice.asked, started: window.lifeisTryPhoneVoice.started }));
  const openSearch = async () => { await p.getByRole('button', { name: 'Search everything in Life Is' }).click(); await p.waitForTimeout(500); };
  await openSearch();
  const mic = p.getByRole('button', { name: 'Search by voice' });
  check('phone app: opening search never asks the web view about its own voice typing', (await p.evaluate(() => window.webAsked)) === 0);
  check('phone app: the mic shows where the phone has voice typing', await mic.count() === 1);
  check('phone app: no note before it is turned on', await p.locator('[data-voice-note]').count() === 0);
  await mic.click(); await p.waitForTimeout(400);
  const ask = p.locator('[data-phone-voice-ask]');
  const askText = (await ask.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check('phone app: the first tap asks first and says what is sent and to whom', /What it sends:/.test(askText) && /Google/.test(askText) && /gets back only the words/.test(askText), askText);
  check('phone app: nothing listens and the mic is not asked for before it is turned on', JSON.stringify(await tried()) === '{"asked":0,"started":0}');
  check('phone app: the ask fits the phone', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await ask.getByRole('button', { name: 'Not now' }).click(); await p.waitForTimeout(300);
  check('phone app: Not now closes the ask and turns nothing on', await ask.count() === 0 && (await tried()).started === 0);
  await mic.click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Turn on voice search' }).click(); await p.waitForTimeout(1500);
  check('phone app: turning it on asks for the mic and listens', JSON.stringify(await tried()) === '{"asked":1,"started":1}');
  check('phone app: what is heard fills the search box', (await p.getByLabel('Search everything', { exact: true }).inputValue()) === 'duct tape');
  check('phone app: what is heard finds the answer', await p.locator('[data-answer-card]').count() === 1);
  const onNote = (await p.locator('[data-phone-voice]').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check('phone app: while on, a short line says the voice may go to Google, with Turn off', /may send what you say to Google/.test(onNote) && /Turn off/.test(onNote), onNote);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await openSearch();
  await mic.click(); await p.waitForTimeout(800);
  check('phone app: once on, a tap listens with no ask', (await tried()).started === 2 && await p.locator('[data-phone-voice-ask]').count() === 0);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  await p.goto(base + '/what-this-app-sends'); await p.waitForTimeout(1500);
  const row = p.locator('[data-connection="voice-search"]');
  check('phone app: What this app sends lists voice search as on, with its sentence', await row.getAttribute('data-state') === 'on' && /Google/.test(await row.innerText()));

  await p.goto(base + '/settings/connections#voice-search'); await p.waitForTimeout(1500);
  const box = p.locator('[data-phone-voice-setting]').getByRole('checkbox', { name: 'Turn on voice search' });
  check('phone app: Settings has the same switch, on', await box.count() === 1 && await box.isChecked());
  await box.uncheck(); await p.waitForTimeout(300);
  await p.goto(base + '/what-this-app-sends'); await p.waitForTimeout(1500);
  check('phone app: turned off in Settings, it reads Off', await p.locator('[data-connection="voice-search"]').getAttribute('data-state') === 'off');

  await p.evaluate(() => { window.lifeisTryPhoneVoice.refuse = true; });
  await openSearch();
  await mic.click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Turn on voice search' }).click(); await p.waitForTimeout(800);
  const problem = await p.locator('[data-voice-problem]').innerText().catch(() => '');
  check('phone app: a refused mic says what to do next', /allow it for Life Is in your phone's settings/.test(problem), problem);
  await ctx.close();
}
await browser.close();
