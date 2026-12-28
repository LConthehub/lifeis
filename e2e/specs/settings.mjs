import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8031';
const browser = await chromium.launch({ ...browserChoice, headless: true });
const bad = [];
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const EXPECTED = ['your-name', 'life', 'parts', 'tags', 'snap', 'allergies', 'mail-page', 'look', 'reminders', 'calendar-link', 'busy-link', 'other-calendars', 'assistant', 'ai-apps', 'hide-ai', 'weather', 'mail', 'bank', 'lookups', 'recalls', 'tv-screen', 'manual-lookup', 'photos', 'media', 'recipe-web', 'idle', 'hide-now', 'password', 'security', 'single-sign-on', 'keys', 'household', 'people', 'sign-out', 'last-copy', 'your-files', 'recipe-books', 'recipes-out', 'what-sends', 'backup-copy', 'restore-backup', 'trash', 'webhooks', 'api-keys', 'homebox-in'];

async function signedIn(width, height) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.on('pageerror', (e) => bad.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') bad.push('console: ' + m.text().slice(0, 200)); });
  await page.goto(base + '/'); await page.waitForTimeout(1000);
  await page.getByRole('textbox').first().fill('ana');
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
  const dialog = page.getByRole('dialog');
  if (await dialog.isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }
  return page;
}

// ---------- a wide screen ----------
const wide = await signedIn(1200, 900);
await wide.goto(base + '/settings'); await wide.waitForTimeout(1500);
const menu = wide.getByRole('navigation', { name: 'Settings' });
const groups = await menu.getByRole('link').allInnerTexts();
say('a menu of groups beside the settings: ' + groups.map((g) => g.trim()).join(' | '), groups.length === 9);
const wideReddit = wide.locator('[data-reddit-link]').filter({ visible: true });
await wide.screenshot({ path: shots + '/settings-wide-reddit.png' });
say('"Life Is on Reddit" sits under the menu, outside it', (await wideReddit.count()) === 1 && (await menu.locator('[data-reddit-link]').count()) === 0 && (await wideReddit.getAttribute('href')) === 'https://www.reddit.com/r/lifeisliving/');
const widePolicy = wide.locator('[data-policy-link]').filter({ visible: true });
say('"Privacy policy" sits under the menu too, opening the website', (await widePolicy.count()) === 1 && (await widePolicy.getAttribute('href')) === 'https://lifeis.living/privacy');
say('the menu has AI and Your own tools as groups of their own', groups.some((g) => g.trim() === 'AI') && groups.some((g) => g.trim() === 'Your own tools'));
say('the first group shows by itself, not the whole long page', (await wide.locator('[data-settings-group] > div[id]').count()) === 8);
const found = [];
for (let i = 0; i < groups.length; i += 1) {
  await menu.getByRole('link').nth(i).click(); await wide.waitForTimeout(1200);
  found.push(...await wide.locator('[data-settings-group] > div[id]').evaluateAll((all) => all.map((d) => d.id)));
}
say('every setting from the old page is still there: ' + found.length, EXPECTED.every((id) => found.includes(id)) && found.length === EXPECTED.length);
await wide.goto(base + '/settings/connections'); await wide.waitForTimeout(1500);
const connText = await wide.locator('main').innerText();
say('Connections has no More button and no AI rows of its own', (await wide.locator('[data-settings-more]').count()) === 0 && (await wide.locator('#assistant, #ai-apps, #webhooks, #api-keys').count()) === 0 && !/AI assistant/.test(connText));
say('Connections has no row of name links at the top', (await wide.locator('[data-settings-jump]').count()) === 0);
say('Connections has small headings: ' + (await wide.locator('[data-settings-under]').allInnerTexts()).join(' | '), (await wide.locator('[data-settings-under]').allInnerTexts()).join('|') === 'Everyday|Scanning|Your own servers|Money');
say('Connections lists Recall alerts right after Email', (await wide.locator('[data-settings-group] > div[id]').evaluateAll((all) => all.map((d) => d.id))).join(',').includes('mail,recalls'));
say('What this app sends is one link to its page', await wide.locator('#what-sends a[data-what-sends]').isVisible() && (await wide.locator('#what-sends a[data-what-sends]').getAttribute('href')) === '/what-this-app-sends');
await wide.goto(base + '/settings/ai'); await wide.waitForTimeout(1500);
say('the AI group holds both parts, both start Off, and Hide AI is above them', (await wide.locator('[data-settings-group] > div[id]').evaluateAll((all) => all.map((d) => d.id))).join(',') === 'hide-ai,assistant,ai-apps' && (await wide.locator('#assistant [data-service-row]').innerText()).includes('Off') && (await wide.locator('#ai-apps [data-service-row]').innerText()).includes('Off'));
await wide.goto(base + '/settings/tools'); await wide.waitForTimeout(1500);
say('Your own tools holds webhooks and API keys', (await wide.locator('[data-settings-group] > div[id]').evaluateAll((all) => all.map((d) => d.id))).join(',') === 'webhooks,api-keys' && (await wide.locator('[data-settings-jump]').count()) === 0);
for (const old of ['assistant', 'ai-apps', 'webhooks', 'api-keys']) {
  await wide.goto(base + '/settings/connections#' + old); await wide.waitForTimeout(1800);
  const want = old === 'assistant' || old === 'ai-apps' ? 'ai' : 'tools';
  say('an old link to #' + old + ' lands in its new group: ' + new URL(wide.url()).pathname, wide.url().endsWith('/settings/' + want + '#' + old) && await wide.locator('#' + old).isVisible());
}
await wide.goto(base + '/settings/connections'); await wide.waitForTimeout(1500);
const rowFirst = wide.locator('[data-service-row]').first();
say('a row shows its describing line only when open', (await rowFirst.locator('[data-service-line]').count()) === 0 || !(await rowFirst.locator('[data-service-line]').first().isVisible()));
await rowFirst.locator('button').first().click(); await wide.waitForTimeout(600);
say('and the line shows once the row is open', await rowFirst.locator('[data-service-line]').first().isVisible());
await wide.screenshot({ path: shots + '/settings-wide.png', fullPage: true });
await wide.goto(base + '/settings/home'); await wide.waitForTimeout(1200);
say('another long group still has links to its parts at the top', (await wide.locator('[data-settings-jump]').getByRole('link').count()) >= 5);
await wide.locator('[data-settings-jump]').getByRole('link', { name: 'Tags' }).click(); await wide.waitForTimeout(1200);
say('a link there goes to that part', wide.url().endsWith('/settings/home#tags') && await wide.locator('#tags').isVisible());
await wide.getByLabel('Find a setting').fill('ollama');
const hit = wide.locator('[data-settings-groups]').getByRole('button', { name: /AI assistant/ });
say('the search finds a setting by what it is about', await hit.isVisible());
await hit.click(); await wide.waitForTimeout(1500);
say('and goes to it: ' + new URL(wide.url()).pathname + new URL(wide.url()).hash, wide.url().endsWith('/settings/ai#assistant') && await wide.locator('#assistant').isVisible());
await wide.goto(base + '/settings#calendar-link'); await wide.waitForTimeout(1500);
say('an old link to a section still finds it: ' + new URL(wide.url()).pathname, wide.url().includes('/settings/calendars#calendar-link') && await wide.locator('#calendar-link').isVisible());

// A name of their own: kept, trimmed, limited to 40, and empty goes back to the sign-in name.
await wide.goto(base + '/settings'); await wide.waitForTimeout(1200);
const nameBox = wide.locator('#your-name');
await nameBox.locator('input').fill('  ' + 'x'.repeat(60) + '  ');
say('the name box stops at 40 characters', (await nameBox.locator('input').inputValue()).length === 40);
await nameBox.locator('input').fill('  Sam  ');
await nameBox.getByRole('button', { name: 'Save' }).click(); await wide.waitForTimeout(900);
say('a saved name is trimmed and kept: ' + await nameBox.locator('input').inputValue(), (await nameBox.locator('input').inputValue()) === 'Sam');
say('the sign-in name is still shown as it was', /Signed in as\s+ana/.test((await wide.locator('main').innerText()).replace(/\s+/g, ' ')));
await wide.reload(); await wide.waitForTimeout(1200);
say('it is still there after a reload', (await wide.locator('#your-name input').inputValue()) === 'Sam');
await wide.locator('#your-name input').fill('   ');
await wide.locator('#your-name').getByRole('button', { name: 'Save' }).click(); await wide.waitForTimeout(900);
say('empty goes back to the sign-in name', /uses your sign-in name/.test(await wide.locator('#your-name').innerText()));

// ---------- a phone ----------
const phone = await signedIn(390, 844);
await phone.goto(base + '/settings'); await phone.waitForTimeout(1500);
const list = phone.locator('[data-settings-groups]');
say('on a phone, a list of groups to tap into', (await list.getByRole('link').count()) === 9 && /\bAI\b/.test(await list.innerText()) && (await phone.locator('[data-settings-group] > div[id]').isVisible().catch(() => false)) === false);
const phoneReddit = phone.locator('[data-reddit-link]').filter({ visible: true });
say('on a phone, "Life Is on Reddit" under the list of groups, opening r/lifeisliving in the browser', (await phoneReddit.count()) === 1 && (await phoneReddit.getAttribute('href')) === 'https://www.reddit.com/r/lifeisliving/' && (await phoneReddit.getAttribute('target')) === '_blank' && /Life Is on Reddit/.test(await phoneReddit.innerText()));
const phonePolicy = phone.locator('[data-policy-link]').filter({ visible: true });
say('on a phone, "Privacy policy" under it, tall enough to tap', (await phonePolicy.count()) === 1 && (await phonePolicy.getAttribute('href')) === 'https://lifeis.living/privacy' && (await phonePolicy.getAttribute('target')) === '_blank' && (await phonePolicy.boundingBox()).height >= 44);
await phone.screenshot({ path: shots + '/settings-phone-list.png' });
await phone.screenshot({ path: shots + '/settings-phone-reddit.png', fullPage: true });
await phone.evaluate(() => window.localStorage.setItem('lifeis.language', 'es')); await phone.reload(); await phone.waitForTimeout(1800);
say('in Spanish the link reads "Life Is en Reddit"', /Life Is en Reddit/.test(await phone.locator('[data-reddit-link]').filter({ visible: true }).innerText()));
say('and the privacy policy reads "Política de privacidad"', /Política de privacidad/.test(await phonePolicy.innerText()));
await phone.screenshot({ path: shots + '/settings-phone-reddit-es.png', fullPage: true });
await phone.evaluate(() => window.localStorage.setItem('lifeis.language', 'en')); await phone.reload(); await phone.waitForTimeout(1800);
await list.getByRole('link', { name: /Account/ }).click(); await phone.waitForTimeout(1500);
say('tapping one opens it, with a way back', /Password/.test(await phone.locator('main').innerText()) && await phone.getByRole('link', { name: '‹ All settings' }).isVisible());
await phone.screenshot({ path: shots + '/settings-phone-group.png' });
const width = await phone.evaluate(() => document.documentElement.scrollWidth);
say('nothing runs off the side of the phone: ' + width, width <= 390);
await phone.getByRole('link', { name: '‹ All settings' }).click(); await phone.waitForTimeout(800);
say('and back to the list', await list.isVisible());
await phone.goto(base + '/settings/connections'); await phone.waitForTimeout(1500);
say('on a phone Connections has no row of links to its parts', (await phone.locator('[data-settings-jump]').count()) === 0);
await phone.goto(base + '/settings/home'); await phone.waitForTimeout(1500);
const chips = await phone.locator('[data-settings-jump] a').evaluateAll((all) => all.map((a) => a.getBoundingClientRect().height));
say('on a phone the links to the parts of a long group are big enough to tap: ' + chips.join(','), chips.length >= 5 && chips.every((h) => h >= 44));
const rowH = await (async () => { await phone.goto(base + '/settings/connections'); await phone.waitForTimeout(1500); return phone.locator('[data-service-row] h3 > button').first().evaluate((b) => b.getBoundingClientRect().height); })();
say('a closed row is at least 52px tall: ' + rowH, rowH >= 51.5);
say('and nothing runs off the side: ' + await phone.evaluate(() => document.documentElement.scrollWidth), (await phone.evaluate(() => document.documentElement.scrollWidth)) <= 390);
await phone.screenshot({ path: shots + '/settings-phone-connections.png' });
await phone.goto(base + '/settings/ai'); await phone.waitForTimeout(1500);
await phone.screenshot({ path: shots + '/settings-phone-ai.png' });

// ---------- one opened service row, light and dark: one box (the group card), no boxes inside it ----------
for (const scheme of ['light', 'dark']) {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, colorScheme: scheme });
  const flat = await context.newPage();
  flat.on('pageerror', (e) => bad.push(e.message));
  await flat.goto(base + '/'); await flat.waitForTimeout(1000);
  await flat.getByRole('textbox').first().fill('ana');
  await flat.locator('input[type=password]').fill(PASS);
  await flat.getByRole('button', { name: /Make my account|Sign in/ }).click(); await flat.waitForTimeout(2000);
  const setup = flat.getByRole('dialog');
  if (await setup.isVisible().catch(() => false)) { await setup.getByRole('button', { name: 'Set up Life Is' }).click(); await flat.waitForTimeout(1500); }
  await flat.goto(base + '/settings/tools#api-keys'); await flat.waitForTimeout(2000);
  const row = flat.locator('#api-keys [data-service-row]');
  await row.getByRole('button', { name: 'Make an API key' }).click(); await flat.waitForTimeout(600);
  say(`${scheme}: the API keys row opens by its link and shows the make-a-key form`, await row.locator('form').first().isVisible().catch(() => false));
  // Inside the one group card, nothing wears a border all round, a ring or rounded corners as a box of its own (controls and warnings excepted).
  const boxes = await row.evaluate((el) => [...el.querySelectorAll('li, form, section, div')].filter((n) => {
    if (n.querySelector('input, select, textarea') === null && n.tagName !== 'FORM' && n.tagName !== 'LI') return false;
    const s = getComputedStyle(n);
    const all = ['Top', 'Right', 'Bottom', 'Left'].every((d) => parseFloat(s['border' + d + 'Width']) > 0);
    return all && n.dataset.newApiKey === undefined;
  }).length);
  say(`${scheme}: no bordered box inside the API keys row: ${boxes}`, boxes === 0);
  say(`${scheme}: nothing runs off the side: ${await flat.evaluate(() => document.documentElement.scrollWidth)}`, (await flat.evaluate(() => document.documentElement.scrollWidth)) <= 393);
  await flat.locator('#api-keys').scrollIntoViewIfNeeded();
  await flat.screenshot({ path: `${shots}/settings-flat-open-${scheme}.png` });
  await context.close();
}
console.log(bad.length ? 'PROBLEMS SEEN:\n' + [...new Set(bad)].join('\n') : 'no page errors');
await browser.close();
