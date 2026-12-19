// Nutrition from ingredients at phone width (375px): a recipe's page shows protein and calories for one serving with fat,
// carbs and fiber, says how many lines were counted, opens More numbers, works out Your portion by servings and by weight,
// and Check the matches picks another food for a line and leaves one out. The week shows calories and protein beside the meal.
// Nothing is looked up outside: no request leaves Life Is. Pictures in shots/nutrition-*.png.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
const outside = [];
page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) outside.push(r.url()); });
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const dialog = page.getByRole('dialog');
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); try { return JSON.parse(t); } catch { return t; } }, [method, address, body]);
const noSideways = async (what) => say(what + ' fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const recipe = await send('POST', '/api/kitchen/recipes', {
  title: 'Chicken and rice', servings: 4,
  ingredients_text: '2 pounds boneless, skinless chicken thighs\n1 cup long-grain white rice\n2 tablespoons olive oil\n1 onion, chopped\n3 garlic cloves, minced\n2 cups chicken broth\n1 cup frozen peas\nSalt to taste\n4 cups vegetable oil, for frying',
  steps_text: 'Brown the chicken.\n\nCook the rice in the broth.',
});

// ---------- The box on the recipe's page ----------
await page.goto(base + `/recipes/${recipe.id}`); await wait(1800);
const box = page.locator('[data-section="nutrition-worked"]');
say('the recipe page has a Nutrition box', (await box.count()) === 1);
const big = async (k) => (await box.locator(`[data-big="${k}"] b`).innerText()).replace(/[^0-9.]/g, '');
const kcal = Number(await big('kcal'));
const protein = Number(await big('protein'));
say(`one serving shows protein and calories (${protein} g, ${kcal} calories), with frying oil counted`, protein > 40 && kcal > 1000);
say('fat, carbs and fiber show up front', /Fat/.test(await box.innerText()) && /Carbs/.test(await box.innerText()) && /Fiber/.test(await box.innerText()));
say('it says "For 1 of 4 servings"', /For 1 of 4 servings/.test(await box.innerText()));
const counted = await box.locator('[data-counted]').innerText();
say('it says how many lines were counted, and salt to taste apart: ' + counted, /8 of 9 ingredients counted\./.test(counted) && /1 has no amount, like salt to taste\./.test(counted) && /estimate/.test(counted));
await box.evaluate((el) => el.scrollIntoView({ block: 'start' })); await wait(300);
await page.screenshot({ path: shots + '/nutrition-1-box-375.png' });
await noSideways('The recipe page with the Nutrition box');

await box.getByRole('button', { name: 'More numbers' }).click(); await wait(400);
say('More numbers shows sodium, iron and vitamins', /Sodium/.test(await box.innerText()) && /Iron/.test(await box.innerText()) && /Vitamin C/.test(await box.innerText()));
await box.evaluate((el) => el.scrollIntoView({ block: 'start' })); await wait(300);
await page.screenshot({ path: shots + '/nutrition-2-more-375.png' });
await box.getByRole('button', { name: 'Fewer numbers' }).click(); await wait(300);

// ---------- Your portion ----------
await box.getByRole('button', { name: 'Your portion' }).click(); await wait(500);
await dialog.locator('input[type=number]').fill('2'); await wait(300);
const two = await dialog.locator('[data-portion]').innerText();
say('two servings show twice the calories: ' + two.split('\n')[0], two.includes(`${Math.round(kcal * 2).toLocaleString()} calories`) || Math.abs(Number(/([0-9,]+) calories/.exec(two)[1].replace(/,/g, '')) - kcal * 2) <= 2);
await dialog.getByRole('button', { name: 'By weight' }).click(); await wait(300);
const [pot, plate] = [dialog.locator('input[type=number]').nth(0), dialog.locator('input[type=number]').nth(1)];
await pot.fill('2000'); await plate.fill('500'); await wait(300);
const quarter = await dialog.locator('[data-portion]').innerText();
const quarterKcal = Number(/([0-9,]+) calories/.exec(quarter)[1].replace(/,/g, ''));
say(`a 500 g plate of a 2000 g pot is a quarter of the recipe (${quarterKcal} calories)`, Math.abs(quarterKcal - kcal) <= 2);
await page.screenshot({ path: shots + '/nutrition-3-portion-375.png' });
await page.keyboard.press('Escape'); await wait(300);

// ---------- Check the matches ----------
await box.getByRole('button', { name: 'Check the matches' }).click(); await wait(600);
const fry = dialog.locator('li', { hasText: '4 cups vegetable oil' });
say('the frying oil line is counted as soybean oil', /Counted as Oil, soybean/.test(await fry.innerText()));
await fry.getByRole('button', { name: 'Leave it out' }).click(); await wait(900);
say('leaving the frying oil out says so on the line', /Left out of this recipe\./.test(await dialog.locator('li', { hasText: '4 cups vegetable oil' }).innerText()));
const peas = dialog.locator('li', { hasText: '1 cup frozen peas' });
await peas.getByRole('button', { name: 'Change' }).click(); await wait(300);
await peas.getByRole('searchbox').fill('peas green frozen'); await wait(1000);
const choice = peas.locator('li button').first();
const picked = await choice.innerText();
await choice.click(); await wait(900);
say(`picking another food for the peas shows it (${picked})`, (await dialog.locator('li', { hasText: '1 cup frozen peas' }).innerText()).includes(`Counted as ${picked}`));
await page.screenshot({ path: shots + '/nutrition-4-matches-375.png' });
await noSideways('Check the matches');
await page.keyboard.press('Escape'); await wait(900);
const after = Number((await box.locator('[data-big="kcal"] b').innerText()).replace(/[^0-9]/g, ''));
say(`with the frying oil left out, one serving drops (${kcal} to ${after} calories)`, after < kcal - 500);

// ---------- The week ----------
const today = new Date(); const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
await send('POST', '/api/kitchen/plan', { day, meal: 'dinner', recipe_id: recipe.id, servings: 4 });
await page.goto(base + '/week'); await wait(1800);
const line = page.locator('[data-meal-numbers]').first();
await line.waitFor({ timeout: 8000 }).catch(() => {});
say('the planned meal shows calories and protein a serving: ' + ((await line.count()) ? await line.innerText() : 'none'), (await line.count()) === 1 && /calories, \d+ g protein a serving/.test(await line.innerText()));
if (await line.count()) { await line.evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300); }
await page.screenshot({ path: shots + '/nutrition-5-week-375.png' });

say('nothing was asked of any address outside Life Is' + (outside.length ? ': ' + outside.slice(0, 3).join(', ') : ''), outside.length === 0);
say('no errors' + (bad.length ? ': ' + bad.join('; ') : ''), bad.length === 0);
await browser.close();
