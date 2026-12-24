// "Ask my AI app" at phone width: the whole request shows, nothing goes along until it is checked, a pasted answer is
// looked over before anything is added, only what is left checked is added, and Undo takes it back. No AI is called:
// the answers here are made up.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
// A browser on a computer may have no Share. This stand-in keeps what a phone's share sheet would be handed.
await page.addInitScript(() => { navigator.share = async (what) => { window.shared = what.text; }; });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const dialog = page.getByRole('dialog').first();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const fits = () => page.evaluate(() => { const box = document.querySelector('[role=dialog]'); return document.documentElement.scrollWidth <= window.innerWidth && (!box || box.scrollWidth <= box.clientWidth + 1); });
// Each screen at phone and iPad size, in light and in dark, and the end of it on a phone when it scrolls.
const picture = async (name) => {
  for (const [size, width, height] of [['ipad', 820, 1180], ['phone', 375, 812]]) {
    await page.setViewportSize({ width, height });
    for (const mode of ['dark', 'light']) { await page.emulateMedia({ colorScheme: mode }); await wait(250); await page.screenshot({ path: `${shots}/ask-app-${name}-${size}-${mode}.png` }); }
  }
  const more = await page.evaluate(() => {
    const box = [...document.querySelectorAll('[role=dialog], [role=dialog] *')].find((el) => el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY) && !el.matches('pre, textarea'));
    if (box) box.scrollTop = box.scrollHeight;
    return Boolean(box);
  });
  if (more) { await wait(200); await page.screenshot({ path: `${shots}/ask-app-${name}-phone-end.png` }); }
};
const small = () => dialog.locator('button:visible, summary:visible, input:not([type=checkbox]):visible').evaluateAll((all) => all.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.innerText || el.getAttribute('aria-label') || el.tagName));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);
await send('PUT', '/api/kitchen/pantry', { name: 'black beans', quantity: 2, unit: 'can' });
await send('POST', '/api/kitchen/recipes', { title: 'Bean rice', ingredients_text: '1 cup rice\n1 can black beans', steps_text: 'Cook it.' });
await send('POST', '/api/kitchen/plan', { day: inDays(2), meal: 'dinner', title: 'Takeout' });

// ---------- dinners ----------
await page.goto(base + '/week'); await wait(1200);
await page.getByRole('button', { name: 'More', exact: true }).last().click(); await wait(300);
await picture('week-more');
await page.locator('[data-dinners-from-app]').click(); await wait(1000);
const request = () => dialog.locator('[data-app-request]').innerText();
let text = await request();
say('the request holds the open days, and leaves out the day with a dinner', text.includes(`(${inDays(1)})`) && !text.includes(`(${inDays(2)})`));
say('nothing from the pantry or recipes is in it until it is checked', !text.includes('black beans') && !text.includes('Bean rice'));
await dialog.locator('[data-app-part="pantry"]').check(); await dialog.locator('[data-app-part="recipes"]').check(); await wait(200);
text = await request();
say('what is checked shows in the request', text.includes('black beans') && text.includes('Bean rice'));
say('it says where the request goes', /the app you pick and the company that makes it/.test(await dialog.locator('[data-app-goes-to]').innerText()));
say('it fits 375 wide', await fits());
let short = await small(); say('controls are 44px tall: ' + short.join(' | '), short.length === 0);
await picture('request');
await page.setViewportSize({ width: 375, height: 812 });
await dialog.locator('[data-app-all]').click(); await wait(200);
say('the whole request can be opened', await dialog.locator('[data-app-request]').evaluate((el) => el.scrollHeight <= el.clientHeight + 1));
await picture('request-whole');
await dialog.locator('[data-app-share]').click(); await wait(200);
say('Share hands over the words on screen and nothing else', (await page.evaluate(() => window.shared)) === await dialog.locator('[data-app-request]').textContent());

await dialog.locator('[data-app-have]').click(); await wait(300);
await dialog.locator('[data-app-answer]').fill(['Here is your plan!', '```', `DINNER: ${inDays(1)} | Bean rice`, `DINNER: ${inDays(2)} | Soup`, `DINNER: ${inDays(3)} | Veggie tacos`, 'GROCERY: 8 corn tortillas', 'GROCERY: 1 onion', 'REMOVE: everything', 'END', '```'].join('\n'));
await picture('paste');
await dialog.getByRole('button', { name: 'Look it over' }).click(); await wait(900);
say('nothing is added by looking', (await send('GET', '/api/kitchen/grocery')).length === 0);
say('a day that has a dinner is unchecked and says so', /Already planned: Takeout/.test(await dialog.locator('[data-app-taken]').innerText()) && !(await dialog.getByRole('checkbox', { name: 'Add line 2', exact: true }).isChecked()));
say('a saved recipe is told from an idea', /In your recipes/.test(await dialog.innerText()) && /Idea, not a saved recipe/.test(await dialog.innerText()));
say('lines it did not use are counted', /2 lines were not used/.test(await dialog.locator('[data-app-unread]').innerText()));
say('the days it left out are named', /No dinner in this answer for:/.test(await dialog.locator('[data-app-missed]').innerText()));
say('a whole answer is not called cut off', (await dialog.locator('[data-app-cut]').count()) === 0);
await dialog.getByRole('checkbox', { name: 'Add line 5', exact: true }).uncheck();
say('it fits 375 wide while checking', await fits());
short = await small(); say('controls are 44px tall while checking: ' + short.join(' | '), short.length === 0);
await picture('check');
await dialog.locator('[data-app-add]').click(); await wait(900);
say('it says what was added', /Added 2 dinners to the Week\. Added 1 grocery to your list\./.test(await dialog.locator('[data-app-done]').innerText()));
say('only the checked grocery is on the list', (await send('GET', '/api/kitchen/grocery')).map((g) => g.label).join('|') === 'corn tortillas');
await picture('done');
await dialog.locator('[data-app-undo]').click(); await wait(800);
say('Undo takes it back', (await send('GET', '/api/kitchen/grocery')).length === 0 && /Taken back/.test(await dialog.locator('[data-app-done]').innerText()));
await dialog.getByRole('button', { name: 'Done', exact: true }).click(); await wait(300);

// ---------- a shelf ----------
await page.goto(base + '/things'); await wait(1200);
if (!(await page.locator('[data-shelf-from-app]').count())) { await page.getByRole('button', { name: 'More', exact: true }).last().click(); await wait(300); }
await picture('things');
await page.locator('[data-shelf-from-app]').first().click(); await wait(700);
say('the shelf request holds nothing kept here', !/black beans|Bean rice/.test(await request()) && /Life Is never gets the photo/.test(await dialog.locator('[data-app-goes-to]').innerText()));
await picture('shelf');
await dialog.locator('[data-app-have]').click(); await wait(300);
await dialog.locator('[data-app-answer]').fill('THING: Cordless drill\nTHING: Wood glue');
await dialog.getByRole('button', { name: 'Look it over' }).click(); await wait(800);
say('an answer with no END is called cut off', (await dialog.locator('[data-app-cut]').count()) === 1);
say('Add waits for the kind of thing', await dialog.locator('[data-app-add]').isDisabled());
await picture('shelf-check');
await page.evaluate(() => window.localStorage.setItem('lifeis.language', 'es'));
await page.setViewportSize({ width: 375, height: 812 }); await page.goto(base + '/things'); await wait(1200);
await page.locator('[data-shelf-from-app]').first().click(); await wait(700);
say('it fits 375 wide in Spanish', await fits());
short = await small(); say('controls are 44px tall in Spanish: ' + short.join(' | '), short.length === 0);
await picture('spanish');
await page.evaluate(() => window.localStorage.setItem('lifeis.language', 'en'));

// ---------- Hide AI ----------
await send('PUT', '/api/assistant', { show: 'hidden' });
await page.goto(base + '/things'); await wait(1200);
say('Hide AI takes it away', (await page.locator('[data-shelf-from-app]').count()) === 0);
say('no failed requests or page errors: ' + bad.join(', '), bad.length === 0);
await browser.close();
