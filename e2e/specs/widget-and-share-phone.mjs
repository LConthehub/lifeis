// The Home Screen widget and "Share, then Life Is", from the pages' side, when the phone keeps its own data (dist-device).
// There is no phone here: stand-ins keep the widget's picture and hand over what was shared, and a made-up recipe page is
// answered by a stand-in for the phone's way out. What the phones draw is checked by scripts/android-look.sh and
// scripts/iphone-look.sh.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
await context.addInitScript(() => {
  const space = { picture: null, writes: 0, clears: 0, pins: 0 };
  window.lifeisTryWidget = {
    setPicture: async ({ picture }) => { space.picture = JSON.parse(picture); space.writes += 1; },
    clear: async () => { space.picture = null; space.clears += 1; },
    status: async () => ({ available: true, canPin: true }),
    pin: async () => { space.pins += 1; },
  };
  window.playWidget = space;
  // What was shared waits in sessionStorage, so it is still there when the page opens afresh, as on a phone.
  const waiting = () => JSON.parse(sessionStorage.getItem('playShared') ?? '[]');
  let heard = null;
  window.lifeisTrySharedIn = {
    take: async () => { const all = waiting(); const one = all.shift(); sessionStorage.setItem('playShared', JSON.stringify(all)); return one ? { ...(typeof one === 'string' ? { text: one } : one), left: all.length } : {}; },
    addListener: async (_, fn) => { heard = fn; return { remove() {} }; },
  };
  window.playShare = (texts) => { sessionStorage.setItem('playShared', JSON.stringify([...waiting(), ...texts])); return heard?.({}); };
  // The reminders' stand-in is given the app's own requests, which is how things are set up below.
  window.lifeisTryNotifications = new Proxy({ axios: null }, { get: (o, k) => (k in o ? o[k] : typeof k === 'symbol' || k === 'then' ? undefined : async () => ({ display: 'denied', notifications: [] })), set: (o, k, v) => { o[k] = v; return true; } });
  const pages = {
    'https://recipes.example.com/cornbread': { name: 'Skillet cornbread', lines: ['2 cups cornmeal', '2 cups buttermilk', '1 tsp salt &amp; a pinch'], steps: ['Heat the skillet.', 'Bake 20 minutes.'] },
    'https://recipes.example.com/beans': { name: 'Pot of beans', lines: ['1 lb pinto beans'], steps: ['Simmer until soft.'] },
    'http://192.168.1.20/soup': { name: 'House soup', lines: ['1 onion'], steps: ['Simmer.'] },
  };
  window.playAsked = [];
  window.lifeisTryOutside = async (url) => {
    window.playAsked.push(url);
    const page = pages[url];
    const html = page && `<title>${page.name}</title><script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: page.name, recipeIngredient: page.lines, recipeInstructions: page.steps.map((text) => ({ '@type': 'HowToStep', text })) })}</script>`;
    return { status: page ? 200 : 403, type: 'text/html', header: () => null, json: async () => ({}), bytes: async () => new TextEncoder().encode(html ?? '') };
  };
});
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
const wait = (ms = 700) => page.waitForTimeout(ms);
const widget = () => page.evaluate(() => window.playWidget);
const share = (...texts) => page.evaluate((all) => window.playShare(all), texts);
const ask = (method, url, data) => page.evaluate(async ([m, u, d]) => (await window.lifeisTryNotifications.axios({ method: m, url: u, data: d })).data, [method, url, data]);
const dayOf = (plus) => { const d = new Date(); d.setDate(d.getDate() + plus); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const dialog = page.getByRole('dialog');

await page.goto(base + '/'); await wait(1500);
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
await dialog.waitFor({ timeout: 6000 }).catch(() => {});
if (await dialog.isVisible().catch(() => false)) {
  const all = dialog.getByRole('button', { name: 'Choose everything myself' });
  for (let i = 0; i < 3 && !(await all.isVisible().catch(() => false)); i += 1) { await dialog.getByRole('button', { name: 'Next', exact: true }).click(); await wait(800); }
  await all.click(); await wait(800);
  await dialog.getByText('Food', { exact: true }).first().click();
  await dialog.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
}

// ---- The widget: off until it is turned on ----
await ask('post', '/api/kitchen/grocery', { label: 'Buttermilk' });
await ask('post', '/api/kitchen/plan', { day: dayOf(0), meal: 'dinner', title: 'Chicken and rice' });
await ask('post', '/api/kitchen/plan', { day: dayOf(0), meal: 'lunch', title: 'Lunch thing' });
await ask('post', '/api/kitchen/plan', { day: dayOf(1), meal: 'dinner', title: 'Soup' });
await wait(1800);
check('nothing is copied while the widget is off', (await widget()).writes === 0 && (await widget()).picture === null, JSON.stringify(await widget()));
await page.goto(base + '/settings/connections#home-widget'); await wait(1800);
const row = page.locator('[data-home-widget-setting]');
const said = await row.innerText();
check('Settings says what is copied and who can read it, before the switch', /this week's dinners and what is still to buy/.test(said) && /Anyone who can see your Home Screen can read it/.test(said) && /Nothing is sent anywhere/.test(said) && !(await page.locator('input[name=home-widget-on]').isChecked()), said);
check('the row fits the phone', await page.evaluate(() => document.documentElement.scrollWidth <= 375));
await page.locator('input[name=home-widget-on]').check(); await wait(1200);
let pic = (await widget()).picture;
check('turning it on hands over tonight and tomorrow, and the list', pic?.dinners?.length === 7 && pic.dinners[0].day === dayOf(0) && pic.dinners[0].dinner === 'Chicken and rice' && pic.dinners[1].dinner === 'Soup' && pic.dinners[2].dinner === '' && pic.buy.count === 1 && pic.buy.lines[0] === 'Buttermilk', JSON.stringify(pic));
check('no other meal is in it', !JSON.stringify(pic).includes('Lunch thing'));
check('with its words and the theme\'s colors, light and dark', pic?.words.dinner === 'Dinner' && pic.words.toBuy === '{n} to buy' && /^#[0-9a-f]{6}$/.test(pic.look.light.page) && /^#[0-9a-f]{6}$/.test(pic.look.dark.page) && pic.look.mode === 'system', JSON.stringify(pic?.look));
await page.screenshot({ path: `${shots}/home-widget-setting.png` });
await page.getByRole('button', { name: 'Add it to your Home Screen' }).click(); await wait(300);
check('Android can offer to place it', (await widget()).pins === 1);

const line = await ask('post', '/api/kitchen/grocery', { label: 'Collards', amount: '2 bunches' }); await wait(2000);
pic = (await widget()).picture;
check('a new line reaches the widget by itself', pic.buy.count === 2 && pic.buy.lines.some((l) => l.startsWith('Collards')), JSON.stringify(pic.buy));
const id = (Array.isArray(line) ? line : await ask('get', '/api/kitchen/grocery')).find((g) => g.label === 'Buttermilk').id;
await ask('post', `/api/kitchen/grocery/${id}/tick`, { done: true, put_away: false }); await wait(2000);
check('a checked line leaves it', (await widget()).picture.buy.count === 1);
const writes = (await widget()).writes;
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(800);
check('the same picture is not handed over twice', (await widget()).writes === writes);
for (let i = 0; i < 24; i += 1) await ask('post', '/api/kitchen/grocery', { label: `Thing number ${i}` });
await wait(2200);
pic = (await widget()).picture;
check('a long list is cut to 20 lines, with the true count', pic.buy.lines.length === 20 && pic.buy.count === 25, JSON.stringify(pic.buy).slice(0, 200));
await page.evaluate(() => { localStorage.setItem('lifeis.look', 'term'); localStorage.setItem('lifeis.theme', 'dark'); window.lifeisApplyTheme(); window.dispatchEvent(new Event('lifeis-look')); }); await wait(2000);
check('another theme recolors it', (await widget()).picture.look.mode === 'dark' && (await widget()).picture.look.dark.page !== pic.look.dark.page);
await page.evaluate(() => { localStorage.removeItem('lifeis.look'); localStorage.removeItem('lifeis.theme'); window.lifeisApplyTheme(); });
await page.goto(base + '/privacy-check'); await wait(1800);
check('the Privacy checkup lists it', /Home Screen widget/.test(await page.locator('body').innerText()));
await page.goto(base + '/settings/connections#home-widget'); await wait(1800);
await page.locator('input[name=home-widget-on]').uncheck(); await wait(600);
check('turning it off deletes the copy', (await widget()).picture === null && (await widget()).clears > 0);

// ---- A recipe page shared while Life Is is open ----
await share('Skillet cornbread | A Site https://recipes.example.com/cornbread'); await wait(2500);
const draft = await dialog.innerText().catch(() => '');
check('a shared page opens as a draft to look over', /Look it over, then save/.test(draft) && page.url().endsWith('/recipes'), `${page.url()} ${draft}`);
check('with its words as the site wrote them', (await dialog.getByLabel('Name *').inputValue()) === 'Skillet cornbread' && (await dialog.getByLabel(/^Ingredients/).inputValue()) === '2 cups cornmeal\n2 cups buttermilk\n1 tsp salt & a pinch' && (await dialog.getByLabel(/^Method/).inputValue()) === 'Heat the skillet.\n\nBake 20 minutes.', await dialog.getByLabel(/^Ingredients/).inputValue());
check('and where it is from', (await dialog.getByLabel("Where it's from").inputValue()) === 'https://recipes.example.com/cornbread');
check('nothing is saved yet', (await ask('get', '/api/kitchen/recipes')).length === 0);
await page.screenshot({ path: `${shots}/shared-recipe-draft.png` });
// Another one while this is still open waits its turn.
await share('https://recipes.example.com/beans'); await wait(1200);
check('a second one does not take the place of an unsaved draft', (await dialog.getByLabel('Name *').inputValue()) === 'Skillet cornbread');
await dialog.getByRole('button', { name: 'Save', exact: true }).click(); await wait(2500);
check('saving keeps the first, and the second comes up', (await ask('get', '/api/kitchen/recipes')).map((r) => r.title).join() === 'Skillet cornbread' && (await dialog.getByLabel('Name *').inputValue().catch(() => '')) === 'Pot of beans', JSON.stringify((await ask('get', '/api/kitchen/recipes')).map((r) => r.title)));
await dialog.getByRole('button', { name: 'Save', exact: true }).click(); await wait(1800);
check('the last one saved opens', /\/recipes\/\d+$/.test(page.url()), page.url());

// ---- Shared while Life Is was closed, several at once (an iPhone) ----
await page.evaluate(() => sessionStorage.setItem('playShared', JSON.stringify(['https://recipes.example.com/beans', 'https://recipes.example.com/refused'])));
await page.goto(base + '/'); await wait(4000);
check('one shared while it was closed opens as it starts, and says another is waiting', (await dialog.getByLabel('Name *').inputValue().catch(() => '')) === 'Pot of beans' && /1 more shared recipe comes up after this one/.test(await dialog.innerText()), await dialog.innerText().catch(() => page.url()));
await page.keyboard.press('Escape'); await wait(2500);
const refused = await dialog.innerText().catch(() => '');
check('a site that refuses Life Is says so and what to do, with the address kept', /wouldn't give the page/.test(refused) && /use "Paste the text" instead/.test(refused) && (await dialog.getByLabel("The recipe's web address").inputValue()) === 'https://recipes.example.com/refused', refused);
await page.keyboard.press('Escape'); await wait(600);
check('then nothing is left waiting', !(await dialog.isVisible().catch(() => false)));

// ---- From Safari on an iPhone, with the recipe read from the page that was open ----
await page.evaluate(() => { window.playAsked.length = 0; });
await share({ text: 'https://recipes.example.com/refused', page: '<title>Peach cobbler | A Site</title><script type="application/ld+json">{"@type":"Recipe","name":"Peach cobbler","recipeIngredient":["6 peaches"],"recipeInstructions":["Bake until bubbling."]}</script>' }); await wait(2500);
check('a recipe Safari read comes in though its site refuses Life Is', (await dialog.getByLabel('Name *').inputValue().catch(() => '')) === 'Peach cobbler' && (await dialog.getByLabel(/^Ingredients/).inputValue().catch(() => '')) === '6 peaches', await dialog.innerText().catch(() => page.url()));
check('and the site is not asked for anything', (await page.evaluate(() => window.playAsked.length)) === 0);
await page.keyboard.press('Escape'); await wait(600);
await share({ text: 'https://recipes.example.com/beans', page: '<title>No recipe here</title>' }); await wait(2500);
check('with no recipe in it, the site is asked', (await dialog.getByLabel('Name *').inputValue().catch(() => '')) === 'Pot of beans' && (await page.evaluate(() => window.playAsked.join())) === 'https://recipes.example.com/beans', await dialog.innerText().catch(() => page.url()));
await page.keyboard.press('Escape'); await wait(600);

// ---- An address at home, and words with no address ----
await page.evaluate(() => { window.playAsked.length = 0; });
await share('http://192.168.1.20/soup'); await wait(1200);
check('an address at home is filled in but not read until the person taps', (await dialog.getByLabel("The recipe's web address").inputValue()) === 'http://192.168.1.20/soup' && (await page.evaluate(() => window.playAsked.length)) === 0);
await dialog.getByRole('button', { name: 'Read it' }).click(); await wait(1500);
check('and is read after the tap', (await dialog.getByLabel('Name *').inputValue().catch(() => '')) === 'House soup');
await page.keyboard.press('Escape'); await wait(600);
await share('Gran\'s biscuits\n\nIngredients\n2 cups flour\n\nMethod\nBake them.'); await wait(1200);
check('shared words open under Paste the text, as they were', (await dialog.getByLabel('Recipe text').inputValue()) === 'Gran\'s biscuits\n\nIngredients\n2 cups flour\n\nMethod\nBake them.');
await browser.close();
