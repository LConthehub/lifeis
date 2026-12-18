// The two-minute start: a family with two children and a dog is set up in four short steps, with a sample to look
// at; the front page then helps them get going; clearing the examples keeps one they changed; a household that
// skips, or closes it part way, gets what it asked for.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8041';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const wait = (page, ms = 700) => page.waitForTimeout(ms);
const flat = (s) => s.replace(/\s+/g, ' ');
const day = (n) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const bad = [];
const watch = (page) => {
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
  page.on('dialog', (d) => d.accept());
};
const api = (page, method, path, body) => page.evaluate(async ([m, p, b]) => {
  const r = await fetch(p, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
  return { status: r.status, json: r.status === 204 ? null : await r.json().catch(() => null) };
}, [method, path, body]);
const signUp = async (page, name, makeIt) => {
  await page.goto(base + '/'); await wait(page, 1000);
  await page.getByRole('textbox').first().fill(name);
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: makeIt ? /Make my account/ : /Sign in/ }).click(); await wait(page, 2000);
};
/** On the phone: nothing sideways, and every control in the dialog at least 44px tall. */
/** The first-level rows of the hobby lines in a fieldset: what each says (its label, without the hidden words). */
const lineRows = (box) => box.evaluate((el) => [...el.querySelectorAll(':scope > div > label, :scope > div > div > label')].map((l) => l.querySelector('.font-medium').firstChild.textContent.replace(/\s+/g, ' ').trim()));
const choiceRows = (box) => box.evaluate((el) => [...el.querySelectorAll(':scope fieldset label')].map((l) => l.innerText.replace(/\s+/g, ' ').trim()));
const fits = async (page, label) => {
  const r = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    const small = [];
    for (const el of d.querySelectorAll('button, select, a, input:not([type=checkbox]):not([type=radio])')) {
      const b = el.getBoundingClientRect();
      if (b.width > 0 && b.height < 43.5) small.push(`${el.tagName} "${(el.innerText || el.getAttribute('aria-label') || el.placeholder || '').slice(0, 30)}" ${Math.round(b.height)}px`);
    }
    for (const el of d.querySelectorAll('input[type=checkbox], input[type=radio]')) {
      const b = (el.closest('label') ?? el).getBoundingClientRect();
      if (b.height < 43.5) small.push(`${el.type} ${Math.round(b.height)}px`);
    }
    return { sideways: document.documentElement.scrollWidth > window.innerWidth + 1 || d.scrollWidth > d.clientWidth + 1, small };
  });
  check(`${label}: nothing scrolls sideways at 375px and every control is at least 44px tall`, !r.sideways && r.small.length === 0, r.sideways ? 'sideways scroll' : r.small.join('; '));
};

// ---------- a family, all four steps, with the sample ----------
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const page = await context.newPage();
watch(page);
await signUp(page, 'ana', true);
const dlg = page.getByRole('dialog');
check('a brand-new household is asked the short start, a dialog with a name', await dlg.isVisible() && (await dlg.getAttribute('aria-label')) === 'A two-minute start');
let t = flat(await dlg.innerText());
check('the first question is what bugs you most, with six plain choices, and no server needed', /What bugs you most at home\?/.test(t) && (await dlg.getByRole('radio').count()) === 6 && /Most people need no server/.test(t), t.slice(0, 160));
check('and it can be skipped from there', await dlg.getByRole('button', { name: 'Skip, show me everything' }).isVisible());
await fits(page, 'the first question');
await dlg.getByLabel(/^Meals: what to cook/).check();
await dlg.getByRole('button', { name: 'Next' }).click(); await wait(page, 900);
await dlg.getByText('Who lives here?').waitFor({ timeout: 15000 }).catch(() => {});
t = flat(await dlg.innerText());
check('step 1 says which step it is, asks who lives here, and says the adults get no sign-ins', /Step 1 of 4/.test(t) && /Who lives here\?/.test(t) && /This only names them; it does not make sign-ins/.test(t), t.slice(0, 120));
check('"Skip, show me everything" is there, once', await dlg.getByRole('button', { name: 'Skip, show me everything' }).count() === 1);
check('Back is out of reach on the first step', await dlg.getByRole('button', { name: 'Back' }).isDisabled());
await fits(page, 'step 1');

await dlg.getByLabel('Adults').fill('Sam, Alex');
check('on a hosted copy, naming two adults says nothing about other phones', (await dlg.locator('[data-two-phones]').count()) === 0);
await dlg.getByLabel('Children').fill('Mia, Leo');
await dlg.getByLabel('How many pets?').selectOption('1');
await dlg.getByLabel('Pet 1 name').fill('Biscuit');
await fits(page, 'step 1 with a pet');
await dlg.getByRole('button', { name: 'Next' }).click(); await wait(page, 900);

await dlg.getByText('What do you want help with?').waitFor({ timeout: 15000 }).catch(() => {});
t = flat(await dlg.innerText());
check('step 2 asks what they want help with', /Step 2 of 4/.test(t) && /What do you want help with\?/.test(t), t.slice(0, 100));
check('the parts come in this order: meals, projects, things, media, house, money, calendar',
  (await dlg.getByRole('group', { name: 'What to set up first' }).evaluate((el) => [...el.querySelectorAll(':scope > div > label .font-medium')].map((s) => s.innerText))).join('|')
  === 'Food|Projects|Our things|Media|House and car|Money|Calendar');
check('meals, things and house start checked, and the rest are not', await dlg.getByLabel(/^Food/).isChecked() && await dlg.getByLabel(/^Our things/).isChecked()
  && await dlg.getByLabel(/^House and car/).isChecked() && !(await dlg.getByLabel(/^Projects/).isChecked()) && !(await dlg.getByLabel(/^Money/).isChecked()) && !(await dlg.getByLabel(/^Media/).isChecked()));
check('the old long checklist is one tap away', await dlg.getByRole('button', { name: 'Choose everything myself' }).isVisible());
await dlg.getByLabel(/^Projects/).check(); await wait(page, 300);
const hobbyBox = dlg.getByRole('group', { name: 'What do you make or do?' });
check('choosing projects lists the hobbies beneath', await hobbyBox.isVisible());
const lines = await lineRows(hobbyBox);
check('five hobby lines, in order, with Arts and crafts and Outdoors closed', lines.join('|') === 'Arts and crafts|Garden|Outdoors|Music|Writing and study' && (await choiceRows(hobbyBox)).length === 0, lines.join('|'));
check('nothing about the house, car or electronics is there', !/Around the house|Car|Electronics/.test(await hobbyBox.innerText()));
t = flat(await hobbyBox.innerText());
check('and below them: Don\u2019t see yours? Add it later in Projects and Things.', /Don.t see yours\? Add it later in Projects and Things\./.test(t) && !/em dash|—/.test(t), t.slice(-100));
await fits(page, 'step 2');
await hobbyBox.locator('legend').first().evaluate((el) => el.scrollIntoView({ block: 'start' })); await wait(page, 200);
await page.screenshot({ path: shots + '/hobbies-setup-375.png' });
// Opening a line shows its choices and adds nothing; clearing the line clears what was checked inside.
await hobbyBox.getByLabel(/^Arts and crafts/).check(); await wait(page, 200);
check('opening Arts and crafts shows Sewing, Yarn, Art and Woodworking, none checked', (await choiceRows(hobbyBox)).join('|') === 'Sewing|Yarn|Art|Woodworking' && (await hobbyBox.locator('fieldset input:checked').count()) === 0);
await hobbyBox.getByLabel('Sewing', { exact: true }).check();
await hobbyBox.getByLabel(/^Arts and crafts/).uncheck(); await wait(page, 200);
check('clearing Arts and crafts closes it and clears Sewing', (await choiceRows(hobbyBox)).length === 0);
await hobbyBox.getByLabel(/^Arts and crafts/).check(); await wait(page, 200);
check('opening Arts and crafts again shows nothing still checked', (await hobbyBox.locator('fieldset input:checked').count()) === 0);
await hobbyBox.getByLabel('Sewing', { exact: true }).check();
await hobbyBox.getByLabel(/^Outdoors/).check(); await wait(page, 200);
check('opening Outdoors shows Camping, Fishing, Hunting and shooting, Sports and bikes', (await choiceRows(hobbyBox)).slice(4).join('|') === 'Camping|Fishing|Hunting and shooting|Sports and bikes', (await choiceRows(hobbyBox)).join('|'));
await hobbyBox.getByLabel('Camping', { exact: true }).check();
check('both are open, and the lines say so for a screen reader', await hobbyBox.getByLabel(/^Arts and crafts/).isChecked() && (await hobbyBox.getByLabel(/^Outdoors/).getAttribute('aria-controls')) !== null);
await fits(page, 'step 2 with Arts and crafts and Outdoors open');
await hobbyBox.locator('legend').first().evaluate((el) => el.scrollIntoView({ block: 'start' })); await wait(page, 200);
await page.screenshot({ path: shots + '/hobbies-setup-open-375.png' });
await hobbyBox.getByLabel(/^Outdoors/).uncheck(); await hobbyBox.getByLabel(/^Arts and crafts/).uncheck(); await wait(page, 200);
await page.screenshot({ path: shots + '/start-phone.png' });
await page.setViewportSize({ width: 1000, height: 900 }); await wait(page, 300);
await page.screenshot({ path: shots + '/start-step2.png' });
await page.setViewportSize({ width: 375, height: 812 }); await wait(page, 300);
await dlg.getByLabel(/^Projects/).uncheck();
await dlg.getByRole('button', { name: 'Next' }).click(); await wait(page, 900);

await dlg.getByText('Start with the usual upkeep?').waitFor({ timeout: 15000 }).catch(() => {});
t = flat(await dlg.innerText());
check('step 3 offers the ready-made upkeep, with each set\'s jobs counted', /Step 3 of 4/.test(t) && /Around the house · \d+ jobs/.test(t) && /Papers and money · \d+ jobs/.test(t), t.slice(0, 160));
check('no set is checked to start, the car set is not until there is a car, and any job can go later',
  !(await dlg.getByLabel(/^Around the house/).isChecked()) && !(await dlg.getByLabel(/^Car · \d+ jobs/).isChecked()) && /You can remove any job later/.test(t));
await dlg.getByLabel('Yes', { exact: true }).check(); await wait(page, 200);
check('saying there is a car checks the car set', await dlg.getByLabel(/^Car · \d+ jobs/).isChecked());
await fits(page, 'step 3');
// Nothing checked, then Next: no jobs are added (the car set is unchecked for this press).
await dlg.getByLabel(/^Car · \d+ jobs/).uncheck(); await wait(page, 200);
const jobsBeforeNext = await page.evaluate(() => fetch('/api/things/upkeep').then((r) => r.json()).then((j) => j.length));
await dlg.getByRole('button', { name: 'Next' }).click(); await wait(page, 1200);
const jobsAfterNext = await page.evaluate(() => fetch('/api/things/upkeep').then((r) => r.json()).then((j) => j.length));
check('pressing Next with no set checked adds no jobs', jobsBeforeNext === jobsAfterNext, `${jobsBeforeNext} before, ${jobsAfterNext} after`);

await dlg.getByText('A sample to look at?').waitFor({ timeout: 15000 }).catch(() => {});
t = flat(await dlg.innerText());
check('step 4 offers examples, off until ticked, marked Example, and says they clear with one tap', /Step 4 of 4/.test(t) && !(await dlg.getByLabel('Put a few examples in').isChecked()) && /each says Example/.test(t) && /clear them all with one tap/.test(t), t.slice(0, 160));
await dlg.getByLabel('Put a few examples in').check(); await wait(page, 1000);
await fits(page, 'step 4');
await dlg.getByRole('button', { name: 'Finish' }).click(); await wait(page, 1800);

t = flat(await dlg.innerText());
check('the end says what was set up in a sentence', /2 people added for chores/.test(t) && /1 pet/.test(t) && /3 example recipes/.test(t), t.slice(0, 260));
check('and says outside services are off until Settings turns them on', /turned on in Settings/.test(t) && /Nothing reaches outside Life Is until you do/.test(t));
await fits(page, 'the last screen');
const go = dlg.getByRole('button', { name: 'Open your recipes' });
check('and a button goes to the page they will use first', await go.isVisible());
await go.click(); await wait(page, 1500);
check('the dialog is gone and the recipes page is open', !(await dlg.isVisible().catch(() => false)) && new URL(page.url()).pathname === '/recipes', page.url());
const recipes = flat(await page.locator('main').innerText());
check('three recipes are there', ['Example: Sheet-pan sausage and vegetables', 'Example: Slow-cooker beef chili', 'Example: Baked macaroni and cheese'].every((r) => recipes.includes(r)));

// What was made, as the rest of Life Is sees it.
const members = (await api(page, 'GET', '/api/things/upkeep/members')).json.map((m) => m.name).sort();
const dogs = (await api(page, 'GET', '/api/things/pets')).json;
const jobs = (await api(page, 'GET', '/api/things/upkeep')).json;
const dinners = (await api(page, 'GET', `/api/kitchen/plan?start=${day(0)}&days=7`)).json;
const list = (await api(page, 'GET', '/api/kitchen/grocery')).json;
check('the children are household members, with no sign-ins for anyone', members.join(',') === 'Leo,Mia' && (await api(page, 'GET', '/api/things/upkeep/people')).json.length === 1, members.join(','));
check('the dog is a pet', dogs.length === 1 && dogs[0].name === 'Biscuit' && dogs[0].species === 'dog');
check('no ready-made set was added, so the only upkeep jobs are the two examples', jobs.length === 2, `${jobs.length} upkeep jobs: ${jobs.map((j) => j.name).join(', ')}`);
check('three dinners are planned, from the recipes', dinners.length === 3 && dinners.every((m) => m.meal === 'dinner' && m.recipe_id), dinners.map((m) => `${m.day} ${m.recipe_title}`).join('; '));
check('no lines are put on the grocery list', list.length === 0, String(list.length));
await page.goto(base + '/week'); await wait(page, 1200);
check('the week page shows tonight\'s dinner', /Example: Sheet-pan sausage and vegetables/.test(await page.locator('main').innerText()));
await page.goto(base + '/things/pets'); await wait(page, 1000);
check('the pets page has the dog', /Biscuit/.test(await page.locator('main').innerText()));
await page.goto(base + '/things/upkeep/chart'); await wait(page, 1200);
check('the chore chart lists the children', /Mia/.test(await page.locator('main').innerText()) && /Leo/.test(await page.locator('main').innerText()));

// The front page: the getting-started card.
await page.goto(base + '/'); await wait(page, 1500);
const card = page.getByRole('region', { name: 'Start here' });
t = flat(await card.innerText());
check('the front page has a Start here card with five small steps, each about 2 min, led by the answer', await card.isVisible() && (await card.locator('li').count()) === 5 && /Add a recipe you cook/.test(t) && /Add a few things from one room/.test(t) && /Add your car to get recall alerts/.test(t) && /Print a chore chart/.test(t) && /2 min/.test(t) && /Hide this/.test(t), t.slice(0, 260));
check('the first step is the one for the answer, and none is ticked yet', (await card.locator('li').first().getAttribute('data-step')) === 'recipe' && (await card.locator('li[data-done=true]').count()) === 0);
check('and a way to clear the examples', await card.getByRole('button', { name: 'Clear the examples' }).isVisible());
check('no dialog and no "Finish setting up" card, as it was finished', !(await dlg.isVisible().catch(() => false)) && (await page.getByRole('region', { name: 'Finish setting up' }).count()) === 0);
await page.screenshot({ path: shots + '/start-card.png', fullPage: true });
// A thing is done when its data exists: a recipe of their own makes its tip go.
await api(page, 'POST', '/api/kitchen/recipes', { title: 'Our pancakes', ingredients_text: '2 cups flour\n2 eggs', steps_text: 'Mix.\nFry.' });
await page.reload(); await wait(page, 1500);
t = flat(await card.innerText());
check('"Add a recipe you cook" ticks itself once they have one of their own', (await card.locator('li[data-step=recipe]').getAttribute('data-done')) === 'true' && (await card.locator('li[data-done=true]').count()) === 1, t.slice(0, 160));

// Edit one example, then clear: that one stays, and is said to.
const chili = (await api(page, 'GET', '/api/kitchen/recipes')).json.find((r) => r.title === 'Example: Slow-cooker beef chili');
const whole = (await api(page, 'GET', `/api/kitchen/recipes/${chili.id}`)).json;
await api(page, 'PUT', `/api/kitchen/recipes/${chili.id}`, { title: whole.title, servings: 8, ingredients_text: `${whole.ingredients_text}\n1 tsp oregano`, steps_text: whole.steps_text, tags: whole.tags });
await card.getByRole('button', { name: 'Clear the examples' }).click(); await wait(page, 3000);
t = flat(await card.innerText());
check('clearing says what went and what was kept', /Cleared the examples: 2 recipes, 3 dinners, 3 things and 2 upkeep jobs/.test(t) && /Kept “Example: Slow-cooker beef chili” because you have changed it/.test(t), t.slice(0, 260));
const left = (await api(page, 'GET', '/api/kitchen/recipes')).json.map((r) => r.title).sort();
check('the edited example and their own recipe stay, nothing else', left.join('|') === 'Example: Slow-cooker beef chili|Our pancakes', left.join('|'));
check('no examples are on offer any more', (await card.getByRole('button', { name: 'Clear the examples' }).count()) === 0);
await page.reload(); await wait(page, 1500);
check('after a reload, the start does not come back', (await dlg.count()) === 0 && (await page.getByRole('region', { name: 'Finish setting up' }).count()) === 0);
check('and the chosen parts are what shows', (await page.locator('nav[aria-label="Home and sections"] a').allInnerTexts()).map((t) => t.trim()).join(',') === 'Life is,cooking,in order', (await page.locator('nav[aria-label="Home and sections"] a').allInnerTexts()).join(','));

// ---------- Settings: the same lines, and a save with nothing changed ----------
{
  const areasNow = async () => (await api(page, 'GET', '/api/life')).json.areas;
  const kindsNow = async () => (await api(page, 'GET', '/api/things/kinds')).json.map((k) => k.name).sort().join('|');
  const before = [await areasNow(), await kindsNow()];
  await page.goto(base + '/settings#life'); await wait(page, 1800);
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'What Life Is looks after' }) }).last();
  const legends = await section.locator('legend').allInnerTexts();
  check('Settings groups: Around the home, then Things you make and do, and no heading for Car alone', legends.filter((l) => /^(Around the home|Things you make and do|Car)$/i.test(l.trim())).map((l) => l.trim().toLowerCase()).join('|') === 'around the home|things you make and do', legends.join('|'));
  const doing = section.locator('fieldset', { hasText: 'Things you make and do' }).first();
  const home = section.locator('fieldset', { has: page.locator('legend', { hasText: /^Around the home$/i }) }).first();
  check('the same five lines in the same order', (await lineRows(doing)).join('|') === 'Arts and crafts|Garden|Outdoors|Music|Writing and study', (await lineRows(doing)).join('|'));
  check('Car is the last choice in Around the home', (await lineRows(home)).at(-1) === 'Car', (await lineRows(home)).join('|'));
  const rows = await section.evaluate((el) => {
    const small = [...el.querySelectorAll('label')].filter((l) => l.getBoundingClientRect().height < 43.5).map((l) => `${l.innerText.slice(0, 24)} ${Math.round(l.getBoundingClientRect().height)}px`);
    return { small, sideways: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  check('at 375px every row is at least 44px tall and nothing scrolls sideways', rows.small.length === 0 && !rows.sideways, rows.small.join('; ') + (rows.sideways ? ' sideways' : ''));
  const save = section.getByRole('button', { name: 'Save', exact: true });
  await save.click(); await wait(page, 1200);
  check('saving with nothing changed leaves the same checks and the same kinds of things', JSON.stringify([await areasNow(), await kindsNow()]) === JSON.stringify(before), JSON.stringify(before));
  await doing.getByLabel(/^Arts and crafts/).check(); await doing.getByLabel(/^Outdoors/).check(); await wait(page, 200);
  await save.click(); await wait(page, 1200);
  check('opening Arts and crafts and Outdoors without checking anything inside changes nothing', JSON.stringify([await areasNow(), await kindsNow()]) === JSON.stringify(before));
  await doing.getByLabel(/^Sewing/).check();
  await doing.getByLabel(/^Sports and bikes/).check();
  await doing.scrollIntoViewIfNeeded(); await wait(page, 200);
  await section.screenshot({ path: shots + '/hobbies-settings-375.png' });
  await doing.getByLabel(/^Arts and crafts/).uncheck(); await doing.getByLabel(/^Outdoors/).uncheck(); await wait(page, 200);
  check('unchecking an opening line clears what was inside it', (await doing.locator('fieldset').count()) === 0);
  await save.click(); await wait(page, 1200);
  check('and saving then keeps nothing from inside', JSON.stringify([await areasNow(), await kindsNow()]) === JSON.stringify(before));
  await doing.getByLabel(/^Outdoors/).check(); await doing.getByLabel(/^Hunting and shooting/).check();
  await save.click(); await wait(page, 1200);
  check('Hunting and shooting is only there when it is checked, and checking it makes no kinds', (await areasNow()).includes('hunting') && !(await kindsNow()).includes('Firearms'));
  await doing.getByLabel(/^Hunting and shooting/).uncheck(); await save.click(); await wait(page, 1200);
  check('and unchecking it hides it again, with the kinds as they were', !(await areasNow()).includes('hunting') && JSON.stringify(await kindsNow()) === JSON.stringify(before[1]));
  // The lines start open when something inside is checked.
  await api(page, 'PUT', '/api/life', { areas: [...(await areasNow()), 'fishing'] });
  await page.reload(); await wait(page, 1800);
  await page.getByRole('heading', { name: 'What Life Is looks after' }).waitFor({ timeout: 15000 }).catch(() => {});
  const doing2 = page.locator('section', { has: page.getByRole('heading', { name: 'What Life Is looks after' }) }).last().locator('fieldset', { hasText: 'Things you make and do' }).first();
  const rows2 = await choiceRows(doing2);
  check('a line starts open when something inside it is checked', rows2.some((r) => /^Fishing/.test(r)) && await doing2.getByLabel(/^Fishing/).isChecked(), rows2.join('|'));
  await doing2.getByLabel(/^Fishing/).uncheck(); await wait(page, 200);
  check('and it stays open when the last choice inside is unchecked, so another can be picked', (await choiceRows(doing2)).some((r) => /^Camping/.test(r)), (await choiceRows(doing2)).join('|'));
}

// ---------- someone else: skip on step 1 ----------
await api(page, 'POST', '/api/users', { username: 'ben', password: PASS });
await api(page, 'POST', '/api/users', { username: 'cora', password: PASS });
const second = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
watch(second);
await signUp(second, 'ben', false);
const d2 = second.getByRole('dialog');
check('a second new household is asked too', await d2.isVisible());
await d2.getByRole('button', { name: 'Skip, show me everything' }).click(); await wait(second, 1500);
check('skipping on the first step closes it', (await d2.count()) === 0);
const life = (await api(second, 'GET', '/api/life')).json;
check('everything shows, as it always did', life.sections.length === 6 && (await second.locator('nav[aria-label="Home and sections"] a').count()) === 6, JSON.stringify(life.sections));
// The kitchen is the household's: a second adult sees the first one's kitchen, and made no sample of their own.
const firstKitchen = [(await api(page, 'GET', '/api/kitchen/recipes')).json.length, (await api(page, 'GET', '/api/kitchen/grocery')).json.length];
check('and no sample was made', (await api(second, 'GET', '/api/kitchen/recipes')).json.length === firstKitchen[0] && (await api(second, 'GET', '/api/kitchen/grocery')).json.length === firstKitchen[1]);
await second.reload(); await wait(second, 1500);
check('nor any card, nor the dialog again', (await d2.count()) === 0 && (await second.getByRole('region', { name: /Start here|Finish setting up/ }).count()) === 0);

// ---------- someone else: close it part way ----------
const third = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
watch(third);
await signUp(third, 'cora', false);
const d3 = third.getByRole('dialog');
await d3.getByRole('button', { name: 'Next' }).click(); await wait(third, 900); // passes the first question by
await d3.getByLabel('Children').fill('Zed');
await d3.getByRole('button', { name: 'Next' }).click(); await wait(third, 900);
check('they reach step 2', /Step 2 of 4/.test(flat(await d3.innerText())));
await third.keyboard.press('Escape'); await wait(third, 900);
check('Escape closes it', (await d3.count()) === 0);
await third.reload(); await wait(third, 1500);
check('it does not come back on its own', (await d3.count()) === 0);
const finish = third.getByRole('region', { name: 'Finish setting up' });
check('the front page offers to finish setting up, and what they did is kept', await finish.isVisible() && (await api(third, 'GET', '/api/things/upkeep/members')).json.map((m) => m.name).includes('Zed'));  // children are shared by the household, so the first family's children show too
await finish.getByRole('button', { name: 'Pick up where you left off' }).click(); await wait(third, 1000);
check('it reopens at the step they left', /Step 2 of 4/.test(flat(await d3.innerText())) && await d3.getByLabel(/^Food/).isVisible());
await d3.getByRole('button', { name: 'Back' }).click(); await wait(third, 400);
check('and Back shows what they put in', (await d3.getByLabel('Children').inputValue()) === 'Zed');
await d3.getByRole('button', { name: 'Skip, show me everything' }).click(); await wait(third, 1800);
check('skipping from there ends it, with no card left', (await third.getByRole('region', { name: /Start here|Finish setting up/ }).count()) === 0 && (await d3.count()) === 0);

// ---------- the phone app keeping data on this phone: two adults named, the other phone will not see it ----------
await api(page, 'POST', '/api/users', { username: 'dan', password: PASS });
const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await phoneCtx.addInitScript(() => { window.lifeisApp = { place: { kind: 'device' } }; });
// The phone app answers /api/access itself; this copy is hosted, so it is answered here as a phone with nothing started yet would.
await phoneCtx.route('**/api/access', (route) => route.fulfill({ json: { state: 'unstarted', days_left: 14, trial_days: 14, price: '$14.99' } }));
const fourth = await phoneCtx.newPage();
watch(fourth);
await signUp(fourth, 'dan', false);
const d4 = fourth.getByRole('dialog');
await d4.getByRole('button', { name: 'Next' }).click(); await wait(fourth, 900);
await d4.getByLabel('Adults').fill('Jen');
check('on the phone app, one adult named shows no note about other phones', (await d4.locator('[data-two-phones]').count()) === 0);
await d4.getByLabel('Adults').fill('Jen, Rob');
const note = d4.locator('[data-two-phones]');
const noteText = (await note.count()) ? flat(await note.innerText()) : '';
check('on the phone app, two adults named shows one short line about sharing', noteText === "Their phones won't see this. To share, run Life Is at home and connect each phone." && noteText.split(' ').length <= 20, noteText);
await fits(fourth, 'step 1 on the phone app');
await fourth.screenshot({ path: shots + '/two-adults-phone-390.png' });

console.log(bad.length ? 'PROBLEMS SEEN:\n' + [...new Set(bad)].join('\n') : 'no failed requests, no page errors');
check('no failed requests', bad.length === 0, [...new Set(bad)].join('; '));
await browser.close();
