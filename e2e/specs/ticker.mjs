import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const bad = [];
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const day = (n) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function signedIn(options = {}) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, ...options });
  const page = await context.newPage();
  page.on('pageerror', (e) => bad.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') bad.push('console: ' + m.text().slice(0, 200)); });
  await page.goto(base + '/'); await page.waitForTimeout(1000);
  await page.getByRole('textbox').first().fill('trial');
  await page.locator('input[type=password]').fill('trial-only-password-8021');
  await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForTimeout(1800);
  const dialog = page.getByRole('dialog');
  if (await dialog.isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(2000); }
  return page;
}
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const send = (page, method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);

const page = await signedIn();
await page.goto(base + '/'); await page.waitForTimeout(1200);
say('off by default: no ticker band on the front page', (await page.locator('[data-ticker]').count()) === 0);
say('the front page has no tip about it', (await page.locator('[data-ticker-tip]').count()) === 0);
say('the front page fits 375px', await noSideways(page));

// Something for the ticker to say.
await send(page, 'POST', '/api/kitchen/plan', { day: day(1), meal: 'dinner', title: 'Turkey and mash' });
await send(page, 'PUT', '/api/kitchen/pantry', { name: 'Eggs', quantity: 1, unit: 'dozen', low_at: 2 });

await page.goto(base + '/settings#look'); await page.waitForTimeout(1800);
const box = page.locator('[data-ticker-box]');
say('the switch is in Settings, Look, and it is off', (await box.isVisible()) && !(await box.isChecked()));
say('the switch row is at least 44px tall', (await box.locator('xpath=ancestor::label').boundingBox()).height >= 44);
say('the top bar has no band any more', (await page.locator('header [data-ticker]').count()) === 0);
await box.click(); await page.waitForTimeout(1200);
const sayBox = page.locator('[data-ticker-say]');
say('turned on, "Say what each thing is" shows, checked', (await sayBox.isVisible()) && (await sayBox.isChecked()));
await page.screenshot({ path: shots + '/ticker-switch.png' });

await page.goto(base + '/'); await page.waitForTimeout(1500);
const band = page.locator('[data-ticker]');
const heard = await page.locator('[data-ticker-read] li').allInnerTexts();
say('on Home, the line has the next meal and what is low: ' + heard.join(' | ').slice(0, 90), heard.some((l) => /Dinner tomorrow: Turkey and mash/.test(l)) && heard.some((l) => /Running low: Eggs/i.test(l)));
say('a screen reader hears each line once; the moving copies are hidden from it', heard.length <= 3 && (await page.locator('.life-ticker-track').getAttribute('aria-hidden')) === 'true');
say('it sits on Home, not in the top bar', (await page.locator('[data-home] [data-ticker]').count()) === 1 && (await page.locator('header [data-ticker]').count()) === 0);
say('it moves', await page.locator('.life-ticker-track').evaluate((e) => getComputedStyle(e).animationName === 'life-ticker' && getComputedStyle(e).animationPlayState === 'running'));
say('it is in the card colors, not gold', await band.evaluate((e) => getComputedStyle(e).backgroundColor === 'rgb(251, 243, 224)'));
const pause = page.locator('[data-ticker-pause]');
say('Pause is 44px tall', (await pause.boundingBox()).height >= 44);
await pause.click(); await page.waitForTimeout(300);
say('Pause stops it, and says Play', (await page.locator('.life-ticker-track').evaluate((e) => getComputedStyle(e).animationPlayState)) === 'paused' && (await pause.innerText()) === 'Play');
await pause.click(); await page.locator('h1').first().click(); await page.mouse.move(5, 700); await page.waitForTimeout(300);
say('Play starts it again', (await page.locator('.life-ticker-track').evaluate((e) => getComputedStyle(e).animationPlayState)) === 'running');
await band.focus(); await page.waitForTimeout(200);
say('a tap (focus) stops it', (await page.locator('.life-ticker-track').evaluate((e) => getComputedStyle(e).animationPlayState)) === 'paused');
await page.locator('h1').first().click(); await page.mouse.move(5, 700); await page.waitForTimeout(200);
say('the page still fits 375px with the line moving', await noSideways(page));
await page.screenshot({ path: shots + '/ticker-running.png' });

// Private wording: when and how many, never what.
await page.goto(base + '/settings#look'); await page.waitForTimeout(1800);
await page.locator('[data-ticker-say]').click(); await page.waitForTimeout(1000);
say('unchecked, the line under it says only when and how many', await page.locator('[data-ticker-private]').isVisible());
await page.goto(base + '/'); await page.waitForTimeout(1500);
const quiet = (await page.locator('[data-ticker-read] li').allInnerTexts()).join(' | ');
say('private, the line names nothing: ' + quiet, /Dinner tomorrow: on the plan/.test(quiet) && /1 running low/.test(quiet) && !/Turkey|Eggs/.test(quiet));
await page.screenshot({ path: shots + '/ticker-private.png' });
await page.goto(base + '/settings#look'); await page.waitForTimeout(1800);
await page.locator('[data-ticker-say]').click(); await page.waitForTimeout(800);

// Less motion: nothing moves, one line at a time.
const calm = await signedIn({ reducedMotion: 'reduce' });
await calm.goto(base + '/'); await calm.waitForTimeout(1500);
say('with reduced motion nothing moves: one still line', (await calm.locator('.life-ticker-track').count()) === 0 && (await calm.locator('[data-ticker-line]').count()) === 1 && /Dinner tomorrow/.test(await calm.locator('[data-ticker-line]').innerText()));
say('and it fits 375px', await noSideways(calm));
await calm.context().close();

// Spanish.
await page.evaluate(() => localStorage.setItem('lifeis.language', 'es'));
await page.goto(base + '/'); await page.waitForTimeout(1500);
const es = (await page.locator('[data-ticker-read] li').allInnerTexts()).join(' | ');
say('in Spanish: ' + es.slice(0, 90), /Cena de mañana: Turkey and mash/.test(es) && /Se está acabando: Eggs/.test(es));
await page.screenshot({ path: shots + '/ticker-spanish.png' });
await page.evaluate(() => localStorage.removeItem('lifeis.language'));

// Off again.
await page.goto(base + '/settings#look'); await page.waitForTimeout(2500);
await page.locator('[data-ticker-box]').click({ timeout: 8000 }); await page.waitForTimeout(800);
await page.goto(base + '/'); await page.waitForTimeout(1200);
say('turned off, the line is gone', (await page.locator('[data-ticker]').count()) === 0);
say('no errors', bad.length === 0 || (console.log(JSON.stringify(bad)), false));
await browser.close();
