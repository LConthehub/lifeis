// The search at the top finds settings and opens the right one, and voice search in the phone apps is heard by the phone
// itself (a stand-in here for LifeIsListen.swift and LifeIsListen.java). Pictures in e2e/shots: search-*.png.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const bad = [];
const watch = (page) => { page.on('pageerror', (e) => bad.push('page error: ' + e.message)); };
const signIn = async (page) => {
  await page.goto(base + '/'); await page.waitForTimeout(800);
  await page.getByRole('textbox').first().fill('trial');
  await page.locator('input[type=password]').fill('trial-only-password-8021');
  await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForTimeout(1500);
};
const open = async (page) => { await page.getByRole('button', { name: 'Search everything in Life Is' }).click(); await page.waitForTimeout(500); };
const box = (page) => page.getByLabel('Search everything', { exact: true });
const type = async (page, words) => { await box(page).fill(words); await page.waitForTimeout(1200); };
const rows = (page) => page.getByRole('list', { name: 'What was found' }).getByRole('button');
const settings = (page) => page.locator('[data-setting-found]').evaluateAll((els) => els.map((el) => el.dataset.settingFound));
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

// ---------- Settings ----------
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
watch(page);
await signIn(page);
await page.evaluate(async () => {
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  await post('/api/kitchen/recipes', { title: 'Dark mode brownies', servings: 4, ingredients_text: '2 cups cocoa', steps_text: 'Bake.' });
});
await open(page);
await type(page, 'password');
say('"password" puts the setting first: ' + flat(await rows(page).first().innerText()), (await settings(page))[0] === 'account-password' && /^Password Settings › /.test(flat(await rows(page).first().innerText())));
const row = await rows(page).first().boundingBox();
say(`its row is at least 44px tall (${Math.round(row.height)})`, row.height >= 43.5);
await page.screenshot({ path: `${shots}/search-setting-phone-light.png` });
await rows(page).first().click(); await page.waitForTimeout(1800);
say('a tap opens that part of Settings', page.url().endsWith('/settings/account#password'));
say('and the part is in sight', await page.evaluate(() => { const r = document.getElementById('password').getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight; }));

await open(page);
await type(page, 'dark mode');
say('"dark mode" shows your own recipe first, as the card, and Look under it', await page.locator('[data-answer-card]').count() === 1 && flat(await page.locator('[data-answer-card]').innerText()).startsWith('Dark mode brownies') && JSON.stringify(await settings(page)) === '["home-look"]');
await page.evaluate(() => document.documentElement.classList.add('dark'));
await page.screenshot({ path: `${shots}/search-setting-phone-dark.png` });
await page.evaluate(() => document.documentElement.classList.remove('dark'));
await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
say('the arrow keys reach the setting too', page.url().endsWith('/settings/home#look'));
say('and Enter closes the search', await page.getByRole('dialog', { name: 'Search' }).count() === 0);

await open(page);
await type(page, 'turn on the weather');
say('words around the name do not get in the way', (await settings(page))[0] === 'connections-weather');
await type(page, 'settings');
say('"settings" offers the Settings page', (await settings(page))[0] === 'all');
await type(page, 'dark mode');
await page.getByRole('group', { name: 'What to search' }).getByRole('button', { name: 'Settings', exact: true }).click(); await page.waitForTimeout(900);
say('the Settings kind shows only settings', (await rows(page).count()) === 1 && (await settings(page)).length === 1);
await type(page, 'zzzz');
say('and says so when nothing is found', /Nothing found/.test(await page.getByRole('list', { name: 'What was found' }).innerText()));
say('it fits the phone', await fits(page));
await page.keyboard.press('Escape');
await page.setViewportSize({ width: 820, height: 1180 }); await open(page); await type(page, 'dark mode');
await page.screenshot({ path: `${shots}/search-setting-ipad-light.png` });
await page.keyboard.press('Escape');

// "Find a setting" on the Settings page looks in the same list.
await page.goto(base + '/settings'); await page.waitForTimeout(1200);
await page.getByLabel('Find a setting').first().fill('dark mode'); await page.waitForTimeout(300);
say('Find a setting still finds it', /Look/.test(await page.locator('[data-settings-results]').innerText()));
const drawn = ['home', 'people', 'reminders', 'calendars', 'connections', 'ai', 'tools', 'account', 'data'];
for (const g of drawn) { await page.goto(`${base}/settings/${g}`); await page.waitForTimeout(700); say(`the ${g} group opens`, await page.locator(`[data-settings-group="${g}"]`).count() === 1); }

// ---------- Voice, heard by the phone ----------
const phone = async (answer, usual = false) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(([can, alsoUsual]) => {
    const v = { heard: 0, fetched: 0, stopped: 0, language: null, refuse: null, words: null };
    v.hearAvailable = async () => ({ available: can, sure: true });
    v.addListener = async (name, fn) => { if (name === 'words') v.words = fn; return { remove() { v.words = null; } }; };
    v.hear = ({ language }) => {
      v.heard += 1; v.language = language;
      if (v.refuse) return Promise.reject(Object.assign(new Error('no'), { code: v.refuse }));
      return new Promise((done) => { v.end = () => done({ words: 'trash' }); setTimeout(() => v.words?.({ words: 'tra' }), 200); setTimeout(v.end, 900); });
    };
    v.hearStop = async () => { v.stopped += 1; v.end?.(); };
    v.getVoiceFile = async () => { v.fetched += 1; };
    window.lifeisTryListen = v;
    if (alsoUsual) window.lifeisTryPhoneVoice = { available: async () => ({ available: true }), checkPermissions: async () => ({ speechRecognition: 'granted' }), requestPermissions: async () => ({ speechRecognition: 'granted' }), start: async () => ({ matches: ['weather'] }), stop: async () => {} };
  }, [answer, usual]);
  const p = await ctx.newPage(); watch(p);
  await signIn(p);
  await ctx.addInitScript(() => { window.lifeisApp = { place: { kind: 'device' }, chooseAgain() {} }; });
  await p.goto(base + '/'); await p.waitForTimeout(1500);
  await open(p);
  return { p, ctx, mic: p.getByRole('button', { name: 'Search by voice' }), tried: () => p.evaluate(() => ({ heard: window.lifeisTryListen.heard, fetched: window.lifeisTryListen.fetched, stopped: window.lifeisTryListen.stopped, language: window.lifeisTryListen.language })) };
};
{
  const { p, ctx, mic, tried } = await phone('yes', true);
  say('phone: the mic shows where the phone hears by itself', await mic.count() === 1);
  const note = flat(await p.locator('[data-voice-note]').innerText());
  say('phone: the line under it says the voice stays on the device: ' + note, /stays on this device and is not sent anywhere/.test(note) && !/Google/.test(note));
  await p.screenshot({ path: `${shots}/search-voice-phone-light.png` });
  await mic.click(); await p.waitForTimeout(400);
  say('phone: one tap listens, with nothing to turn on first, and the words show as they are said', (await tried()).heard === 1 && (await box(p).inputValue()) === 'tra' && await p.getByRole('button', { name: 'Stop listening' }).count() === 1);
  await p.waitForTimeout(2000);
  say('phone: it stops by itself and what was heard finds the setting', (await box(p).inputValue()) === 'trash' && (await settings(p))[0] === 'data-trash' && await mic.count() === 1);
  say('phone: it listens in the language of the app', /^en-/.test((await tried()).language));
  await mic.click(); await p.waitForTimeout(100); await p.getByRole('button', { name: 'Stop listening' }).click(); await p.waitForTimeout(400);
  say('phone: a second tap stops it', (await tried()).stopped === 1 && await mic.count() === 1);
  await p.evaluate(() => { window.lifeisTryListen.refuse = 'denied'; });
  await mic.click(); await p.waitForTimeout(400);
  say("phone: a refused microphone says what to do", /allow both for Life Is in your phone's settings/.test(await p.locator('[data-voice-problem]').innerText()));
  say('phone: it fits', await fits(p));
  await p.goto(base + '/what-this-app-sends'); await p.waitForTimeout(1500);
  say("phone: the usual voice typing isn't offered or listed, since nothing goes out", await p.locator('[data-connection="voice-search"]').count() === 0);
  await ctx.close();
}
{
  const { p, ctx, mic, tried } = await phone('download', true);
  await mic.click(); await p.waitForTimeout(300);
  const ask = p.locator('[data-voice-file-ask]');
  say('phone without its voice file: the mic says what it needs first, and nothing listens', /What you say stays on the phone/.test(await ask.innerText()) && (await tried()).heard === 0 && (await tried()).fetched === 0);
  await p.screenshot({ path: `${shots}/search-voice-file-phone-light.png` });
  say('phone without its voice file: the ask fits', await fits(p));
  await ask.getByRole('button', { name: "Use the phone's usual voice typing" }).click(); await p.waitForTimeout(300);
  say('phone without its voice file: the other way still says what it sends, and to whom', /Google/.test(await p.locator('[data-phone-voice-ask]').innerText()));
  await p.getByRole('button', { name: 'Not now' }).click(); await p.waitForTimeout(200);
  await mic.click(); await p.waitForTimeout(300);
  await ask.getByRole('button', { name: 'Get the voice file' }).click(); await p.waitForTimeout(400);
  say('phone without its voice file: a tap has the phone get it', (await tried()).fetched === 1 && /getting its voice file/.test(await p.locator('[data-voice-problem]').innerText()));
  await ctx.close();
}
{
  const { p, ctx, mic } = await phone('no');
  say('phone that cannot, with no other way: no mic', await mic.count() === 0 && await p.locator('[data-voice-note]').count() === 0);
  await ctx.close();
}
say('no errors on the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
