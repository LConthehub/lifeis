// Staple meals, on a phone: a recipe carries a household star (filled when on, "Household") and a personal star
// (outline, "Mine"), told apart by words as well as shape; the list can show only starred recipes; and the week suggests
// the household's go-tos first, only when asked.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: r.status, json: r.status === 204 ? null : await r.json().catch(() => null) }; }, [method, address, body]);
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const tooSmall = async (scope) => {
  const out = [];
  for (const el of await scope.locator('button, a, input:not([type=checkbox]), select').all()) {
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    if (box && box.height < 43.5) out.push(((await el.innerText().catch(() => '')) || (await el.getAttribute('aria-label')) || 'input').slice(0, 30) + ' ' + Math.round(box.height));
  }
  return out;
};

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const ids = {};
for (const title of ['Apple crumble', 'Black bean chili', 'Cheese quesadillas']) ids[title] = (await send('POST', '/api/kitchen/recipes', { title, source_url: title === 'Black bean chili' ? 'https://www.example.com/?p=1005' : undefined })).json.id;

// ---- the recipe page: two switches, with words ----
await page.goto(base + `/recipes/${ids['Black bean chili']}`); await wait(900);
const household = page.locator('[data-star-button=household]');
const mine = page.locator('[data-star-button=mine]');
say('the recipe page has a Household switch and a Mine switch, each with its words', /Go-to for the household: off/.test(await household.innerText()) && /Star for me: off/.test(await mine.innerText()));
say('both stars are outlines while off', (await household.locator('svg').getAttribute('fill')) === 'none' && (await mine.locator('svg').getAttribute('fill')) === 'none');
const source = page.locator('[data-recipe-source]');
say('the web address is a link that shows the site name', (await source.innerText()) === 'example.com' && (await source.getAttribute('href')) === 'https://www.example.com/?p=1005' && (await source.boundingBox()).height >= 43.5);
const tops = [];
for (const name of ['Add to the week', 'Edit', 'More']) tops.push(Math.round((await page.getByRole('button', { name }).first().boundingBox()).y));
say('Add to the week, Edit and More share a row', new Set(tops).size === 1);
await page.screenshot({ path: shots + '/staples-recipe-off-375.png' });
await household.click(); await wait(700);
say('Household turns on and says so', /Go-to for the household: on/.test(await household.innerText()) && (await household.getAttribute('aria-pressed')) === 'true');
say('the household star fills when on', (await household.locator('svg').getAttribute('fill')) === 'currentColor');
await mine.click(); await wait(700);
say('Mine turns on and says so', /Star for me: on/.test(await mine.innerText()) && (await mine.getAttribute('aria-pressed')) === 'true');
say('the page says who sees each', /Star for me is only visible to you/.test(await page.locator('[data-star-buttons]').innerText()));
say('the recipe page fits 375px and its controls are 44px tall', await sideways() && (await tooSmall(page.locator('[data-star-buttons]'))).length === 0);
await page.screenshot({ path: shots + '/staples-recipe-375.png' });

// ---- the list: badges, and the starred filter ----
await send('PUT', `/api/kitchen/recipes/${ids['Cheese quesadillas']}/star`, { which: 'mine', on: true });
await page.goto(base + '/recipes'); await wait(900);
const chili = page.locator('li', { hasText: 'Black bean chili' });
say('the list shows Household and Mine on the recipe with both', /Household/.test(await chili.innerText()) && /Mine/.test(await chili.innerText()));
const quesadillas = page.locator('li', { hasText: 'Cheese quesadillas' });
say('a recipe with only a personal star shows Mine and not Household', /Mine/.test(await quesadillas.innerText()) && !/Household/.test(await quesadillas.innerText()));
say('a recipe with no star shows neither', !/Household|Mine/.test(await page.locator('li', { hasText: 'Apple crumble' }).innerText()));
const filter = page.locator('[data-starred-filter]');
say('the Starred filter says it is off', /Starred: off/.test(await filter.innerText()));
await filter.click(); await wait(900);
const titles = await page.locator('main li').allInnerTexts();
say('Starred shows only the two starred recipes', /Black bean chili/.test(titles.join()) && /Cheese quesadillas/.test(titles.join()) && !/Apple crumble/.test(titles.join()));
say('and says it is on', /Starred: on/.test(await filter.innerText()) && (await filter.getAttribute('aria-pressed')) === 'true');
{ const small = (await tooSmall(page.locator('main'))).filter((s) => !/^Download all recipes/.test(s)); say('the list fits 375px and its controls are 44px tall' + (small.length ? ': ' + small.join(', ') : ''), await sideways() && small.length === 0); }
await page.screenshot({ path: shots + '/staples-starred-375.png' });

// ---- the week: ideas only when asked, household go-tos first ----
await page.goto(base + '/week'); await wait(1200);
await page.getByRole('button', { name: '+ Add' }).first().click(); await wait(700);
const dialog = page.getByRole('dialog');
say('nothing is suggested until it is asked for', (await dialog.locator('[data-idea]').count()) === 0 && await dialog.getByRole('button', { name: 'Suggest a meal' }).isVisible());
await dialog.getByRole('button', { name: 'Suggest a meal' }).click(); await wait(700);
const ideas = await dialog.locator('[data-idea]').allInnerTexts();
say('the household go-to comes first, then the personal star, then the rest', /Black bean chili/.test(ideas[0] ?? '') && /Cheese quesadillas/.test(ideas[1] ?? '') && /Apple crumble/.test(ideas[2] ?? ''), ideas.join(' | '));
say('the suggestion list fits 375px and its buttons are 44px tall', await sideways() && (await tooSmall(dialog)).length === 0);
await dialog.locator('[data-idea]').first().click(); await wait(500);
await dialog.getByRole('button', { name: 'Add', exact: true }).click(); await wait(1000);
say('picking an idea plans that recipe', /Black bean chili/.test(await page.locator('main').innerText()));

say('no failed requests', bad.length === 0 || (console.log(bad.join('\n')), false));
await browser.close();
