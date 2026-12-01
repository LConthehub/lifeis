// The shared list of kinds and "Safe for", clicked through on a 375px phone: the picker that replaces the kind <select> (groups, the
// three levels, opening to the current choice, search, a hidden group found by search, a private kind, a ready-made kind made once
// and only once after a double tap, a kind of the person's own, Escape and Close, focus coming back, the form keeping what was typed,
// 44px rows, no sideways scroll at 375 and 820x375, the keyboard, dark mode, contrast); then Cookware, whose cast iron details show
// only for cast iron and come back with their values; then Safe for (every answer starts at Not sure, a Yes with its temperature and
// note, changing it, an edit that leaves it alone, "microwave safe" searched in Things and everywhere, and nothing found); then the
// recipe picker in Week. Sample things only.
// Pictures (375px, twice the pixels) in e2e/shots: kinds-1-groups, kinds-2-sewing-open, kinds-3-search, safe-1-page, safe-2-form,
// recipe-picker, kinds-dark, kinds-setup (all -375) and kinds-sideways-820.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
import { SHEET, makeKind } from '../pick-kind.mjs';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8021';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 600) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = (look = 'light', size = { width: 375, height: 812 }) => browser.newContext({ viewport: size, colorScheme: look, hasTouch: true, deviceScaleFactor: 2 });
const watch = (page, who) => {
  page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message));
  page.on('dialog', (d) => d.accept());
};
async function signIn(page) {
  await page.goto(base + '/'); await wait(1000);
  await page.getByRole('textbox').first().fill('trial');
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2000);
}
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const sheetOf = (page) => page.getByRole('dialog', { name: SHEET });
const formOf = (page) => page.getByRole('dialog', { name: 'Add a thing' });
const searchOf = (sheet) => sheet.getByLabel('Search the kinds of things');
const focusedIs = (page, selector) => page.evaluate((s) => Boolean(document.activeElement && document.activeElement.matches(s)), selector);
/** The words in a dialog, against what is behind them, at 4.5 to 1 (3 to 1 for large words): the same rule accessibility.mjs holds every page to. */
const weak = (page, name) => page.evaluate((label) => {
  const root = document.querySelector(`[role="dialog"][aria-label="${label}"]`);
  const parse = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const back = (el) => {
    const chain = [];
    for (let e = el; e; e = e.parentElement) chain.unshift(e);
    let c = { r: 255, g: 255, b: 255, a: 1 };
    for (const e of chain) { const bg = parse(getComputedStyle(e).backgroundColor); if (bg && bg.a > 0) c = over(bg, c); }
    return c;
  };
  const bad = [];
  for (const el of root.querySelectorAll('*')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own || !el.getClientRects().length) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || Number(style.opacity) < 1 && Number(style.opacity) > 0.5) continue;
    const fg = parse(style.color);
    if (!fg) continue;
    const bg = back(el);
    const r = ratio(over(fg, bg), bg);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (r < (large ? 3 : 4.5)) bad.push(`${el.textContent.trim().slice(0, 24)} ${r.toFixed(2)}`);
  }
  return bad;
}, name);
const smallRows = (sheet) => sheet.locator('[data-kind-key], [data-open-key], button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => `${e.textContent.trim().slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}px`));

// ---------- one sign-in; the person has chosen Sewing, so Arts and crafts shows, but Car, Garden, Outdoors and the rest do not ----------
const phone = await context();
const page = await phone.newPage();
watch(page, 'phone');
const made = [];
page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/things/catalog/make')) made.push(r.postData()); });
await signIn(page);
const areas = (await api(page, 'GET', '/api/life')).json.areas;
await api(page, 'PUT', '/api/life', { areas: [...new Set([...(areas ?? []), 'sewing'])] });

// ---------- Things with nothing in it: the first step, and why ----------
await page.goto(base + '/things'); await wait(1200);
let main = await page.locator('main').innerText();
check('with no things the page says the first step and why, and has the add button', /Add the first thing you keep/.test(main) && await page.getByRole('button', { name: '+ Add' }).isVisible(), main.slice(0, 200));
check('the ready-made sets are gone', !/Ready-made|ready-made sets/.test(main));

// ---------- the picker, opened over the form ----------
await page.getByRole('button', { name: '+ Add' }).click(); await wait(600);
const form = formOf(page);
await form.getByLabel('What *').fill('Blue spool');
const opener = form.locator('[data-picker-button]').first();
check('closed, the picker is a button that says what it opens', /Choose a kind of thing/.test(await opener.innerText()) && (await opener.getAttribute('aria-haspopup')) === 'dialog');
await opener.click(); await wait(800);
let sheet = sheetOf(page);
check('it opens its own dialog, over the form', await sheet.isVisible() && await form.isVisible());
const groupNames = await sheet.locator('[data-open-key^="g:"]').evaluateAll((els) => els.map((e) => e.querySelector('span').textContent.trim()));
check('it opens on the shown groups only', groupNames.join('|') === 'Arts and crafts|Kitchen|Home', groupNames.join('|'));
const arts = sheet.locator('[data-open-key="g:arts"]');
check('each group says how many choices are inside it', /1/.test(await arts.innerText()) && (await arts.getAttribute('aria-expanded')) === 'false', await arts.innerText());
check('the search box has its hint', (await searchOf(sheet).getAttribute('placeholder')) === 'Search, like thread or tent');
check('no picture or emoji in the picker', !/\p{Extended_Pictographic}/u.test((await sheet.innerText()).replace(/[✓›⌄×]/g, '')));
check('every row is at least 44px tall, and nothing slides sideways (groups)', (await smallRows(sheet)).length === 0 && (await sideways(page)) <= 0, (await smallRows(sheet)).join('; '));
await page.screenshot({ path: `${shots}/kinds-1-groups-375.png` });

// Three levels at most: group, section, kind.
await arts.click(); await wait(300);
check('a group opens its sections in place', (await arts.getAttribute('aria-expanded')) === 'true' && await sheet.locator('[data-open-key="s:arts/sewing"]').isVisible());
check('only the sections that are shown (Sewing) are there', (await sheet.locator('[data-open-key^="s:arts/"]').count()) === 1);
await sheet.locator('[data-open-key="s:arts/sewing"]').click(); await wait(300);
check('a section opens its kinds, and kinds open nothing more', await sheet.locator('[data-kind-key="sewing.thread"]').isVisible() && (await sheet.locator('[data-kind-key] [data-open-key], [data-kind-key][aria-expanded]').count()) === 0);
check('every row is at least 44px tall with a group and a section open', (await smallRows(sheet)).length === 0, (await smallRows(sheet)).join('; '));
await sheet.locator('[data-kind-key="sewing.thread"]').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${shots}/kinds-2-sewing-open-375.png` });

// A tap makes the kind first. A double tap makes it once.
check('nothing was made before a tap', made.length === 0 && (await api(page, 'GET', '/api/things/kinds')).json.length === 0);
await sheet.locator('[data-kind-key="sewing.thread"]').dblclick(); await wait(1500);
check('a double tap made Thread once, and only once', made.length === 1 && (await api(page, 'GET', '/api/things/kinds')).json.filter((k) => k.name === 'Thread').length === 1, `${made.length} requests`);
check('the choice closed only the picker', (await sheet.count()) === 0 && await form.isVisible());
check('the form kept what was typed', (await form.getByLabel('What *').inputValue()) === 'Blue spool');
check('the button shows the choice, and has focus again', /Thread/.test(await opener.innerText()) && await focusedIs(page, '[data-picker-button]'));

// Reopened, it opens to the current choice, marked, and in view.
await opener.click(); await wait(800);
sheet = sheetOf(page);
const current = sheet.locator('[data-current]');
check('reopened, it opens to the current choice, which is marked for a screen reader and by a check mark', await current.isVisible() && /Thread/.test(await current.innerText()) && /current choice/.test(await current.innerText()) && /✓/.test(await current.innerText()));
const inView = await current.evaluate((el) => { const list = el.closest('[data-picker-list]').getBoundingClientRect(); const r = el.getBoundingClientRect(); return r.top >= list.top - 1 && r.bottom <= list.bottom + 1; });
check('and it is scrolled into view', inView);
check('its group and section are open', (await sheet.locator('[data-open-key="g:arts"]').getAttribute('aria-expanded')) === 'true' && (await sheet.locator('[data-open-key="s:arts/sewing"]').getAttribute('aria-expanded')) === 'true');

// Escape closes only the picker. So does Close.
await page.keyboard.press('Escape'); await wait(500);
check('Escape closes the picker and not the form behind it', (await sheet.count()) === 0 && await form.isVisible() && (await form.getByLabel('What *').inputValue()) === 'Blue spool');
check('and focus goes back to the button', await focusedIs(page, '[data-picker-button]'));
await opener.click(); await wait(600);
await sheetOf(page).getByRole('button', { name: 'Close' }).click(); await wait(400);
check('the Close button closes only the picker, and focus goes back', (await sheetOf(page).count()) === 0 && await form.isVisible() && await focusedIs(page, '[data-picker-button]'));

// ---------- the keyboard ----------
await opener.focus(); await page.keyboard.press('Enter'); await wait(600);
sheet = sheetOf(page);
check('Enter on the button opens the picker', await sheet.isVisible());
let trapped = true;
for (let n = 0; n < 40; n += 1) { await page.keyboard.press('Tab'); if (!(await sheet.evaluate((el) => el.contains(document.activeElement)))) { trapped = false; break; } }
check('Tab stays inside the picker, never reaching the form behind it', trapped);
await sheet.locator('[data-open-key="g:kitchen"]').focus(); await page.keyboard.press(' '); await wait(300);
check('Space opens a group, and it says so (aria-expanded)', (await sheet.locator('[data-open-key="g:kitchen"]').getAttribute('aria-expanded')) === 'true');
await searchOf(sheet).focus(); await page.keyboard.type('zipper'); await wait(400);
check('typing keeps focus in the search box', await focusedIs(page, 'input[aria-label="Search the kinds of things"]'));
await page.keyboard.press('Tab'); await wait(100);
check('Tab goes to the first match', await focusedIs(page, '[data-kind-key="sewing.zippers"]'));
await page.keyboard.press('Enter'); await wait(1500);
check('Enter picks it, which makes Zippers, closes the picker and returns focus', (await sheetOf(page).count()) === 0 && /Zippers/.test(await opener.innerText()) && await focusedIs(page, '[data-picker-button]') && made.length === 2);

// ---------- search ----------
await opener.click(); await wait(800);
sheet = sheetOf(page);
await searchOf(sheet).fill('notions'); await wait(300);
let first = sheet.locator('[data-kind-key="sewing.thread"]');
check('searching "notions" finds Thread, with its path under it', await first.isVisible() && /Arts and crafts › Sewing/.test(await first.innerText()));
await searchOf(sheet).fill('thread'); await wait(300);
check('the typed words are marked in the label', (await sheet.locator('mark').count()) > 0 && (await sheet.locator('mark').first().innerText()).toLowerCase() === 'thread');
check('a name that is exactly there offers no second one', (await sheet.locator('[data-make-own]').count()) === 0);
await searchOf(sheet).fill('thre'); await wait(300);
check('matches that are not exactly the name still offer to make a kind called that', await sheet.locator('[data-make-own]').isVisible() && /Make a kind called "thre"/.test(await sheet.locator('[data-make-own]').innerText()));
check('typing kept focus in the search box', await focusedIs(page, 'input[aria-label="Search the kinds of things"]'));
await searchOf(sheet).fill('thread'); await wait(300);
check('every row is at least 44px tall in the results', (await smallRows(sheet)).length === 0, (await smallRows(sheet)).join('; '));
await page.screenshot({ path: `${shots}/kinds-3-search-375.png` });
await searchOf(sheet).fill('tent'); await wait(300);
const tents = sheet.locator('[data-kind-key="camping.tents"]');
check('a group that is not shown (Outdoors) is found by search', await tents.isVisible() && /Outdoors › Camping/.test(await tents.innerText()), await sheet.innerText());
await searchOf(sheet).fill('xyzzy widgets'); await wait(300);
const none = await sheet.innerText();
check('nothing found: one short line, and a link to make that kind', /Nothing on the list is called that\./.test(none) && /Make a kind called "xyzzy widgets"/.test(none));
// A ready-made kind that cannot be made says what happened, and the picker stays open.
await page.route('**/api/things/catalog/make', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
await searchOf(sheet).fill('rifle'); await wait(300);
const gun = sheet.locator('[data-kind-key="hunting.firearms"]');
check('a hunting kind is found by search, and says it is private', await gun.isVisible() && /Private to you/.test(await gun.innerText()), await gun.innerText().catch(() => ''));
await gun.click(); await wait(1000);
check('if making fails it says what happened and what to do, and stays open', await sheet.isVisible() && /Couldn't make that kind\. Check your connection and tap it again\./.test(await sheet.innerText()));
await page.unroute('**/api/things/catalog/make');
await gun.click(); await wait(1500);
const kindsNow = (await api(page, 'GET', '/api/things/kinds')).json;
check('tapped again, Firearms is made, private, and chosen', (await sheetOf(page).count()) === 0 && /Firearms/.test(await opener.innerText()) && kindsNow.find((k) => k.name === 'Firearms')?.guard === 'firearm');
check('the form kept its name, and shows the gun records', (await form.getByLabel('What *').inputValue()) === 'Blue spool' && await form.locator('[data-gun-records]').isVisible());
await opener.click(); await wait(800);
await searchOf(sheetOf(page)).fill('xyzzy widgets'); await wait(300);
await sheetOf(page).locator('[data-make-own]').click(); await wait(1500);
const own = (await api(page, 'GET', '/api/things/kinds')).json.find((k) => k.name === 'xyzzy widgets');
check('"Make a kind called" makes the kind and picks it', Boolean(own) && own.ready === null && /xyzzy widgets/.test(await opener.innerText()));
await opener.click(); await wait(800);
check('their own kinds are under "Your own", after the groups', (await sheetOf(page).locator('[data-open-key="own"]').count()) === 1 && /Your own/.test(await sheetOf(page).innerText()));
check('and "Make your own kind" is at the end', await sheetOf(page).locator('[data-make-your-own]').isVisible());
await page.keyboard.press('Escape'); await wait(400);
await form.getByRole('button', { name: 'Close' }).click(); await wait(500);
check('the form closes only when it is closed itself', (await formOf(page).count()) === 0);

// ---------- 820x375, sideways ----------
const wide = await context('light', { width: 820, height: 375 });
const side = await wide.newPage();
watch(side, 'sideways');
await signIn(side);
await side.goto(base + '/things'); await wait(1200);
await side.getByRole('button', { name: '+ Add' }).click(); await wait(600);
await formOf(side).locator('[data-picker-button]').first().click(); await wait(800);
const sideSheet = sheetOf(side);
const box = await sideSheet.boundingBox();
const title = await sideSheet.getByRole('heading', { name: SHEET }).boundingBox();
const bar = await searchOf(sideSheet).boundingBox();
check('sideways: the title and the search box stay in view, and the sheet fits the screen', box.y >= 0 && box.y + box.height <= 375.5 && title.y >= 0 && bar.y + bar.height <= 375.5, JSON.stringify({ box, title, bar }));
await sideSheet.locator('[data-open-key="g:kitchen"]').click(); await wait(300);
check('sideways: the list scrolls inside, and rows are at least 44px', (await sideSheet.locator('[data-picker-list]').evaluate((el) => el.scrollHeight >= el.clientHeight)) && (await smallRows(sideSheet)).length === 0 && (await sideways(side)) <= 0);
await side.screenshot({ path: `${shots}/kinds-sideways-820.png` });
await wide.close();

// ---------- dark mode ----------
const night = await context('dark');
const dark = await night.newPage();
watch(dark, 'dark');
await signIn(dark);
await dark.goto(base + '/things'); await wait(1200);
await dark.getByRole('button', { name: '+ Add' }).click(); await wait(600);
await formOf(dark).locator('[data-picker-button]').first().click(); await wait(800);
await sheetOf(dark).locator('[data-open-key="g:arts"]').click(); await wait(300);
await searchOf(sheetOf(dark)).fill('thread'); await wait(300);
const darkWeak = await weak(dark, SHEET);
check('dark mode: every word in the picker passes the contrast rule (the search result, its path and the marked words)', darkWeak.length === 0, darkWeak.join('; '));
await dark.screenshot({ path: `${shots}/kinds-dark-375.png` });
await searchOf(sheetOf(dark)).fill('');
await sheetOf(dark).locator('[data-kind-key="sewing.thread"]').first().scrollIntoViewIfNeeded().catch(() => {});
await night.close();
const lightWeak = await weak(page, 'Add a thing').catch(() => []);
check('light mode: the form passes the same rule', lightWeak.length === 0, lightWeak.join('; '));

// ---------- Cookware: cast iron details show only for cast iron ----------
await page.goto(base + '/things'); await wait(1200);
await page.getByRole('button', { name: '+ Add' }).click(); await wait(600);
await opener.click(); await wait(800);
await searchOf(sheetOf(page)).fill('cookware'); await wait(300);
await sheetOf(page).locator('[data-kind-key="kitchen.cookware"]').click(); await wait(1500);
const cook = formOf(page);
await cook.getByLabel('What *').fill('Lodge skillet');
check('cast iron details are not there before a material is chosen', (await cook.getByLabel('Made', { exact: true }).count()) === 0 && (await cook.getByLabel('Last seasoned').count()) === 0);
await cook.getByLabel('Material').selectOption('Stainless steel'); await wait(200);
check('and not for another material', (await cook.getByLabel('Made', { exact: true }).count()) === 0);
await cook.getByLabel('Material').selectOption('Cast iron'); await wait(200);
check('for cast iron, Made, Condition and Last seasoned show', await cook.getByLabel('Made', { exact: true }).isVisible() && await cook.getByLabel('Condition').isVisible() && await cook.getByLabel('Last seasoned').isVisible());
await cook.getByLabel('Made', { exact: true }).fill('1950s');
await cook.getByLabel('Condition').selectOption('Good');
// Safe for: every answer starts at Not sure.
check('every Safe for answer starts at Not sure, with a group and a label for each', (await cook.locator('input[type=radio][value=unsure]:checked').count()) === 6 && (await cook.getByRole('radiogroup').count()) === 6);
check('no temperature, stoves or note until there is a Yes or No', (await cook.getByLabel(/Highest temperature/).count()) === 0 && (await cook.getByLabel(/^Note about/).count()) === 0);
await cook.locator('input[name="safe-oven"][value="yes"]').check();
await cook.getByLabel('Highest temperature for the oven (°F)').fill('450');
await cook.getByLabel('Note about the oven (optional)').fill('No lid');
await cook.locator('input[name="safe-stovetop"][value="yes"]').check();
check('a Yes for the stovetop asks which stoves', await cook.getByRole('group', { name: 'Which stoves' }).isVisible());
await cook.locator('input[name="safe-stovetop"][value="unsure"]').check();
check('changing back to Not sure takes away what went with it', (await cook.getByRole('group', { name: 'Which stoves' }).count()) === 0);
await cook.locator('[data-safe-form]').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${shots}/safe-2-form-375.png` });
await cook.getByRole('button', { name: 'Save' }).click(); await wait(1500);
const kinds = (await api(page, 'GET', '/api/things/kinds')).json;
const cookware = kinds.find((k) => k.name === 'Cookware');
const madeField = cookware.fields.find((f) => f.name === 'Made').id;
let skillet = (await api(page, 'GET', '/api/things/items')).json.find((i) => i.name === 'Lodge skillet');
const oven = (item) => item.safe_for.find((a) => a.use === 'oven');
check('saving a Yes with 450°F and a note keeps all three; the other uses are Not sure', oven(skillet).answer === 'yes' && oven(skillet).max_temp_f === 450 && oven(skillet).note === 'No lid' && skillet.safe_for.filter((a) => a.answer === 'unsure').length === 5, JSON.stringify(skillet.safe_for));

// The page: Safe for near the top, each Yes with its limits beside it.
await page.goto(base + `/things/${skillet.id}`); await wait(1500);
const safe = page.locator('[data-safe-for]');
const ovenRow = safe.locator('[data-use="oven"]');
check('the thing\'s page has a Safe for section with all six uses', await safe.isVisible() && (await safe.locator('[data-use]').count()) === 6 && /Safe for/.test(await safe.getByRole('heading').innerText()));
check('the oven says Yes, with its limit and note right beside it', /Yes/.test(await ovenRow.innerText()) && /Up to 450°F/.test(await ovenRow.innerText()) && /No lid/.test(await ovenRow.innerText()), await ovenRow.innerText());
check('the other uses say Not sure in words, plainly', /Not sure/.test(await safe.locator('[data-use="microwave"]').innerText()) && (await safe.locator('[data-answer="unsure"]').count()) === 5);
check('the Not sure line is there, and nothing says Life Is checked anything', /Not sure\? Check the label or manual\./.test(await safe.innerText()) && !/Life Is (checked|verified|tested)/i.test(await page.locator('main').innerText()));
const safeTop = (await safe.boundingBox()).y;
const whereTop = (await page.getByText('Where it is', { exact: true }).first().boundingBox()).y;
const detailsTop = (await page.locator('[data-details-list]').boundingBox()).y;
check('Safe for is near the top: above where it is and the other details', safeTop < whereTop && safeTop < detailsTop, `${safeTop} ${whereTop} ${detailsTop}`);
check('the cast iron details show on the page for cast iron', /Made/.test(await page.locator('[data-details-list]').innerText()) && /1950s/.test(await page.locator('[data-details-list]').innerText()));
check('the page fits 375px', (await sideways(page)) <= 0);
await page.screenshot({ path: `${shots}/safe-1-page-375.png` });

// An edit that changes the material: the cast iron details go away, and come back with their values.
await page.getByRole('button', { name: 'Change', exact: true }).first().click(); await wait(800);
const edit = page.getByRole('dialog');
check('editing shows the cast iron details with their values', (await edit.getByLabel('Made', { exact: true }).inputValue()) === '1950s' && (await edit.getByLabel('Condition').inputValue()) === 'Good');
await edit.getByLabel('Material').selectOption('Glass'); await wait(200);
check('another material hides them', (await edit.getByLabel('Made', { exact: true }).count()) === 0);
await edit.getByRole('button', { name: 'Save' }).click(); await wait(1500);
skillet = (await api(page, 'GET', '/api/things/items')).json.find((i) => i.name === 'Lodge skillet');
check('a hidden detail keeps its value, and is not on the page', skillet.values[madeField] === '1950s' && skillet.hidden_fields.length === 3 && !/Made/.test(await page.locator('main').innerText().then((t) => t.replace(/Made by/g, ''))), JSON.stringify(skillet.values));
check('an edit that does not touch Safe for leaves every answer as it was', oven(skillet).answer === 'yes' && oven(skillet).max_temp_f === 450 && oven(skillet).note === 'No lid');
await page.getByRole('button', { name: 'Change', exact: true }).first().click(); await wait(800);
await page.getByRole('dialog').getByLabel('Material').selectOption('Cast iron'); await wait(200);
check('cast iron again: the details are back with what was typed', (await page.getByRole('dialog').getByLabel('Made', { exact: true }).inputValue()) === '1950s');
// Yes to No keeps the note and clears the temperature.
await page.getByRole('dialog').locator('input[name="safe-oven"][value="no"]').check();
check('after No there is no temperature to give, and the note stays', (await page.getByRole('dialog').getByLabel(/Highest temperature/).count()) === 0 && (await page.getByRole('dialog').getByLabel('Note about the oven (optional)').inputValue()) === 'No lid');
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(1500);
skillet = (await api(page, 'GET', '/api/things/items')).json.find((i) => i.name === 'Lodge skillet');
check('Yes changed to No keeps the note and drops the temperature', oven(skillet).answer === 'no' && oven(skillet).max_temp_f === null && oven(skillet).note === 'No lid', JSON.stringify(oven(skillet)));
await page.getByRole('button', { name: 'Change', exact: true }).first().click(); await wait(800);
await page.getByRole('dialog').locator('input[name="safe-oven"][value="unsure"]').check();
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(1500);
skillet = (await api(page, 'GET', '/api/things/items')).json.find((i) => i.name === 'Lodge skillet');
check('changing to Not sure takes the answer and its note back', oven(skillet).answer === 'unsure' && oven(skillet).note === null);
// A temperature that isn't a plain number stops the save. It must never be dropped, which would leave a Yes with no limit.
await page.getByRole('button', { name: 'Change', exact: true }).first().click(); await wait(800);
for (const typed of ['450F', '450 degrees', '4e2', 'hot']) {
  await page.getByRole('dialog').locator('input[name="safe-oven"][value="yes"]').check();
  await page.getByRole('dialog').getByLabel('Highest temperature for the oven (°F)').fill(typed);
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(900);
  const said = await page.getByRole('dialog').locator('[data-use="oven"] [role="alert"]').innerText().catch(() => '');
  const kept = await page.getByRole('dialog').getByLabel('Highest temperature for the oven (°F)').inputValue().catch(() => '');
  skillet = (await api(page, 'GET', '/api/things/items')).json.find((i) => i.name === 'Lodge skillet');
  check(`a temperature typed as "${typed}" saves nothing, says what to do beside the oven, and stays in its box`, oven(skillet).answer === 'unsure' && /Type only the number for the oven/.test(said) && kept === typed, JSON.stringify([oven(skillet).answer, said, kept]));
}
await page.getByRole('dialog').getByLabel('Highest temperature for the oven (°F)').fill(' 425 ');
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(1500);
skillet = (await api(page, 'GET', '/api/things/items')).json.find((i) => i.name === 'Lodge skillet');
check('once it is a plain number, the Yes is saved with its limit', oven(skillet).answer === 'yes' && oven(skillet).max_temp_f === 425, JSON.stringify(oven(skillet)));
// The server's plain words show beside the right use, and what was typed stays.
await page.getByRole('button', { name: 'Change', exact: true }).first().click(); await wait(800);
await page.getByRole('dialog').locator('input[name="safe-broiler"][value="yes"]').check();
await page.getByRole('dialog').getByLabel('Highest temperature for the broiler (°F)').fill('50');
await page.getByRole('dialog').getByLabel('Note about the broiler (optional)').fill('Keep it short');
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(1200);
const warned = await page.getByRole('dialog').locator('[data-use="broiler"] [role="alert"]').innerText().catch(() => '');
check('a temperature the server refuses is said in plain words beside the broiler, and what was typed stays', /100 to 1000/.test(warned) && (await page.getByRole('dialog').getByLabel('Note about the broiler (optional)').inputValue()) === 'Keep it short', warned);
await page.keyboard.press('Escape'); await wait(400);

// ---------- searching "microwave safe" ----------
await api(page, 'POST', '/api/things/items', { kind_id: cookware.id, name: 'Pie plate', safe_for: [{ use: 'microwave', answer: 'yes', note: 'Vented lid' }] });
await api(page, 'POST', '/api/things/items', { kind_id: cookware.id, name: 'Plastic tub', safe_for: [{ use: 'microwave', answer: 'no', note: 'Warps' }] });
await api(page, 'POST', '/api/things/items', { kind_id: cookware.id, name: 'Mixing bowl' });
await page.goto(base + '/things'); await wait(1500);
const find = page.getByLabel('Find a thing');
await find.fill('microwave safe'); await wait(500);
let found = await page.locator('[data-safe-found]').innerText();
check('"microwave safe" finds only what is marked yes, with its note beside it', /Pie plate/.test(found) && /Yes/.test(found) && /Vented lid/.test(found) && !/Plastic tub|Mixing bowl|Lodge skillet/.test(found), found);
await find.fill('not microwave safe'); await wait(500);
found = await page.locator('[data-safe-found]').innerText();
check('"not microwave safe" finds only what is marked no', /Plastic tub/.test(found) && /Warps/.test(found) && !/Pie plate|Mixing bowl/.test(found), found);
await find.fill('dishwasher safe'); await wait(500);
found = await page.locator('[data-safe-found]').innerText();
check('nothing marked says so, and says Not sure is not shown', /Nothing is marked dishwasher safe\./.test(found) && /Things marked Not sure aren't shown\./.test(found), found);
await find.fill('not dishwasher safe'); await wait(500);
check('and for "not" it says the matching words', /Nothing is marked not dishwasher safe\./.test(await page.locator('[data-safe-found]').innerText()));
await find.fill('');
await page.getByRole('button', { name: 'Search everything in Life Is' }).click(); await wait(500);
const everywhere = page.getByRole('dialog', { name: 'Search' });
await everywhere.getByLabel('Search everything').fill('microwave safe'); await wait(1200);
const lines = await everywhere.getByRole('list', { name: 'What was found' }).innerText();
check('the app-wide search shows the same: the yes, its note, nothing else', /Pie plate/.test(lines) && /Vented lid/.test(lines) && !/Plastic tub|Mixing bowl/.test(lines), lines);
await everywhere.getByLabel('Search everything').fill('freezer safe'); await wait(1200);
check('the app-wide search says when nothing is marked', await everywhere.locator('[data-safe-none]').isVisible() && /Nothing is marked freezer safe\./.test(await everywhere.locator('[data-safe-none]').innerText()) && /Not sure aren't shown/.test(await everywhere.locator('[data-safe-none]').innerText()));
await page.keyboard.press('Escape'); await wait(300);

// ---------- Manage kinds: the Safe for check box ----------
await page.goto(base + '/things/kinds'); await wait(1200);
await page.locator('section').filter({ has: page.getByRole('heading', { name: /Cookware/ }) }).getByRole('button', { name: 'Edit' }).click(); await wait(600);
const kindBox = page.getByRole('dialog').getByLabel("Say what it's safe for");
check('Manage kinds has a "Say what it\'s safe for" check box, checked for Cookware, with one line saying what it adds', await kindBox.isChecked() && /Adds oven, microwave and the rest/.test(await page.getByRole('dialog').innerText()));
await page.keyboard.press('Escape'); await wait(300);
check('a detail with a condition says so on Manage kinds', /Shows only when Material is Cast iron/.test(await page.locator('main').innerText()));

// ---------- the recipe picker in Week ----------
for (const title of ['Leek soup', 'Cream pasta', 'Apple pie']) await api(page, 'POST', '/api/kitchen/recipes', { title, servings: 4, ingredients_text: '1 thing', steps_text: 'Cook.' });
await page.goto(base + '/week'); await wait(1500);
await page.getByRole('button', { name: '+ Add' }).first().click(); await wait(600);
const meal = page.getByRole('dialog');
const recipeButton = meal.locator('[data-picker-button]').first();
check('the recipe choice is a button that says No recipe', /No recipe/.test(await recipeButton.innerText()));
await recipeButton.click(); await wait(600);
const recipes = page.getByRole('dialog', { name: 'Pick a recipe' });
const rows = await recipes.locator('[data-recipe]').evaluateAll((els) => els.map((e) => e.textContent.trim()));
check('"No recipe" comes first, then the recipes, with no groups', /^No recipe/.test(rows[0]) && rows.length === 4 && (await recipes.locator('[data-open-key]').count()) === 0, rows.join('|'));
check('recipe rows are at least 44px tall', (await smallRows(recipes)).length === 0, (await smallRows(recipes)).join('; '));
await page.screenshot({ path: `${shots}/recipe-picker-375.png` });
await recipes.getByLabel('Search your recipes').fill('pasta'); await wait(300);
check('searching narrows the list', (await recipes.locator('[data-recipe]').count()) === 2 && /Cream pasta/.test(await recipes.innerText()));
await recipes.getByRole('button', { name: 'Cream pasta' }).click(); await wait(500);
check('choosing closes only the picker, and shows the recipe', (await recipes.count()) === 0 && await meal.isVisible() && /Cream pasta/.test(await recipeButton.innerText()) && await focusedIs(page, '[data-picker-button]'));
await meal.getByRole('button', { name: 'Add', exact: true }).click(); await wait(1200);
check('the meal is added with that recipe', /Cream pasta/.test(await page.locator('main').innerText()));

// ---------- Setup and Settings use the new lines ----------
await page.goto(base + '/settings#life'); await wait(1800);
const lifeBox = page.locator('section', { has: page.getByRole('heading', { name: 'What Life Is looks after' }) }).last();
const lifeText = await lifeBox.innerText();
const order = ['Arts and crafts', 'Garden', 'Outdoors', 'Music', 'Writing and study'].map((w) => lifeText.indexOf(w));
check('Settings: the lines are Arts and crafts, Garden, Outdoors, Music and Writing and study, in order', order.every((n, k) => n >= 0 && (k === 0 || n > order[k - 1])), lifeText.slice(0, 400));
check('Settings: Car is a choice in Around the home, with no heading of its own', await lifeBox.locator('legend', { hasText: /^Car$/ }).count() === 0
  && await lifeBox.locator('fieldset', { has: page.locator('legend', { hasText: /^Around the home$/i }) }).first().getByLabel(/^Car/).count() === 1);
check('Settings: no line promises ready-made kinds', !/ready-made kinds/.test(lifeText) && /Unchecking never deletes anything/.test(lifeText));
await lifeBox.getByLabel(/^Arts and crafts/).check(); await wait(300);
await lifeBox.scrollIntoViewIfNeeded();
// The bars that stay in place would cut across a tall picture: hide them for it.
await page.evaluate(() => document.querySelectorAll('header, nav').forEach((el) => { if (getComputedStyle(el).position === 'fixed' || getComputedStyle(el).position === 'sticky') el.style.visibility = 'hidden'; }));
await lifeBox.screenshot({ path: `${shots}/kinds-setup-375.png` });
await lifeBox.getByLabel(/^Arts and crafts/).uncheck();

check('no sideways scroll at the end', (await sideways(page)) <= 0);
await browser.close();
