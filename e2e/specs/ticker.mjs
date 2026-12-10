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
say('the one-time tip is on the front page, with a 44px link and button', await page.locator('[data-ticker-tip]').isVisible()
  && (await page.locator('[data-ticker-tip-link]').boundingBox()).height >= 44 && (await page.locator('[data-ticker-tip-dismiss]').boundingBox()).height >= 44);
say('the front page fits 375px with the tip', await noSideways(page));
await page.screenshot({ path: shots + '/ticker-tip.png' });

// Something for the ticker to say.
await send(page, 'POST', '/api/kitchen/plan', { day: day(1), meal: 'dinner', title: 'Turkey and mash' });
await send(page, 'PUT', '/api/kitchen/pantry', { name: 'Eggs', quantity: 1, unit: 'dozen', low_at: 2 });

await page.locator('[data-ticker-tip-link]').click(); await page.waitForTimeout(1500);
const box = page.locator('[data-ticker-box]');
say('the tip leads to the switch in Look, and it is off', (await box.isVisible()) && !(await box.isChecked()) && (await page.locator('[data-ticker]').count()) === 0);
say('the switch row is at least 44px tall', (await box.locator('xpath=ancestor::label').boundingBox()).height >= 44);
await page.screenshot({ path: shots + '/ticker-switch.png' });
await box.click({ timeout: 5000 }).catch((e) => console.log('CLICK', e.message.slice(0, 600))); await page.waitForTimeout(1200);
const band = page.locator('[data-ticker]');
const said = await band.first().innerText();
say('turned on, the band shows the next meal and what is low: ' + said.replace(/\n/g, ' | ').slice(0, 80), /Dinner tomorrow: Turkey and mash/.test(said) && /Running low: Eggs/i.test(said));
say('it scrolls', await page.locator('.life-ticker-track').evaluate((e) => getComputedStyle(e).animationName === 'life-ticker' && getComputedStyle(e).animationPlayState === 'running'));
await page.goto(base + '/'); await page.waitForTimeout(1200);
say('on the front page the tip is gone and the band stays', (await page.locator('[data-ticker-tip]').count()) === 0 && (await band.count()) === 1);
const pause = page.locator('[data-ticker-pause]');
say('Pause is 44px tall', (await pause.boundingBox()).height >= 44);
await pause.click(); await page.waitForTimeout(300);
say('Pause stops it, and says Play', (await page.locator('.life-ticker-track').evaluate((e) => getComputedStyle(e).animationPlayState)) === 'paused' && (await pause.innerText()) === 'Play');
await pause.click(); await page.mouse.move(5, 400); await page.waitForTimeout(300);
say('Play starts it again', (await page.locator('.life-ticker-track').evaluate((e) => getComputedStyle(e).animationPlayState)) === 'running');
say('the page still fits 375px with the band moving', await noSideways(page));
await page.screenshot({ path: shots + '/ticker-running.png' });

// Less motion: nothing scrolls, one line at a time.
const calm = await signedIn({ reducedMotion: 'reduce' });
await calm.goto(base + '/'); await calm.waitForTimeout(1500);
say('with reduced motion nothing scrolls: one still line', (await calm.locator('.life-ticker-track').count()) === 0 && (await calm.locator('[data-ticker-line]').count()) === 1 && /Dinner tomorrow/.test(await calm.locator('[data-ticker-line]').innerText()));
say('and it fits 375px', await noSideways(calm));
await calm.context().close();

// Off again, and the tip does not come back.
await page.goto(base + '/settings#look'); await page.waitForTimeout(1500);
await page.waitForTimeout(1500);
await page.locator('[data-ticker-box]').click({ timeout: 8000 }); await page.waitForTimeout(800);
await page.goto(base + '/'); await page.waitForTimeout(1200);
say('turned off, the band and the tip are both gone', (await page.locator('[data-ticker]').count()) === 0 && (await page.locator('[data-ticker-tip]').count()) === 0);
say('no errors', bad.length === 0 || (console.log(bad), false));
await browser.close();
