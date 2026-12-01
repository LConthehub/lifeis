// Clearing the screen in the phone app's own pages (dist-device), keeping everything on the phone: no sign-in, so nothing is
// signed out and the idle clearing does not run. Hide now only covers the screen, says so, stays covered after the app is
// closed and opened again, and has one button, "Show Life Is". Also "Say what each thing is" for this phone in Settings and in
// the Privacy check-up.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: 'light', hasTouch: true, deviceScaleFactor: 2 });
await context.clock.install({ time: new Date() });
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
page.on('dialog', (d) => d.accept());
const body = () => page.locator('body').innerText().then(flat);
const requests = [];
page.on('request', (r) => { if (r.url().includes('/api/auth/') && /logout|active/.test(r.url())) requests.push(r.url()); });

await page.goto(base + '/'); await wait(1500);
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
const dialog = page.getByRole('dialog');
await dialog.waitFor({ timeout: 6000 }).catch(() => {});
if (await dialog.isVisible().catch(() => false)) {
  for (let i = 0; i < 3 && !(await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false)) && await dialog.getByRole('button', { name: 'Next', exact: true }).isVisible().catch(() => false); i += 1) {
    await dialog.getByRole('button', { name: 'Next', exact: true }).click(); await wait(800);
  }
  if (await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Choose everything myself' }).click(); await wait(800); }
  await dialog.getByText('Food', { exact: true }).first().click();
  await dialog.getByText('Projects', { exact: true }).first().click();
  await dialog.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
}
// Something kept on the phone, to see it is all still there afterwards.
await page.goto(base + '/groceries'); await wait(1200);
const adder = page.getByPlaceholder(/milk|add|what/i).first();
await adder.fill('Oat milk'); await adder.press('Enter'); await wait(1000);
await page.evaluate(() => window.lifeisDevice?.saved?.());

// ---- Settings ----
await page.goto(base + '/settings/account'); await wait(1400);
const box = page.locator('[data-hide-now-setting]');
check('the phone app has the Hide now choice, off to begin with', await box.isVisible() && !(await box.isChecked()));
check('it says plainly that it only covers the screen', /Hide only covers the screen\. Anyone with this phone can uncover it with one tap\./.test(flat(await page.locator('[data-hide-now-says]').innerText())));
check('there is no idle sign-out here (nobody signs in)', !/Sign out after this long/.test(await body()));
await box.check(); await wait(300);
check('Hide is in the header on every page', await (async () => { for (const to of ['/', '/calendar', '/groceries']) { await page.goto(base + to); await wait(800); if (!(await page.getByRole('button', { name: 'Hide now' }).isVisible())) return false; } return true; })());

// ---- the idle time does not apply ----
await context.clock.fastForward('59:00'); await context.clock.fastForward('59:00'); await wait(600);
check('left alone for two hours, nothing is cleared and nothing says it will be', !(await page.locator('[data-idle-notice]').count()) && await page.locator('header').count() === 1);
check('nothing was sent to a server to say the person was there', requests.length === 0, requests.join(', '));

// ---- Hide ----
await page.goto(base + '/groceries'); await wait(900);
await page.getByRole('button', { name: 'Hide now' }).click(); await wait(300);
check('Hide covers the screen with one button, "Show Life Is", and nothing else', (await body()) === 'Show Life Is', await body());
check('the tab title is plain', (await page.title()) === 'Page');
check('nothing was asked of a server (there is none)', requests.length === 0);
await page.reload(); await wait(1800);
check('after the app is closed and opened again it is still covered', (await body()) === 'Show Life Is' && (await page.title()) === 'Page');
await page.getByRole('button', { name: 'Show Life Is' }).click(); await wait(1500);
check('Show Life Is brings it back, with everything kept on the phone still there', /Oat milk/.test(await body()) && await page.locator('header').count() === 1);
check('and the title is back', (await page.title()) !== 'Page', await page.title());

// ---- Esc three times ----
for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await wait(120); }
await wait(300);
check('Esc three times covers it here too', (await body()) === 'Show Life Is');
await page.getByRole('button', { name: 'Show Life Is' }).click(); await wait(1200);

// ---- the reminder choice and the Privacy check-up ----
await page.goto(base + '/settings/reminders'); await wait(1500);
const say = page.locator('[data-say=phone]');
check('"On this phone" has "Say what each thing is", off to begin with', await say.isVisible() && !(await say.getByRole('checkbox').isChecked()));
check('and says what the lock screen shows', /The lock screen shows only how many things are due\./.test(flat(await say.innerText())));
await say.getByRole('checkbox').check(); await wait(800);
check('checked, it says the lock screen shows what each thing is', /The lock screen shows what each thing is\. Anyone who can see your screen can read it\./.test(flat(await say.innerText())));
// (The phone's own database answers the pages' own requests, not a plain fetch, so "kept" is seen by opening the page again.)
await page.reload(); await wait(1500);
check('and it is kept', await page.locator('[data-say=phone]').getByRole('checkbox').isChecked());
await page.goto(base + '/privacy-check'); await wait(1500);
await page.goto(base + '/settings/reminders'); await wait(1200);
await page.locator('[data-reminders]').getByRole('button', { name: 'Turn on' }).first().click(); await wait(800);
await page.goto(base + '/privacy-check'); await wait(1500);
check('with this phone on and saying what each thing is, the check-up says so', /Says what each thing is, such as the name of a thing, a checkup or a step\. Anyone who sees the lock screen can read it\./.test(flat(await page.locator('[data-part=reminders]').innerText())));
await page.goto(base + '/settings/reminders'); await wait(1200);
await page.locator('[data-say=phone]').getByRole('checkbox').uncheck(); await wait(800);
await page.goto(base + '/privacy-check'); await wait(1500);
check('turned back off, it says only how many things are due, and a timer says only that it is done', /Says only how many things are due\. A cooking timer says only that a timer is done\./.test(flat(await page.locator('[data-part=reminders]').innerText())));
check('the Hide now line says it only covers', /It only covers: anyone with this phone can uncover it\./.test(flat(await page.locator('[data-part=screen]').innerText())));
await browser.close();
