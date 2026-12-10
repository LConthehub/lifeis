// Recipes from a book (an epub), on a Life Is you host: the switch is off until turned on, then a made-up DRM-free book
// is looked over, saved the whole-book way and the one-at-a-time way, a locked book is refused, and the recipes stay
// marked as from the book. Phone size (375px) throughout.
import { crc32, deflateRawSync } from 'node:zlib';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const say = (what, ok, extra = '') => console.log((ok ? 'ok   ' : 'FAIL ') + what + (!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''));

// ---- a small made-up book, made the way an epub is: a zip of web pages ----
function zip(files) {
  const parts = []; const directory = []; let offset = 0;
  for (const [path, text] of files) {
    const name = Buffer.from(path, 'utf8'); const plain = Buffer.from(text); const packed = deflateRawSync(plain);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0); shared.writeUInt16LE(0x0800, 2); shared.writeUInt16LE(8, 4);
    shared.writeUInt32LE(crc32(plain), 10); shared.writeUInt32LE(packed.length, 14); shared.writeUInt32LE(plain.length, 18); shared.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), shared, name, packed]);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); shared.copy(entry, 6); entry.writeUInt32LE(offset, 42);
    directory.push(entry, name); parts.push(local); offset += local.length;
  }
  const dir = Buffer.concat(directory); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}
const page_ = (body) => `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`;
const BOOK = [
  ['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
  ['OEBPS/content.opf', '<package><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Weeknight Suppers</dc:title></metadata><manifest><item id="a" href="about.xhtml" media-type="application/xhtml+xml"/><item id="b" href="bean.xhtml" media-type="application/xhtml+xml"/><item id="c" href="chicken.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/><itemref idref="c"/></spine></package>'],
  ['OEBPS/about.xhtml', page_('<h1>About this book</h1><p>Charlie and Loretta wrote these suppers for Hank and George the dog. Cook what you like.</p>')],
  ['OEBPS/bean.xhtml', page_('<h2>Bean rice</h2><p>Serves 4</p><p>Prep: 10 minutes | Cook time: 25 minutes</p><h3>Ingredients</h3><ul><li>1 cup rice</li><li>1 can (15 oz) black beans</li><li>2 cups water</li><li>1 tsp salt</li></ul><h3>Directions</h3><ol><li>Rinse the rice.</li><li>Put the rice, beans, water and salt in a pot.</li><li>Cook until the water is gone, about 20 minutes.</li></ol>')],
  ['OEBPS/chicken.xhtml', page_('<h2>Chicken and rice</h2><p>A one pot supper.</p><p>Serves 6</p><ul><li>4 chicken thighs</li><li>1 1/2 cups rice</li><li>3 cups broth</li></ul><ol><li>Brown the chicken in a wide pot.</li><li>Add the rice and broth.</li><li>Cover and cook for 30 minutes.</li></ol>')],
];
const book = zip(BOOK);
const locked = zip([...BOOK, ['META-INF/rights.xml', '<rights/>']]);
const named = (name, buffer) => ({ name, mimeType: 'application/epub+zip', buffer });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 700) => page.waitForTimeout(ms);
const dialog = page.getByRole('dialog');
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); return { status: r.status, json: t && t[0] === '{' || t[0] === '[' ? JSON.parse(t) : null }; }, [method, address, body]);
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= 375 && document.body.scrollWidth <= 375);
const smallControls = () => page.evaluate(() => [...document.querySelectorAll('[role=dialog] button, [role=dialog] summary, [role=dialog] label, [role=dialog] input[type=file], main button, main summary')]
  .filter((n) => n.getBoundingClientRect().width > 0 && n.getBoundingClientRect().height < 43.5 && !n.closest('nav')).map((n) => [n.textContent.trim().slice(0, 25), Math.round(n.getBoundingClientRect().height)]));
const insideBox = () => page.evaluate(() => {
  const box = (document.querySelector('[role=dialog]') ?? document.querySelector('main')).getBoundingClientRect();
  return [...document.querySelectorAll('[role=dialog] input, [role=dialog] select, main input, main select')].filter((n) => n.type !== 'checkbox' && n.getBoundingClientRect().width > 0)
    .filter((n) => n.getBoundingClientRect().right > box.right + 1 || n.getBoundingClientRect().left < box.left - 1).map((n) => n.name || n.type);
});
async function openMore() { const more = page.getByRole('button', { name: 'More', exact: true }); if ((await more.count()) && (await more.first().getAttribute('aria-expanded')) === 'false') { await more.first().click(); await wait(250); } }
async function bookWay() {
  await page.goto(base + '/recipes'); await wait(900);
  await openMore(); await page.getByRole('button', { name: 'Import one' }).click(); await wait(400);
}

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---- off at first ----
await bookWay();
say('with the switch off, the import has no book way', (await dialog.getByRole('button', { name: 'From an epub book' }).count()) === 0);
await page.keyboard.press('Escape'); await wait(300);
const off = await send('POST', '/api/kitchen/book-import/read', { file: book.toString('base64') });
say('and the server refuses a book: ' + off.status, off.status === 403);

// ---- turn it on in Settings ----
await page.goto(base + '/settings/data#recipe-books'); await wait(1200);
const box = page.locator('[data-book-import] input[type=checkbox]');
say('Settings has the switch, and it is off', (await box.count()) === 1 && !(await box.isChecked()));
say('it says the recipes stay private', /Recipes from your books stay private to your household\./.test(await page.locator('main').innerText()));
await box.check(); await wait(800);
say('it can be turned on', (await send('GET', '/api/kitchen/book-import')).json.on === true);
await page.locator('[data-book-import]').scrollIntoViewIfNeeded();
await page.locator('[data-book-import] summary').click().catch(() => {}); await wait(300);
await page.locator('[data-book-import]').screenshot({ path: shots + '/epub-import-switch-375.png' });
say('Settings fits 375px with big controls', (await noSideways()) && (await smallControls()).length === 0, JSON.stringify(await smallControls()));

// ---- the whole book ----
await bookWay();
await dialog.getByRole('button', { name: 'From an epub book' }).click(); await wait(300);
await dialog.getByLabel('Choose an epub book').setInputFiles(named('Weeknight Suppers.epub', book)); await wait(1500);
const look = await dialog.innerText();
say('the list finds the two recipes and not the chapter about the book', /Weeknight Suppers/.test(look) && /2 recipes found/.test(look) && /Bean rice/.test(look) && /Chicken and rice/.test(look) && !/About this book/.test(look), look);
say('both start checked', (await dialog.locator('input[type=checkbox]:checked').count()) === 2);
say('nothing is kept by looking', (await send('GET', '/api/kitchen/recipes')).json.length === 0);
await dialog.locator('li details summary').first().click(); await wait(300);
say('what will be saved can be looked at first', /1 cup rice/.test(await dialog.innerText()) && /Rinse the rice\./.test(await dialog.innerText()));
await dialog.locator('li details summary').first().click(); await wait(200);
await page.screenshot({ path: shots + '/epub-import-whole-375.png' });
say('the list fits 375px, controls are big, inputs stay inside', (await noSideways()) && (await smallControls()).length === 0 && (await insideBox()).length === 0, JSON.stringify([await smallControls(), await insideBox()]));
await dialog.getByLabel(/Chicken and rice/).uncheck(); await wait(200);
await dialog.getByRole('button', { name: 'Save 1 recipe' }).click(); await wait(1200);
say('it says what was saved', /Saved 1 recipe\./.test(await dialog.innerText()) && /Weeknight Suppers/.test(await dialog.innerText()), await dialog.innerText());
await dialog.getByRole('button', { name: 'Done' }).click(); await wait(900);
let all = (await send('GET', '/api/kitchen/recipes')).json;
say('only the checked recipe landed', all.length === 1 && all[0].title === 'Bean rice', JSON.stringify(all.map((r) => r.title)));
const bean = (await send('GET', '/api/kitchen/recipes/' + all[0].id)).json;
say('it has the book as its source, with servings, times, ingredients and steps', bean.source_url === 'Book: Weeknight Suppers' && bean.servings === 4 && bean.prep_minutes === 10 && bean.cook_minutes === 25 && bean.ingredients.length === 4 && bean.steps.length === 3, JSON.stringify(bean).slice(0, 300));
await page.goto(base + '/recipes/' + all[0].id); await wait(900);
say('the recipe shows the book it is from', /Book: Weeknight Suppers/.test(await page.locator('main').innerText()));

// ---- one at a time ----
await bookWay();
await dialog.getByRole('button', { name: 'From an epub book' }).click(); await wait(300);
await dialog.getByLabel('Choose an epub book').setInputFiles(named('Weeknight Suppers.epub', book)); await wait(1500);
await dialog.getByRole('button', { name: 'One at a time' }).click(); await wait(300);
const chapters = await dialog.innerText();
say('the chapters are listed, with the recipes under them', /About this book/.test(chapters) && /No recipe found here\./.test(chapters) && /Bean rice/.test(chapters) && /Chicken and rice/.test(chapters), chapters);
await page.screenshot({ path: shots + '/epub-import-list-375.png' });
await dialog.getByRole('button', { name: /Chicken and rice/ }).click(); await wait(300);
const one = await dialog.innerText();
say('one recipe shows what will be saved', /Serves 6/.test(one) && /4 chicken thighs/.test(one) && /Brown the chicken/.test(one) && (await dialog.getByRole('button', { name: 'Save this recipe' }).count()) === 1);
await page.screenshot({ path: shots + '/epub-import-pick-375.png' });
say('the pick screen fits 375px', (await noSideways()) && (await smallControls()).length === 0, JSON.stringify(await smallControls()));
await dialog.getByRole('button', { name: 'Save this recipe' }).click(); await wait(1200);
say('saved one', /Saved 1 recipe\./.test(await dialog.innerText()));
await dialog.getByRole('button', { name: 'Done' }).click(); await wait(800);
all = (await send('GET', '/api/kitchen/recipes')).json;
say('both recipes are there, once each', all.map((r) => r.title).sort().join('|') === 'Bean rice|Chicken and rice', JSON.stringify(all.map((r) => r.title)));

// ---- a locked book ----
await bookWay();
await dialog.getByRole('button', { name: 'From an epub book' }).click(); await wait(300);
await dialog.getByLabel('Choose an epub book').setInputFiles(named('Locked.epub', locked)); await wait(1500);
const drm = await dialog.innerText();
say('a locked book says so, in plain words', drm.includes('This book is locked (DRM). Life Is only reads books without DRM.'), drm);
say('and shows no recipes', (await dialog.locator('[data-look=book]').count()) === 0);
await page.screenshot({ path: shots + '/epub-import-drm-375.png' });
say('the locked message fits 375px', await noSideways());
await page.keyboard.press('Escape'); await wait(300);

// ---- off again ----
await page.goto(base + '/settings/data#recipe-books'); await wait(1200);
await page.locator('[data-book-import] input[type=checkbox]').uncheck(); await wait(800);
say('turned off, the server refuses again', (await send('POST', '/api/kitchen/book-import/read', { file: book.toString('base64') })).status === 403);
await bookWay();
say('and the way is gone from the import', (await dialog.getByRole('button', { name: 'From an epub book' }).count()) === 0);

console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
await browser.close();
