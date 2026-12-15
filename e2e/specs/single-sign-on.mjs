// Single sign-on, with a stand-in sign-in provider (e2e/fixtures/oidc.mjs). The admin sets it up in Settings > Account &
// sign-in and turns it on, links their own account, signs out and back in with the provider's button, and someone the
// admin never added is turned away. At phone width (375px), with pictures of the sign-in page and the Settings section.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PROVIDER = 'http://127.0.0.1:8111';
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
const outside = new Set();
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(base).origin && u.origin !== PROVIDER && u.protocol.startsWith('http')) outside.add(u.host); });
page.on('response', (r) => { if (r.url().startsWith(base) && r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('/api/auth/status')) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const tooSmall = async (scope) => {
  const small = [];
  for (const el of await page.locator(scope).locator('button, input:not([type=radio]):not([type=checkbox]), a, label:has(input[type=radio]), label:has(input[type=checkbox])').all()) {
    if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label')) || (await el.getAttribute('name'))); }
  }
  return small;
};
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const whoAmI = () => page.evaluate(async () => (await (await fetch('/api/auth/status')).json()).user?.username ?? null);
const signOut = async () => { await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST' })); await page.goto(base + '/'); await wait(1000); };
/** At the stand-in provider's page: type a username and press Continue (or Cancel). */
const atProvider = async (username, go = 'Continue') => {
  await page.waitForURL((u) => u.origin === PROVIDER, { timeout: 10_000 });
  await page.getByLabel('Username').fill(username);
  await page.getByRole('button', { name: go }).click();
  await page.waitForURL((u) => u.toString().startsWith(base), { timeout: 10_000 }); await wait(1500);
};
const card = page.locator('[data-single-sign-on]');

await page.goto(base + '/'); await wait();
say('the sign-in page has no provider button while it is off', (await page.locator('[data-sso-button]').count()) === 0);
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await wait(1500);

// ---------- The admin sets it up ----------
await page.goto(base + '/settings/account#single-sign-on'); await wait(1500);
let t = await card.innerText();
say('it starts off, and says only the admin can change it', /Off\. Only you, the admin, can change this\./.test(t));
say('it says what it sends, and to whom, before it is turned on', /asks your sign-in provider who they are/.test(t) && /Nothing else is sent, and nothing is sent while it is off\./.test(t));
say('this Life Is\'s address is filled in, and the redirect address is shown to copy', (await card.getByLabel("This Life Is's address").inputValue()).startsWith('http') && t.includes('/api/auth/sso/callback'));
say('How this works starts closed', !(await card.locator('[data-how]').evaluate((d) => d.open)));
await card.getByLabel("Provider's address").fill(PROVIDER);
await card.getByLabel('Client ID').fill('lifeis');
await card.getByLabel('Client secret').fill('stand-in-secret');
await card.getByLabel('Button words (optional)').fill('Home ID');
await card.getByRole('button', { name: 'Turn on' }).click(); await wait(1500);
t = await card.innerText();
say('it turns on after asking the provider about itself', /Saved\. Single sign-on is on\./.test(t) && /On\. Only you, the admin, can change this\./.test(t));
say('the secret is not shown back', !(await page.content()).includes('stand-in-secret'));
say('controls in the section are at least 44px tall: ' + JSON.stringify(await tooSmall('[data-single-sign-on]')), (await tooSmall('[data-single-sign-on]')).length === 0);
say('no sideways scroll at 375px', await noSideways());
await card.screenshot({ path: `${shots}/sso-settings-375.png` });

// ---------- The admin links their own account ----------
await card.getByRole('button', { name: 'Link' }).click();
await atProvider('admin-at-provider');
say('it comes back to Settings, linked', page.url().includes('/settings/account') && /Your sign-in provider account is linked\./.test(await card.innerText()) && /Your account is linked to Home ID\./.test(await card.innerText()));
say('the code is gone from the address', !page.url().includes('sso='));
await card.locator('[data-sso-link]').screenshot({ path: `${shots}/sso-linked-375.png` });

// ---------- Signing in with the provider ----------
await signOut();
const button = page.locator('[data-sso-button]');
say('the sign-in page offers the provider', (await button.innerText()).trim() === 'Sign in with Home ID');
say('the button is at least 44px tall, with no sideways scroll', (await button.boundingBox()).height >= 43.5 && await noSideways());
await page.locator('main').screenshot({ path: `${shots}/sso-sign-in-375.png` });
await button.click();
await atProvider('admin-at-provider');
say('it comes back signed in as the admin', (await whoAmI()) === 'trial' && new URL(page.url()).pathname === '/');

// ---------- Someone the admin never added ----------
await signOut();
await page.locator('[data-sso-button]').click();
await atProvider('stranger');
t = await page.locator('main').innerText();
say('someone not added is turned away, and told why', (await whoAmI()) === null && /There's no Life Is account for you yet\. Ask the admin to add you, then sign in\./.test(t));
await page.locator('main').screenshot({ path: `${shots}/sso-not-added-375.png` });

// ---------- Cancelled at the provider ----------
await page.locator('[data-sso-button]').click();
await atProvider('stranger', 'Cancel');
say('a sign-in cancelled at the provider says so', /didn't let that sign-in finish/.test(await page.locator('main').innerText()));

// ---------- The password still works, and it can be turned off ----------
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await wait(1500);
say('the password still works', (await whoAmI()) === 'trial');
await page.goto(base + '/settings/account#single-sign-on'); await wait(1500);
await card.getByRole('button', { name: 'Turn off' }).click(); await wait(1000);
say('it turns off', /Saved\. Single sign-on is off\./.test(await card.innerText()));
await signOut();
say('the sign-in page no longer offers it', (await page.locator('[data-sso-button]').count()) === 0);

say('nothing was asked of anywhere but Life Is and the provider: ' + JSON.stringify([...outside]), outside.size === 0);
say('no errors: ' + JSON.stringify(bad), bad.length === 0);
await browser.close();
