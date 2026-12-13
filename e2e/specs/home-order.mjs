// The order of the cards on Home, clicked through in a real browser. Each person puts the cards in the order they like in
// Customize Home (an Up and a Down button on each row, by tap and by keyboard), and Home shows them in that order, in the real page
// order (not by CSS). Covered: the order in the page and where each card sits on the screen at 375, 820x375, 768 and 1280 wide;
// still there after a reload and after signing in again; a hidden card coming back in its place; "Back to the usual"; closing the box
// without saving; a save that fails keeping everything; a second adult's Home unchanged; the jot line moved down and still working;
// focus and the spoken message after a move; 44px buttons; nothing scrolling sideways; dark mode words against their background.
// Sample people and data only.
// Pictures in e2e/shots (375px wide, twice the pixels): home-order-box-375, home-order-box-end-375, home-order-dark-375,
// home-order-page-375, and home-order-ipad-1194 (the box at 1194x834, dark).
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8021';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 600) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = (look = 'light', size = { width: 375, height: 812 }) => browser.newContext({ viewport: size, colorScheme: look, hasTouch: true, deviceScaleFactor: 2 });
const watch = (page, who) => {
  page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message));
  page.on('dialog', (d) => d.accept());
};
async function signIn(page, name = 'trial') {
  await page.goto(base + '/'); await wait(1000);
  await page.getByRole('textbox').first().fill(name);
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
const home = async (page) => (await api(page, 'GET', '/api/home')).json;

// What each card calls itself on Home (its heading, or the name the card is labeled with).
const TITLE = { jot: 'Jot it down', days: 'The next three days', routines: 'Routines', garden: 'Garden', coming: 'Coming up', kitchen: 'Cooking', pantry: 'Pantry',
  coupons: 'Coupons about to run out', projects: 'Projects', upkeep: 'Upkeep', things: 'Things', services: 'Home lab', collection: 'Collection', week: 'This week in numbers' };
const KNOWN = Object.values(TITLE);

/** The cards of the grid, as they are in the page and as they sit on the screen. */
const grid = (page) => page.evaluate(() => {
  const box = document.querySelector('[data-home-grid]');
  if (!box) return null;
  // The Ask box isn't a card. Its place is hidden while there is nothing in it, and only then is it left out. Any other empty box still counts.
  return [...box.children].filter((el) => !(el.hasAttribute('data-home-ask') && el.childElementCount === 0 && getComputedStyle(el).display === 'none')).map((el) => {
    const title = el.querySelector('h2')?.innerText ?? el.getAttribute('aria-label') ?? el.querySelector('[aria-label]')?.getAttribute('aria-label') ?? '';
    const r = el.getBoundingClientRect();
    return { title, top: Math.round(r.top + scrollY), left: Math.round(r.left + scrollX), width: Math.round(r.width), height: Math.round(r.height) };
  });
});
/** Left to right, row by row: each card is below the one before, or beside it on the same row and further right. */
const reads = (cards) => cards.every((c, i) => i === 0 || c.top > cards[i - 1].top + 1 || (Math.abs(c.top - cards[i - 1].top) <= 1 && c.left > cards[i - 1].left + 1));
/** The order Home should show for a summary: their order; or, with none, the card for what bugs them most just after the jot line. */
const placedOf = (s) => (s.custom_order || !s.first ? s.cards : [...s.cards.filter((k) => k === 'jot'), ...s.cards.filter((k) => k === s.first && k !== 'jot'), ...s.cards.filter((k) => k !== 'jot' && k !== s.first)]);
const wantTitles = (s, now) => placedOf(s).map((k) => TITLE[k]).filter((t) => t && now.includes(t));
async function homeOrderIs(page, label, s = null) {
  s = s ?? await home(page);
  const cards = await grid(page);
  const now = cards.map((c) => c.title);
  const known = now.filter((t) => KNOWN.includes(t));
  const want = wantTitles(s, now);
  check(`${label}: the cards are in this order in the page: ${want.join(', ')}`, JSON.stringify(known) === JSON.stringify(want), JSON.stringify(known));
  check(`${label}: on the screen they read left to right, row by row`, reads(cards), JSON.stringify(cards.map((c) => [c.title, c.top, c.left])));
  check(`${label}: no card is an empty box`, cards.every((c) => c.height > 20), JSON.stringify(cards.filter((c) => c.height <= 20)));
  return cards;
}
const box = (page) => page.getByRole('dialog', { name: 'Customize Home' });
const rowKeys = (page) => box(page).locator('[data-card-row]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-card-row')));
const rowOf = (page, key) => box(page).locator(`[data-card-row="${key}"]`);
const press = (page, key, way) => rowOf(page, key).locator(`[data-move="${way}"]`);
const focusName = (page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
const said = (page) => box(page).locator('[role=status]').textContent();
const openBox = async (page) => { await page.getByRole('button', { name: 'Customize', exact: true }).click(); await wait(500); };
const shownIn = (page) => box(page).locator('input[type=checkbox]').evaluateAll((boxes) => boxes.map((b) => b.checked));
const labelOf = (s, key) => s.choices.find((c) => c.key === key).label;
const move = (list, key, step) => { const i = list.indexOf(key); const j = i + step; const next = [...list]; [next[i], next[j]] = [next[j], next[i]]; return next; };
/** The words in a dialog, against what is behind them, at 4.5 to 1 (3 to 1 for large words): the rule accessibility.mjs holds every page to. */
const weak = (page, name) => page.evaluate((label) => {
  const root = document.querySelector(`[role="dialog"][aria-label="${label}"]`);
  const parse = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // Every color that can be behind the words: one, or each end of a shaded button (Save is brown to darker brown).
  const back = (el) => {
    const chain = [];
    for (let e = el; e; e = e.parentElement) chain.unshift(e);
    let colors = [{ r: 255, g: 255, b: 255, a: 1 }];
    for (const e of chain) {
      const cs = getComputedStyle(e);
      const bg = parse(cs.backgroundColor);
      if (bg && bg.a > 0) colors = colors.map((c) => over(bg, c));
      const stops = cs.backgroundImage.includes('gradient(') ? (cs.backgroundImage.match(/rgba?\([^)]+\)/g) ?? []).map(parse) : [];
      if (stops.length) colors = stops.flatMap((stop) => colors.map((c) => over(stop, c)));
    }
    return colors;
  };
  const bad = [];
  for (const el of root.querySelectorAll('*')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own || !el.getClientRects().length) continue;
    if (el.closest('button:disabled')) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || (Number(style.opacity) < 1 && Number(style.opacity) > 0.5)) continue;
    const fg = parse(style.color);
    if (!fg) continue;
    const r = Math.min(...back(el).map((bg) => ratio(over(fg, bg), bg))); // the hardest one to read
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (r < (large ? 3 : 4.5)) bad.push(`${el.textContent.trim().slice(0, 24)} ${r.toFixed(2)}`);
  }
  return bad;
}, name);

// ---------- the person in charge signs in at phone width ----------
const phone = await context();
const page = await phone.newPage();
watch(page, 'phone');
await signIn(page);
await page.goto(base + '/'); await wait(1500);

const usual = await home(page);
check('before anything is saved there is no order of their own, and Home shows the usual cards', usual.custom_order === false && usual.cards.length >= 5, JSON.stringify(usual.cards));
check('Home has a Customize button and the choices come with a short name and a line about each card', usual.choices.every((c) => c.label && c.about && c.label.length < 30 && !c.label.includes(':')), JSON.stringify(usual.choices.map((c) => c.label)));
await homeOrderIs(page, 'usual order, 375 wide', usual);
check('the jot line is in the grid, the full width of it on a phone', await page.evaluate(() => { const g = document.querySelector('[data-home-grid]').getBoundingClientRect(); const j = document.querySelector('[data-card="jot"]').getBoundingClientRect(); return Math.abs(j.width - g.width) <= 2; }));

// ---------- the box ----------
await openBox(page);
const dialog = box(page);
const keys = await rowKeys(page);
check('Customize Home has one row for each card they can use, in the order of the page', JSON.stringify(keys) === JSON.stringify(usual.choices.map((c) => c.key)), JSON.stringify(keys));
const text = (await dialog.innerText()).replace(/\s+/g, ' ');
check('the box says Check the cards you want and Use the arrows, and that hiding a card deletes nothing', /Check the cards you want\. Drag them, or use the arrows, to put them in order\./.test(text) && /Hiding a card deletes nothing\./.test(text), text.slice(0, 200));
check('each row has its name and a line about it', keys.every((k) => text.includes(labelOf(usual, k))) && usual.choices.every((c) => text.includes(c.about)));
check('the first card has Up off and the last has Down off, and the rest can move both ways', await press(page, keys[0], 'up').isDisabled() && await press(page, keys.at(-1), 'down').isDisabled()
  && !await press(page, keys[0], 'down').isDisabled() && !await press(page, keys.at(-1), 'up').isDisabled() && !await press(page, keys[1], 'up').isDisabled());
check('the buttons are named for the card and the way', await press(page, keys[1], 'up').getAttribute('aria-label') === `Move ${labelOf(usual, keys[1])} up` && await press(page, keys[1], 'down').getAttribute('aria-label') === `Move ${labelOf(usual, keys[1])} down`);
const sizes = await dialog.locator('button').evaluateAll((bs) => bs.filter((b) => b.getBoundingClientRect().height > 0).map((b) => [b.getAttribute('aria-label') ?? b.textContent.trim(), Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)]));
check('every button in the box is at least 44px tall, and the arrows at least 44 wide', sizes.every(([n, w, h]) => h >= 43.5 && (!/^Move /.test(n) || w >= 43.5)), JSON.stringify(sizes.filter(([, w, h]) => h < 43.5 || w < 43.5)));
check('nothing in the box scrolls sideways at 375', (await sideways(page)) <= 0 && await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
check('a card that is shown is checked and a hidden one is not', JSON.stringify(await shownIn(page)) === JSON.stringify(usual.choices.map((c) => c.shown)));
await page.screenshot({ path: `${shots}/home-order-box-375.png` });
check('the live message is polite', (await dialog.locator('[role=status]').getAttribute('aria-live')) === 'polite');

// By tap: the second card down one place. Focus stays on that Down button, and the message says where it is.
const second = keys[1];
await press(page, second, 'down').tap(); await wait(300);
let order = move(keys, second, 1);
check('a tap on Down moves the card one place down', JSON.stringify(await rowKeys(page)) === JSON.stringify(order), JSON.stringify(await rowKeys(page)));
check('the focus stays on the same button of the card that moved', (await focusName(page)) === `Move ${labelOf(usual, second)} down`, await focusName(page));
check('a message says its new place', (await said(page)).trim() === `${labelOf(usual, second)} is now 3 of ${keys.length}.`, await said(page));
check('nothing was saved by moving: Home still has the usual order', (await home(page)).custom_order === false);

// By keyboard: Enter on Up moves it back; focus stays on Up until Up goes off, then it goes to Down.
await press(page, second, 'up').focus();
await page.keyboard.press('Enter'); await wait(150);
check('Enter on the focused Up button moves it back up', JSON.stringify(await rowKeys(page)) === JSON.stringify(keys), JSON.stringify(await rowKeys(page)));
check('and the focus is still on that Up button', (await focusName(page)) === `Move ${labelOf(usual, second)} up`, await focusName(page));
await page.keyboard.press('Enter'); await wait(150);
order = move(keys, second, -1);
check('Up from the second place makes it first', JSON.stringify(await rowKeys(page)) === JSON.stringify(order), JSON.stringify(await rowKeys(page)));
check('with Up now off, the focus goes to the same card\'s Down button', (await focusName(page)) === `Move ${labelOf(usual, second)} down`, await focusName(page));
check('the message says it is now 1', (await said(page)).trim() === `${labelOf(usual, second)} is now 1 of ${keys.length}.`, await said(page));
await page.keyboard.press('Space'); await wait(150);
check('Space works too', JSON.stringify(await rowKeys(page)) === JSON.stringify(keys), JSON.stringify(await rowKeys(page)));

// The last card goes up the whole list by keyboard; the row stays in view, and at the top the focus goes to Down.
const last = keys.at(-1);
await press(page, last, 'up').focus();
for (let n = 0; n < keys.length - 1; n++) { await page.keyboard.press('Enter'); await wait(60); }
order = [last, ...keys.slice(0, -1)];
check('the last card moved to the top with Enter, one place at a time', JSON.stringify(await rowKeys(page)) === JSON.stringify(order), JSON.stringify(await rowKeys(page)));
check('at the top, the focus is on its Down button', (await focusName(page)) === `Move ${labelOf(usual, last)} down`, await focusName(page));
const inView = await dialog.evaluate((el) => { const row = el.querySelector(`[data-card-row="${document.activeElement.closest('[data-card-row]').getAttribute('data-card-row')}"]`).getBoundingClientRect(); const d = el.getBoundingClientRect(); return row.top >= d.top - 1 && row.bottom <= d.bottom + 1; });
check('the row that moved is in view', inView);
// And one down again to the bottom, by tap, to see Down go off and the focus pass to Up.
for (let n = 0; n < keys.length - 1; n++) { await press(page, last, 'down').tap(); await wait(60); }
check('moved back down to the end by tap', JSON.stringify(await rowKeys(page)) === JSON.stringify(keys), JSON.stringify(await rowKeys(page)));
check('at the end, the focus is on its Up button', (await focusName(page)) === `Move ${labelOf(usual, last)} up`, await focusName(page));

// ---------- the order they want: the jot line down three places, the last card up to second, and the card for pantry (or the third) hidden ----------
check('the jot line is one of the cards they can move, and it starts first', keys[0] === 'jot');
for (let n = 0; n < 3; n++) await press(page, 'jot', 'down').tap();
order = keys.filter((k) => k !== 'jot'); order.splice(3, 0, 'jot');
for (let n = 0; n < keys.length - 2; n++) await press(page, last, 'up').tap();
order = order.filter((k) => k !== last); order.splice(1, 0, last);
await wait(200);
check('the order on screen is the one they made', JSON.stringify(await rowKeys(page)) === JSON.stringify(order), JSON.stringify(await rowKeys(page)));
const hideKey = keys.includes('pantry') ? 'pantry' : keys[2];
await rowOf(page, hideKey).locator('input[type=checkbox]').uncheck();
await dialog.evaluate((el) => { el.scrollTop = el.scrollHeight; });
await wait(200);
await page.screenshot({ path: `${shots}/home-order-box-end-375.png` });
check('Back to the usual and Save are both there at the end of the box, and both are at least 44px tall', await Promise.all(['Back to the usual', 'Save'].map(async (n) => { const b = dialog.getByRole('button', { name: n, exact: true }); return await b.isVisible() && (await b.boundingBox()).height >= 43.5; })).then((x) => x.every(Boolean)));

// Mark the cards in the page, to see afterwards that a move never made a card again, and count what the cards ask for.
await page.evaluate(() => { document.querySelectorAll('[data-home-grid] > *').forEach((el, i) => { el.__mark = `card-${i}`; }); window.__gridBefore = [...document.querySelectorAll('[data-home-grid] > *')].map((el) => el.__mark); });
const asked = [];
page.on('request', (r) => { if (/\/api\/(routine-day|garden\/card|jottings)/.test(r.url())) asked.push(new URL(r.url()).pathname); });
const saved = page.waitForResponse((r) => r.url().endsWith('/api/home/cards') && r.request().method() === 'PUT');
await dialog.getByRole('button', { name: 'Save', exact: true }).click();
const sent = (await saved).request().postDataJSON();
await wait(1000);
check('Save sends what was hidden and the order, both', JSON.stringify(sent.order) === JSON.stringify(order) && JSON.stringify(sent.hidden) === JSON.stringify([hideKey]), JSON.stringify(sent));
check('(before this, every card was shown)', usual.choices.every((c) => c.shown));
check('the box closes after saving', await dialog.count() === 0);
let now = await home(page);
check('Home now has an order of their own, with the card for what bugs them most no longer in front of it', now.custom_order === true && now.first === null, JSON.stringify([now.custom_order, now.first]));
check('the cards come in their order, less the hidden one', JSON.stringify(now.cards) === JSON.stringify(order.filter((k) => k !== hideKey)), JSON.stringify(now.cards));
check('the choices keep the hidden card in its place', JSON.stringify(now.choices.map((c) => c.key)) === JSON.stringify(order) && now.choices.find((c) => c.key === hideKey).shown === false);
const cards = await homeOrderIs(page, 'their order, 375 wide', now);
check('no card was made again, and none asked for its data again, because of the new order', await page.evaluate(() => [...document.querySelectorAll('[data-home-grid] > *')].every((el) => el.__mark !== undefined)) && asked.length === 0, `${asked.join(',')}`);
await page.screenshot({ path: `${shots}/home-order-page-375.png`, fullPage: true });
check('the page does not scroll sideways at 375', (await sideways(page)) <= 0);

// ---------- the jot line, moved down, still works ----------
check('the jot line is no longer first', cards[0].title !== 'Jot it down' && cards.some((c) => c.title === 'Jot it down'));
await page.locator('#jot-line').fill('a stray thought for the order test');
await page.locator('#jot-line').press('Enter'); await wait(900);
check('a thought typed into the moved jot line is kept and shown', (await page.locator('[data-card="jot"]').innerText()).includes('a stray thought for the order test') && (await page.locator('#jot-line').inputValue()) === '');
check('the jot line still fills the width of the grid', await page.evaluate(() => { const g = document.querySelector('[data-home-grid]').getBoundingClientRect(); const j = document.querySelector('[data-card="jot"]').getBoundingClientRect(); return Math.abs(j.width - g.width) <= 2; }));

// ---------- other screen sizes: the order in the page and on the screen ----------
for (const [w, h] of [[820, 375], [768, 1024], [1280, 900], [375, 812]]) {
  await page.setViewportSize({ width: w, height: h }); await wait(500);
  await homeOrderIs(page, `their order, ${w}x${h}`, now);
  check(`${w}x${h}: nothing scrolls sideways`, (await sideways(page)) <= 0);
}
await page.setViewportSize({ width: 1280, height: 900 }); await wait(300);
const wide = await grid(page);
{
  // The design: two columns on a wide screen. Wide cards take the whole row, Normal ones sit two across (never three).
  const lefts = new Set(wide.map((c) => c.left));
  const gridBox = await page.evaluate(() => { const g = document.querySelector('[data-home-grid]').getBoundingClientRect(); return { left: Math.round(g.left), width: Math.round(g.width) }; });
  const full = wide.filter((c) => Math.abs(c.left - gridBox.left) <= 2 && c.width >= gridBox.width - 4);
  const half = wide.filter((c) => c.width < gridBox.width * 0.6);
  check('at 1280 the cards sit at most two across: at most two left edges', lefts.size <= 2, JSON.stringify(wide.map((c) => [c.title, c.left, c.width])));
  check('at 1280 a Wide card (the next three days, Wide by usual) takes the full width of the grid', full.some((c) => c.title === 'The next three days'), JSON.stringify(wide.map((c) => [c.title, c.left, c.width])));
  check('at 1280 Normal cards are half a row and sit two across (a left half and a right half), Wide ones take the row', half.length < 2 || (new Set(half.map((c) => c.left)).size === 2 && half.every((c) => c.width <= gridBox.width / 2 + 2)), JSON.stringify(wide.map((c) => [c.title, c.left, c.width])));
}
await page.setViewportSize({ width: 375, height: 812 }); await wait(300);

// ---------- still there after a reload and after signing in again ----------
await page.reload(); await wait(1500);
await homeOrderIs(page, 'after a reload', now);
const again = await context();
const second_ = await again.newPage();
watch(second_, 'signed in again');
await signIn(second_);
await homeOrderIs(second_, 'after signing in again', await home(second_));
check('signing in again shows the same order', JSON.stringify((await home(second_)).cards) === JSON.stringify(now.cards));
await again.close();

// ---------- a hidden card comes back in its place ----------
await openBox(page);
check('the hidden card is still in the list, unchecked and in its place', JSON.stringify(await rowKeys(page)) === JSON.stringify(order) && !(await rowOf(page, hideKey).locator('input[type=checkbox]').isChecked()));
await press(page, hideKey, 'down').tap(); await wait(200);
check('a hidden card can be moved too', JSON.stringify(await rowKeys(page)) === JSON.stringify(move(order, hideKey, 1)), JSON.stringify(await rowKeys(page)));
await press(page, hideKey, 'up').tap(); await wait(200);
await rowOf(page, hideKey).locator('input[type=checkbox]').check();
let sentAgain = page.waitForResponse((r) => r.url().endsWith('/api/home/cards') && r.request().method() === 'PUT');
await box(page).getByRole('button', { name: 'Save', exact: true }).click();
const body2 = (await sentAgain).request().postDataJSON();
await wait(900);
now = await home(page);
check('showing it again sends the same order, nothing hidden', JSON.stringify(body2) === JSON.stringify({ hidden: [], order }) || (JSON.stringify(body2.hidden) === '[]' && body2.order === undefined), JSON.stringify(body2));
check('the card is back, in the place it had', JSON.stringify(now.cards) === JSON.stringify(order), JSON.stringify(now.cards));
await homeOrderIs(page, 'the hidden card back', now);

// ---------- closing without saving undoes everything ----------
await openBox(page);
await press(page, order[0], 'down').tap();
await rowOf(page, order[3]).locator('input[type=checkbox]').uncheck();
await page.keyboard.press('Escape'); await wait(400);
check('Escape closes the box', await box(page).count() === 0);
check('nothing changed: the same order and every card still shown', JSON.stringify((await home(page)).cards) === JSON.stringify(order));
await openBox(page);
check('opening it again shows what was saved, not what was tried', JSON.stringify(await rowKeys(page)) === JSON.stringify(order) && (await shownIn(page)).every(Boolean));
await box(page).getByRole('button', { name: 'Close', exact: true }).click(); await wait(300);

// ---------- a save that fails keeps the box and everything chosen ----------
await openBox(page);
await press(page, order[0], 'down').tap();
await rowOf(page, order[2]).locator('input[type=checkbox]').uncheck();
const tried = await rowKeys(page);
await page.route('**/api/home/cards', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
await box(page).getByRole('button', { name: 'Save', exact: true }).click(); await wait(700);
check('the box stays open after a failed save', await box(page).isVisible());
check('it says what happened and what to do', /That didn't save\. Try again\./.test(await box(page).innerText()));
check('the order and the checks they chose are still there', JSON.stringify(await rowKeys(page)) === JSON.stringify(tried) && !(await rowOf(page, order[2]).locator('input[type=checkbox]').isChecked()));
check('Save can be pressed again', await box(page).getByRole('button', { name: 'Save', exact: true }).isEnabled());
await page.unroute('**/api/home/cards');
check('and nothing was saved', JSON.stringify((await home(page)).cards) === JSON.stringify(order));
// With the server's own words, they are shown.
await page.route('**/api/home/cards', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ detail: "One of those isn't a card on the front page" }) }));
await box(page).getByRole('button', { name: 'Save', exact: true }).click(); await wait(600);
check('the server\'s reason is shown when there is one', /One of those isn't a card on the front page/.test(await box(page).innerText()));
await page.unroute('**/api/home/cards');
// While it saves the button says so and cannot be pressed twice.
let hits = 0;
await page.route('**/api/home/cards', async (route) => { hits += 1; await wait(1200); await route.continue(); });
const save = box(page).getByRole('button', { name: /^Sav/ });
await save.click(); await wait(250);
check('while it saves the button says Saving and is off', /Saving/.test(await save.innerText()) && await save.isDisabled());
await save.click({ force: true, timeout: 500 }).catch(() => {});
await wait(1800);
await page.unroute('**/api/home/cards');
check('it was sent once', hits === 1, `${hits}`);
check('then the box closes with the order saved', await box(page).count() === 0 && JSON.stringify((await home(page)).cards) === JSON.stringify(tried.filter((k) => k !== order[2])), JSON.stringify((await home(page)).cards));
now = await home(page);

// ---------- Back to the usual: the usual order and every card, but only on Save ----------
await openBox(page);
await box(page).getByRole('button', { name: 'Back to the usual', exact: true }).click(); await wait(300);
check('Back to the usual puts the cards in the usual order and checks every one', JSON.stringify(await rowKeys(page)) === JSON.stringify(usual.usual) && (await shownIn(page)).every(Boolean), JSON.stringify(await rowKeys(page)));
check('and says nothing changes until they save', /Nothing changes until you save/.test(await said(page)), await said(page));
check('nothing is saved yet', JSON.stringify((await home(page)).cards) === JSON.stringify(now.cards));
await page.keyboard.press('Escape'); await wait(300);
check('closing the box undoes it', JSON.stringify((await home(page)).cards) === JSON.stringify(now.cards) && (await home(page)).custom_order === true);
await openBox(page);
await box(page).getByRole('button', { name: 'Back to the usual', exact: true }).click(); await wait(200);
sentAgain = page.waitForResponse((r) => r.url().endsWith('/api/home/cards') && r.request().method() === 'PUT');
await box(page).getByRole('button', { name: 'Save', exact: true }).click();
const body3 = (await sentAgain).request().postDataJSON();
await wait(900);
now = await home(page);
check('Save after Back to the usual sends the usual order, nothing hidden', body3.hidden.length === 0 && Array.isArray(body3.order) && body3.order.length === 0, JSON.stringify(body3));
check('they are back to no order of their own, and every card', now.custom_order === false && JSON.stringify(now.cards) === JSON.stringify(usual.usual.filter((k) => now.cards.includes(k))) && now.choices.every((c) => c.shown), JSON.stringify(now.cards));
check('the card for what bugs them most is first again, if they were asked', now.first === usual.first);
await homeOrderIs(page, 'back to the usual', now);

// ---------- a second adult's Home is their own ----------
const made = await api(page, 'POST', '/api/users', { username: 'hank', password: PASS });
check('a second adult is made for the walk-through', made.status === 201, made.text);
const hankContext = await context();
const hank = await hankContext.newPage();
watch(hank, 'second adult');
await signIn(hank, 'hank');
await hank.goto(base + '/'); await wait(1500);
// The first adult saves an order, and the second adult's page is not changed by it.
await api(page, 'PUT', '/api/home/cards', { hidden: [], order: ['week', 'jot'] });
const hankHome = await home(hank);
check('the second adult has no order of their own, and sees the usual cards', hankHome.custom_order === false && hankHome.cards[0] !== 'week' && hankHome.choices.map((c) => c.key).join() === hankHome.usual.join(), JSON.stringify(hankHome.cards));
await hank.reload(); await wait(1500);
await homeOrderIs(hank, 'second adult', hankHome);
await api(hank, 'PUT', '/api/home/cards', { hidden: [], order: ['collection'] });
const firstAgain = await home(page);
check('and what they save does not touch the first adult\'s order', firstAgain.custom_order === true && firstAgain.cards.slice(0, 2).join() === 'week,jot', JSON.stringify(firstAgain.cards));
await hankContext.close();
await api(page, 'PUT', '/api/home/cards', { hidden: [], order: [] });

// ---------- dragging: a handle on each row, with a real mouse and real touch (Chrome's own input commands) ----------
// Pictures (375px wide, twice the pixels): home-order-drag-box-375, home-order-drag-box-dark-375, home-order-dragging-375, home-order-drag-ipad-1194.
const cdp = await phone.newCDPSession(page);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 1 }] });
let cur = { x: 0, y: 0 };
const down = async (kind, x, y) => { cur = { x, y }; if (kind === 'mouse') { await page.mouse.move(x, y); await page.mouse.down(); } else await touch('touchStart', x, y); await wait(30); };
const go = async (kind, x, y, steps = 14) => {
  const [sx, sy] = [cur.x, cur.y];
  for (let i = 1; i <= steps; i++) {
    const [nx, ny] = [sx + ((x - sx) * i) / steps, sy + ((y - sy) * i) / steps];
    if (kind === 'mouse') await page.mouse.move(nx, ny); else await touch('touchMove', nx, ny);
    await wait(16);
  }
  cur = { x, y };
};
const up = async (kind) => { if (kind === 'mouse') await page.mouse.up(); else await touch('touchEnd'); await wait(250); };
const handleOf = (p, key) => rowOf(p, key).locator('[data-handle]');
const mid = (b) => b.y + b.height / 2;
const rowBoxes = async (p) => Promise.all((await rowKeys(p)).map((k) => rowOf(p, k).boundingBox()));
const placeAt = (list, key, to) => { const next = list.filter((k) => k !== key); next.splice(to, 0, key); return next; };
/** Where to take the pointer so the dragged row's middle is just past the middle of row `j` (a little further on in the way it travels). */
async function targetFor(p, key, j) {
  const keysNow = await rowKeys(p);
  const boxes = await rowBoxes(p);
  const from = keysNow.indexOf(key);
  const h = await handleOf(p, key).boundingBox();
  const handleY = mid(h);
  return { y: mid(boxes[j]) - (mid(boxes[from]) - handleY) + (j > from ? 6 : -6), x: h.x + h.width / 2, handleY, from };
}
/** Drags a card by its handle until its middle is at row `j`, and lets go. */
async function dragTo(p, kind, key, j) {
  const t = await targetFor(p, key, j);
  await down(kind, t.x, t.handleY);
  await go(kind, t.x, t.y);
  await up(kind);
}
const freshBox = async (size) => {
  await page.setViewportSize(size); await wait(300);
  await api(page, 'PUT', '/api/home/cards', { hidden: [], order: [] });
  await page.goto(base + '/'); await wait(1500);
  await openBox(page);
};
const closeBox = async () => { await box(page).getByRole('button', { name: 'Close', exact: true }).click(); await wait(300); };

await freshBox({ width: 375, height: 2400 });
const base0 = await rowKeys(page);
const n0 = base0.length;
const handles = await box(page).locator('[data-handle]').evaluateAll((hs) => hs.map((h) => [Math.round(h.getBoundingClientRect().width), Math.round(h.getBoundingClientRect().height), h.getAttribute('aria-hidden'), h.getAttribute('tabindex'), getComputedStyle(h).touchAction]));
check('every row has a handle, at least 44 by 44, hidden from screen readers, not a tab stop, and with touch-action none', handles.length === n0 && handles.every(([w, h, a, t, ta]) => w >= 44 && h >= 44 && a === 'true' && t === null && ta === 'none'), JSON.stringify(handles));
check('the rest of the row leaves touch-action alone, so the list scrolls', await box(page).locator('[data-card-row] label').evaluateAll((ls) => ls.every((l) => getComputedStyle(l).touchAction === 'auto')));
check('the words say Drag them, or use the arrows, to put them in order', /Check the cards you want\. Drag them, or use the arrows, to put them in order\./.test((await box(page).innerText()).replace(/\s+/g, ' ')));
await page.keyboard.press('Tab');
check('the handle is not a tab stop: Tab goes to a check box or button, never a handle', await page.evaluate(() => !document.activeElement?.closest('[data-handle]')));
await page.screenshot({ path: `${shots}/home-order-drag-box-375.png` });

// Mouse and touch, down and up, to the first place and to the last place, past rows of different heights.
const checksBefore = await shownIn(page);
const heights = new Set((await rowBoxes(page)).map((b) => Math.round(b.height)));
check('the rows are not all the same height (so the drags below pass rows of different sizes)', heights.size > 1 || n0 < 3, JSON.stringify([...heights]));
let expected = base0;
for (const kind of ['mouse', 'touch']) {
  const label = (k) => labelOf(usual, k);
  expected = await rowKeys(page);
  let key = expected[0];
  await dragTo(page, kind, key, 3);
  check(`${kind}: dragging the first card down to the fourth place`, JSON.stringify(await rowKeys(page)) === JSON.stringify(placeAt(expected, key, 3)), JSON.stringify(await rowKeys(page)));
  check(`${kind}: the message says its new place, in the arrows' words`, (await said(page)).trim() === `${label(key)} is now 4 of ${n0}.`, await said(page));
  expected = await rowKeys(page);
  key = expected[5];
  await dragTo(page, kind, key, 1);
  check(`${kind}: dragging a card up past other rows`, JSON.stringify(await rowKeys(page)) === JSON.stringify(placeAt(expected, key, 1)), JSON.stringify(await rowKeys(page)));
  expected = await rowKeys(page);
  key = expected[4];
  await dragTo(page, kind, key, 0);
  check(`${kind}: dragging a card to the first place`, (await rowKeys(page))[0] === key && (await said(page)).trim() === `${label(key)} is now 1 of ${n0}.`, await said(page));
  expected = await rowKeys(page);
  key = expected[0];
  await dragTo(page, kind, key, n0 - 1);
  check(`${kind}: dragging a card to the last place`, (await rowKeys(page)).at(-1) === key && (await said(page)).trim() === `${label(key)} is now ${n0} of ${n0}.`, JSON.stringify(await rowKeys(page)));
  check(`${kind}: the first card has Up off and the last has Down off again`, await press(page, (await rowKeys(page))[0], 'up').isDisabled() && await press(page, (await rowKeys(page)).at(-1), 'down').isDisabled());
  check(`${kind}: dragging changed no check box`, JSON.stringify(await shownIn(page)) === JSON.stringify(checksBefore.map((_, i) => true && checksBefore[i])) || (await shownIn(page)).length === checksBefore.length && (await box(page).locator('input[type=checkbox]:checked').count()) === checksBefore.filter(Boolean).length);
  check(`${kind}: nothing was saved by dragging`, (await home(page)).custom_order === false);
}

// A card that is hidden can be dragged too, and stays hidden.
const hiddenKey = (await rowKeys(page))[6];
await rowOf(page, hiddenKey).locator('input[type=checkbox]').uncheck();
expected = await rowKeys(page);
await dragTo(page, 'mouse', hiddenKey, 2);
check('a hidden card can be dragged, and stays unchecked', JSON.stringify(await rowKeys(page)) === JSON.stringify(placeAt(expected, hiddenKey, 2)) && !(await rowOf(page, hiddenKey).locator('input[type=checkbox]').isChecked()));
await rowOf(page, hiddenKey).locator('input[type=checkbox]').check();

// A tap on the handle, or a tiny movement, changes nothing: not the order, not the message, not a check box.
expected = await rowKeys(page);
const saidBefore = await said(page);
for (const kind of ['mouse', 'touch']) {
  const h = await (async () => { const b = await handleOf(page, expected[2]).boundingBox(); return { x: b.x + b.width / 2, y: mid(b) }; })();
  await down(kind, h.x, h.y); await up(kind);
  await down(kind, h.x, h.y); await go(kind, h.x + 1, h.y + 2, 2); await up(kind);
  check(`${kind}: a tap on the handle, or a slip of a pixel or two, changes nothing`, JSON.stringify(await rowKeys(page)) === JSON.stringify(expected) && (await said(page)) === saidBefore && await box(page).locator('[data-dragging]').count() === 0);
}
check('a tap on the handle checks or unchecks nothing, and selects no text', (await box(page).locator('input[type=checkbox]:checked').count()) === n0 && await page.evaluate(() => window.getSelection().toString() === ''));

// While it is dragged: the row follows the pointer and stands out, in a way that is not only a color; and reduced motion turns the sliding off.
const t = await targetFor(page, expected[1], 4);
await down('mouse', t.x, t.handleY);
await go('mouse', t.x, t.y, 10);
const during = await page.evaluate(() => { const r = document.querySelector('[data-dragging="true"]'); const s = getComputedStyle(r); return { n: document.querySelectorAll('[data-dragging]').length, shadow: s.boxShadow !== 'none', ring: s.boxShadow.length > 20, z: s.zIndex, moved: r.style.transform }; });
check('while dragging one row stands out (a shadow and an outline, not only a color) and follows the pointer', during.n === 1 && during.shadow && Number(during.z) > 0 && /translateY/.test(during.moved), JSON.stringify(during));
const slid = await box(page).locator('[data-card-row]:not([data-dragging])').evaluateAll((rs) => rs.filter((r) => r.style.transform).length);
check('the rows between slide out of the way, to leave a gap where it will land', slid === 3, `${slid}`);
await page.screenshot({ path: `${shots}/home-order-dragging-375.png` });
await page.emulateMedia({ reducedMotion: 'reduce' });
check('with reduced motion asked for, the rows do not slide', await box(page).locator('[data-card-row]:not([data-dragging])').first().evaluate((r) => parseFloat(getComputedStyle(r).transitionDuration) === 0));
await page.emulateMedia({ reducedMotion: 'no-preference' });

// Escape during a drag puts the card back and does NOT close the box; the next Escape closes it.
await page.keyboard.press('Escape'); await wait(250);
check('Escape mid-drag puts the card back', JSON.stringify(await rowKeys(page)) === JSON.stringify(expected) && await box(page).locator('[data-dragging]').count() === 0);
check('and the box is still open', await box(page).isVisible());
await page.mouse.up(); await wait(200);
check('letting go after that changes nothing', JSON.stringify(await rowKeys(page)) === JSON.stringify(expected) && await box(page).isVisible());
await page.keyboard.press('Escape'); await wait(300);
check('the next Escape closes the box, as always', await box(page).count() === 0);
await openBox(page);
expected = await rowKeys(page); // the box opens in the saved order again, not the order the drags above left on screen

// A touch cancel puts it back too.
{
  const b = await handleOf(page, expected[0]).boundingBox();
  await down('touch', b.x + b.width / 2, mid(b));
  await go('touch', b.x + b.width / 2, mid(b) + 150, 8);
  check('touch: a card being dragged is out of line', await box(page).locator('[data-dragging]').count() === 1);
  await touch('touchCancel');
  await wait(300);
  check('a cancelled touch puts the card back', JSON.stringify(await rowKeys(page)) === JSON.stringify(expected) && await box(page).locator('[data-dragging]').count() === 0 && await box(page).isVisible());
}

// Let go outside the pop-up: it stays open, the order is right.
{
  const keysNow = await rowKeys(page);
  const b = await handleOf(page, keysNow[3]).boundingBox();
  await down('mouse', b.x + b.width / 2, mid(b));
  await go('mouse', b.x + b.width / 2, 3, 12);
  await up('mouse');
  check('letting go outside the box keeps it open', await box(page).isVisible());
  check('and the card lands first', (await rowKeys(page))[0] === keysNow[3], JSON.stringify(await rowKeys(page)));
}

// Dragging and the arrows work together, in either order.
{
  const keysNow = await rowKeys(page);
  const key = keysNow[5];
  await dragTo(page, 'mouse', key, 2);
  await press(page, key, 'down').tap(); await wait(200);
  check('a drag and then an arrow', JSON.stringify(await rowKeys(page)) === JSON.stringify(placeAt(keysNow, key, 3)), JSON.stringify(await rowKeys(page)));
  await press(page, key, 'up').tap(); await press(page, key, 'up').tap(); await wait(200);
  await dragTo(page, 'touch', key, 6);
  check('arrows and then a drag', (await rowKeys(page)).indexOf(key) === 6, JSON.stringify(await rowKeys(page)));
}

// Nothing is saved until Save; closing undoes it; Save sends one request with the order on screen, and it is there after a reload.
await closeBox();
check('closing without saving left everything as it was', (await home(page)).custom_order === false);
await openBox(page);
const before = await rowKeys(page);
await dragTo(page, 'mouse', before[0], 4);
const onScreen = await rowKeys(page);
let puts = 0;
const counter = (r) => { if (r.url().endsWith('/api/home/cards') && r.method() === 'PUT') puts += 1; };
page.on('request', counter);
const saveSent = page.waitForResponse((r) => r.url().endsWith('/api/home/cards') && r.request().method() === 'PUT');
await box(page).getByRole('button', { name: 'Save', exact: true }).click();
const bodyDrag = (await saveSent).request().postDataJSON();
await wait(800);
page.off('request', counter);
check('Save sends one request with the order on the screen', puts === 1 && JSON.stringify(bodyDrag.order) === JSON.stringify(onScreen), JSON.stringify(bodyDrag));
await page.reload(); await wait(1500);
check('the dragged order is still there after a reload', JSON.stringify((await home(page)).choices.map((c) => c.key)) === JSON.stringify(onScreen));
await openBox(page);
check('and the box opens in it', JSON.stringify(await rowKeys(page)) === JSON.stringify(onScreen));
// A drag that lands where it started changes nothing: no order is sent.
{
  const b = await handleOf(page, onScreen[2]).boundingBox();
  await down('mouse', b.x + b.width / 2, mid(b));
  await go('mouse', b.x + b.width / 2, mid(b) + 8, 4);
  await go('mouse', b.x + b.width / 2, mid(b) - 6, 4);
  await up('mouse');
  const sentNow = page.waitForResponse((r) => r.url().endsWith('/api/home/cards') && r.request().method() === 'PUT');
  await box(page).getByRole('button', { name: 'Save', exact: true }).click();
  const bodyStay = (await sentNow).request().postDataJSON();
  await wait(600);
  check('a drag that lands where it started leaves the order alone (Save sends none)', bodyStay.order === undefined, JSON.stringify(bodyStay));
}

// Save, or closing the box, in the middle of a drag leaves nothing behind.
await api(page, 'PUT', '/api/home/cards', { hidden: [], order: [] });
await page.reload(); await wait(1500);
await openBox(page);
{
  const keysNow = await rowKeys(page);
  const b = await handleOf(page, keysNow[0]).boundingBox();
  await down('mouse', b.x + b.width / 2, mid(b));
  await go('mouse', b.x + b.width / 2, mid(b) + 120, 6);
  await box(page).getByRole('button', { name: 'Close', exact: true }).evaluate((el) => el.click());
  await wait(300);
  await page.mouse.up(); await wait(200);
  check('closing the box in the middle of a drag leaves no card out of line and no hanging listener (Escape does nothing now, the page still works)', await box(page).count() === 0 && await page.evaluate(() => document.querySelectorAll('[data-dragging]').length === 0 && document.body.style.userSelect === ''));
  await openBox(page);
  const b2 = await handleOf(page, keysNow[0]).boundingBox();
  await down('mouse', b2.x + b2.width / 2, mid(b2));
  await go('mouse', b2.x + b2.width / 2, mid(b2) + 120, 6);
  await box(page).getByRole('button', { name: 'Back to the usual', exact: true }).evaluate((el) => el.click());
  await wait(300);
  await page.mouse.up(); await wait(200);
  check('Back to the usual in the middle of a drag puts everything back and leaves nothing behind', JSON.stringify(await rowKeys(page)) === JSON.stringify(usual.usual) && await box(page).locator('[data-dragging]').count() === 0);
  await closeBox();
}

// ---------- a drag that makes the pop-up scroll, at 375x812 and 820x375 ----------
for (const size of [{ width: 375, height: 812 }, { width: 820, height: 375 }]) {
  const tag = `${size.width}x${size.height}`;
  await freshBox(size);
  const dlg = box(page);
  const first = (await rowKeys(page))[0];
  const scrolls = await dlg.evaluate((el) => el.scrollHeight > el.clientHeight + 40);
  check(`${tag}: the list is longer than the box, so it must scroll`, scrolls);
  const hb = await handleOf(page, first).boundingBox();
  const rect = await dlg.boundingBox();
  await down('mouse', hb.x + hb.width / 2, mid(hb));
  await go('mouse', hb.x + hb.width / 2, rect.y + rect.height - 6, 10);
  await wait(2500);
  const scrolledDown = await dlg.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight]);
  check(`${tag}: held near the bottom, the box scrolls by itself, to the end`, scrolledDown[0] > 0 && scrolledDown[1] - scrolledDown[0] <= 2, JSON.stringify(scrolledDown));
  if (size.width === 375) await page.screenshot({ path: `${shots}/home-drag-phone.png` }); // mid-drag, the box scrolled to its end
  await up('mouse');
  const afterDown = await rowKeys(page);
  check(`${tag}: and the card lands last`, afterDown.at(-1) === first && await dlg.isVisible(), JSON.stringify(afterDown));
  const grabbed = afterDown.at(-1);
  const hb2 = await handleOf(page, grabbed).boundingBox();
  const rect2 = await dlg.boundingBox();
  await down('mouse', hb2.x + hb2.width / 2, mid(hb2));
  await go('mouse', hb2.x + hb2.width / 2, rect2.y + 6, 10);
  await wait(2500);
  const scrolledUp = await dlg.evaluate((el) => el.scrollTop);
  check(`${tag}: held near the top, the box scrolls back up by itself`, scrolledUp <= 2, `${scrolledUp}`);
  await up('mouse');
  check(`${tag}: and the card lands first`, (await rowKeys(page))[0] === grabbed, JSON.stringify(await rowKeys(page)));
  // Touch: a swipe on a card's words scrolls the list and moves no card; a drag on the handle moves the card and does not scroll.
  const rows = await rowKeys(page);
  // Start on the words of the row nearest the middle of the box, so the whole swipe is on the screen (at 375 high the fourth row can sit below it).
  const dlgBox = await dlg.boundingBox();
  const labelBoxes = await Promise.all(rows.map((k) => rowOf(page, k).locator('label').boundingBox()));
  const words = labelBoxes.reduce((best, b) => (Math.abs(mid(b) - mid(dlgBox)) < Math.abs(mid(best) - mid(dlgBox)) ? b : best));
  const startTop = await dlg.evaluate((el) => el.scrollTop);
  await down('touch', words.x + 40, mid(words));
  await go('touch', words.x + 40, mid(words) - 100, 12);
  await up('touch');
  const swiped = await dlg.evaluate((el) => el.scrollTop);
  check(`${tag}: a touch swipe on a card's words scrolls the list`, swiped > startTop + 20, `${startTop} -> ${swiped}`);
  check(`${tag}: and moves no card, checks no box`, JSON.stringify(await rowKeys(page)) === JSON.stringify(rows) && (await box(page).locator('input[type=checkbox]:checked').count()) === rows.length);
  // Bring the first two rows fully into the box (at 375 high the list starts below the fold when the box is at the top).
  await dlg.evaluate((el) => { el.scrollTop = 0; }); await wait(200);
  {
    const r0 = await rowOf(page, rows[0]).boundingBox();
    const d0 = await dlg.boundingBox();
    await dlg.evaluate((el, by) => { el.scrollTop += by; }, Math.round(r0.y - d0.y - 80)); await wait(200); // the first row 80px under the top, clear of the edge where a held card makes the box scroll by itself (56px)
  }
  const before2 = await dlg.evaluate((el) => el.scrollTop);
  const key2 = rows[1];
  const hh = await handleOf(page, key2).boundingBox();
  await down('touch', hh.x + hh.width / 2, mid(hh));
  // Up, past the first row: a finger moving up would scroll the box down if the handle let it (moving down at the top could not show that).
  // How far: the first row's own height plus a margin (rows are taller now, each has a size box), so the card's middle passes the first row's middle.
  const row0 = await rowOf(page, rows[0]).boundingBox();
  const row1 = await rowOf(page, key2).boundingBox();
  await go('touch', hh.x + hh.width / 2, mid(hh) - Math.round((row0.height + row1.height) / 2 + 20), 12);
  const during2 = await dlg.evaluate((el) => el.scrollTop);
  const hhNow = await handleOf(page, key2).boundingBox();
  await up('touch');
  const dbg = JSON.stringify({ hh, hhNow, row0, row1, dlg: await dlg.boundingBox(), vp: page.viewportSize() });
  check(`${tag}: a drag on the handle with a finger does not scroll the list`, during2 === before2, `${before2} -> ${during2}`);
  check(`${tag}: and it moved the card up`, (await rowKeys(page)).indexOf(key2) === 0, dbg + JSON.stringify(await rowKeys(page)));
  check(`${tag}: nothing scrolls sideways`, (await sideways(page)) <= 0 && await dlg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  if (size.width === 375) {
    await dlg.evaluate((el) => { el.scrollTop = 0; }); await wait(200);
    await page.screenshot({ path: `${shots}/home-customize-375.png` });
    const small = await dlg.evaluate((el) => [...el.querySelectorAll('button, select, input[type=checkbox], [data-handle]')].filter((c) => { const r = c.getBoundingClientRect(); const label = c.closest('label'); const h = label ? Math.max(r.height, label.getBoundingClientRect().height) : r.height; return r.width > 0 && h < 43.5; }).map((c) => (c.getAttribute('aria-label') || c.textContent || c.tagName).slice(0, 30)));
    check('375: every button, select and handle in Customize is at least 44px tall', small.length === 0, small.join('; '));
    // Sizes do nothing on a phone (one column), so the choice is not offered there.
    check('375: no size choice is shown on a phone', await dlg.evaluate((el) => [...el.querySelectorAll('select[data-size]')].every((x) => x.getClientRects().length === 0)) && await dlg.locator('select[data-size]').count() > 0);
  }
  await closeBox();
}

// ---------- an older Life Is that cannot save an order: no handles, and no arrows; the check boxes still work ----------
await page.route('**/api/home', async (route) => {
  if (route.request().method() !== 'GET') return route.continue();
  const real = await route.fetch();
  const json = await real.json();
  delete json.usual; delete json.custom_order;
  return route.fulfill({ response: real, json });
});
await page.setViewportSize({ width: 375, height: 812 });
await page.goto(base + '/'); await wait(1500);
await openBox(page);
check('older Life Is: no handles and no arrows', await box(page).locator('[data-handle]').count() === 0 && await box(page).locator('[data-move]').count() === 0);
check('older Life Is: the words do not mention dragging', !/Drag/.test(await box(page).innerText()));
await box(page).locator('input[type=checkbox]').first().focus();
await page.keyboard.press('Space');
check('older Life Is: a check box still works with the keyboard', !(await box(page).locator('input[type=checkbox]').first().isChecked()));
await page.unroute('**/api/home');
await page.keyboard.press('Escape'); await wait(300);

// ---------- widths: 360, 375, 768, 1194, and large text: nothing wider than the screen, nothing cut off, 44px controls ----------
for (const [w, h, big] of [[360, 740, false], [375, 812, false], [768, 1024, false], [1194, 834, false], [360, 740, true], [375, 812, true]]) {
  const tag = `${w}x${h}${big ? ' with large text' : ''}`;
  await page.setViewportSize({ width: w, height: h });
  await page.goto(base + '/'); await wait(1200);
  if (big) await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
  await openBox(page);
  const r = await box(page).evaluate((el) => {
    const d = el.getBoundingClientRect();
    const rows = [...el.querySelectorAll('[data-card-row]')];
    const small = [...el.querySelectorAll('[data-handle], [data-move]')].filter((b) => b.getBoundingClientRect().width < 43.5 || b.getBoundingClientRect().height < 43.5).length;
    const cut = rows.filter((row) => [...row.querySelectorAll('[data-handle], [data-move], label')].some((c) => { const b = c.getBoundingClientRect(); return b.right > d.right + 1 || b.left < d.left - 1; })).length;
    const overlap = rows.filter((row) => { const parts = [...row.querySelectorAll('[data-handle], [data-move], label')].map((c) => c.getBoundingClientRect()); return parts.some((a, i) => parts.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)); }).length;
    const wordsCut = [...el.querySelectorAll('[id^=card-name-]')].filter((n) => n.scrollWidth > n.clientWidth + 1).length;
    return { sideways: el.scrollWidth > el.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1, small, cut, overlap, wordsCut, rows: rows.length };
  });
  check(`${tag}: the box does not scroll sideways, nothing is cut off, nothing overlaps, names are whole`, !r.sideways && r.cut === 0 && r.overlap === 0 && r.wordsCut === 0, JSON.stringify(r));
  check(`${tag}: every handle and arrow is at least 44 by 44`, r.small === 0 && r.rows > 0, JSON.stringify(r));
  if (w === 1194) {
    // the iPad: the handle works with a mouse here too, and the picture is taken below
  }
  await page.keyboard.press('Escape'); await wait(250);
}

// ---------- dark, light: the handle and the dragged row ----------
await page.setViewportSize({ width: 375, height: 812 });
await page.evaluate(() => { try { localStorage.setItem('lifeis.theme', 'dark'); } catch { /* none */ } });
await page.goto(base + '/'); await wait(1300);
await openBox(page);
check('dark: the words in the box, handles and arrows included, are readable', (await weak(page, 'Customize Home')).length === 0, (await weak(page, 'Customize Home')).join('; '));
await page.screenshot({ path: `${shots}/home-order-drag-box-dark-375.png` });
{
  const keysNow = await rowKeys(page);
  const b = await handleOf(page, keysNow[1]).boundingBox();
  await down('mouse', b.x + b.width / 2, mid(b));
  await go('mouse', b.x + b.width / 2, mid(b) + 90, 8);
  check('dark: the row being dragged is readable too', (await weak(page, 'Customize Home')).length === 0, (await weak(page, 'Customize Home')).join('; '));
  await page.keyboard.press('Escape'); await page.mouse.up(); await wait(200);
}
await page.keyboard.press('Escape'); await wait(300);
await page.evaluate(() => { try { localStorage.setItem('lifeis.theme', 'light'); } catch { /* none */ } });
await page.goto(base + '/'); await wait(1200);

// ---------- dark ----------
await page.evaluate(() => { try { localStorage.setItem('lifeis.theme', 'dark'); } catch { /* none */ } });
await page.reload(); await wait(1500);
check('dark: Home is dark', await page.evaluate(() => document.documentElement.classList.contains('dark')));
await openBox(page);
const darkWeak = await weak(page, 'Customize Home');
check('dark: the words in the box are readable (4.5 to 1)', darkWeak.length === 0, darkWeak.join('; '));
await page.screenshot({ path: `${shots}/home-order-dark-375.png` });
await page.keyboard.press('Escape'); await wait(300);
await page.evaluate(() => { try { localStorage.setItem('lifeis.theme', 'light'); } catch { /* none */ } });
await page.reload(); await wait(1200);
await openBox(page);
const lightWeak = await weak(page, 'Customize Home');
check('light: the words in the box are readable (4.5 to 1)', lightWeak.length === 0, lightWeak.join('; '));
await page.keyboard.press('Escape'); await wait(300);
check('no sideways scroll at the end', (await sideways(page)) <= 0);
await phone.close();

// ---------- the iPad: the box at 1194x834, dark ----------
const pad = await context('dark', { width: 1194, height: 834 });
const ipad = await pad.newPage();
watch(ipad, 'ipad');
await ipad.addInitScript(() => { try { localStorage.setItem('lifeis.theme', 'dark'); } catch { /* none */ } });
await signIn(ipad);
await ipad.goto(base + '/'); await wait(1500);
await openBox(ipad);
const padWeak = await weak(ipad, 'Customize Home');
check('iPad, dark: the words in the box are readable', padWeak.length === 0, padWeak.join('; '));
check('iPad: the arrows are at least 44px square', await box(ipad).locator('[data-move]').evaluateAll((bs) => bs.every((b) => b.getBoundingClientRect().width >= 43.5 && b.getBoundingClientRect().height >= 43.5)));
await ipad.screenshot({ path: `${shots}/home-order-ipad-1194.png` });

// ---------- Wide or Normal, on the iPad ----------
/** A box's width as a share of the grid's: 1 is a whole row, about a half is half. */
const share = (card) => ipad.evaluate((sel) => document.querySelector(sel).getBoundingClientRect().width / document.querySelector('[data-home-grid]').getBoundingClientRect().width, card);
const sizeOf = (key) => box(ipad).locator(`select[data-size="${key}"]`);
check('iPad: every card and Don\'t forget have a size choice, at least 44px tall', await box(ipad).locator('select[data-size]').count() === (await box(ipad).locator('[data-card-row]').count()) + 1
  && await box(ipad).locator('select[data-size]').evaluateAll((all) => all.every((x) => x.getBoundingClientRect().height >= 43.5)));
check('iPad: The next three days starts Wide, the jot line Normal', await sizeOf('days').inputValue() === 'wide' && await sizeOf('jot').inputValue() === 'normal' && await sizeOf('forget').inputValue() === 'wide');
await sizeOf('jot').selectOption('wide');
await sizeOf('days').selectOption('normal');
await box(ipad).getByRole('button', { name: 'Save' }).click(); await wait(1200);
await ipad.reload(); await wait(1500);
check('iPad: the sizes are saved and the boxes take them', await share('[data-card="jot"]') > 0.98 && await share('[aria-label="The next three days"]') < 0.52, `${await share('[data-card="jot"]')} ${await share('[aria-label="The next three days"]')}`);
await openBox(ipad);
await box(ipad).getByRole('button', { name: 'Back to the usual' }).click();
await box(ipad).getByRole('button', { name: 'Save' }).click(); await wait(1200);
check('iPad: Back to the usual brings back the usual sizes', await share('[data-card="jot"]') < 0.52 && await share('[aria-label="The next three days"]') > 0.98);
await browser.close();
