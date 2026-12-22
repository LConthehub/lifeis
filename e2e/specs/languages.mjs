// The first translation sample: the menus and Groceries in Spanish, Russian and Turkish. Each language is chosen the way the
// app keeps it (in this browser), two things are added to the list, and nothing may push a narrow phone sideways.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
process.on('uncaughtException', (e) => { check(`stopped: ${e.message.replace(/\s+/g, ' ').slice(0, 300)}`, false); process.exit(1); });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 393, height: 852 } });
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
const wait = (ms = 1200) => page.waitForTimeout(ms);

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// Anything wider than the screen: the page itself, or the bar along the bottom (which is fixed, so it does not widen the page).
const sideways = () => page.evaluate(() => {
  const wide = (el) => el && el.scrollWidth > el.clientWidth + 1;
  const bar = document.querySelector('nav.fixed > div');
  return [wide(document.documentElement) && `page ${document.documentElement.scrollWidth}`, wide(bar) && `bottom bar ${bar.scrollWidth}`].filter(Boolean).join(', ');
});

const SAMPLES = {
  es: { heading: 'Compras', add: 'Agregar a la lista', button: 'Agregar', more: 'Más', items: ['leche', '2 lb muslos de pollo'] },
  ru: { heading: 'Покупки', add: 'Добавить в список', button: 'Добавить', more: 'Ещё', items: ['молоко', '2 lb куриных бёдер'] },
  tr: { heading: 'Alışveriş', add: 'Listeye ekle', button: 'Ekle', more: 'Diğer', items: ['süt', '2 lb tavuk but'] },
};

for (const [code, words] of Object.entries(SAMPLES)) {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.evaluate((c) => window.localStorage.setItem('lifeis.language', c), code);
  await page.goto(`${base}/groceries`); await wait(1500);
  for (const item of words.items) {
    await page.getByLabel(words.add, { exact: true }).fill(item);
    await page.getByRole('button', { name: words.button, exact: true }).click(); await wait(700);
  }
  check(`${code}: the heading is translated`, await page.getByRole('heading', { level: 1, name: words.heading }).isVisible());
  check(`${code}: both items are on the list`, (await page.locator('main ul li input[type=checkbox]').count()) >= 2);
  check(`${code}: the page says which language it is in`, (await page.evaluate(() => document.documentElement.lang)) === code);
  await page.setViewportSize({ width: 375, height: 812 }); await wait(500);
  let over = await sideways();
  check(`${code}: no sideways scroll at 375px`, !over, over);
  await page.screenshot({ path: `${shots}/lang-${code}.png` });
  await page.getByRole('button', { name: words.more }).click(); await wait(500);
  over = await sideways();
  check(`${code}: no sideways scroll with More open`, !over, over);
  // The list is emptied, so the next language starts from nothing.
  await page.evaluate(async () => {
    const list = await (await fetch('/api/kitchen/grocery')).json();
    for (const line of list) await fetch(`/api/kitchen/grocery/${line.id}`, { method: 'DELETE' });
  });
}

// Choosing in Settings, as a person would: back to English, and the words are English again.
await page.goto(`${base}/settings/home#look`); await wait(1500);
const choice = page.locator('[data-language] select');
check('Settings offers the language, 44px tall', (await choice.boundingBox()).height >= 44);
const over = await sideways();
check('Settings: no sideways scroll at 375px', !over, over);
await choice.selectOption('en'); await wait(1800);
await page.goto(`${base}/groceries`); await wait(1500);
check('back to English', await page.getByRole('heading', { level: 1, name: 'Groceries' }).isVisible());

// The phone's own language: with nothing saved, Spanish phones open in Spanish; a saved pick always wins; the first screen offers both.
const wordsOf = async (locale, saved) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, locale });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => check('no page errors', false, e.message));
  if (saved) await p.addInitScript((code) => window.localStorage.setItem('lifeis.language', code), saved);
  await p.goto(base + '/'); await p.waitForTimeout(1500);
  return { ctx, p, lang: await p.evaluate(() => document.documentElement.lang) };
};
{
  const es = await wordsOf('es-US', null);
  check('es-US phone, nothing saved: opens in Spanish', es.lang === 'es' && await es.p.getByRole('button', { name: 'Iniciar sesión', exact: true }).isVisible());
  check('sign-in page offers English and Español, 44px tall', await es.p.locator('[data-language-choice] button').count() === 2 && (await es.p.locator('[data-language-choice] button').first().boundingBox()).height >= 44);
  check('the current language is marked', (await es.p.locator('[data-language-choice] button[aria-pressed=true]').textContent()) === 'Español');
  const over = await es.p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  check('sign-in page: no sideways scroll at 375px', !over);
  await es.p.getByRole('button', { name: 'English', exact: true }).click(); await es.p.waitForTimeout(1800);
  check('choosing English on the first screen works and is saved', (await es.p.evaluate(() => document.documentElement.lang)) === 'en' && (await es.p.evaluate(() => window.localStorage.getItem('lifeis.language'))) === 'en');
  await es.p.reload(); await es.p.waitForTimeout(1500);
  check('the saved English stays after a reload on a Spanish phone', (await es.p.evaluate(() => document.documentElement.lang)) === 'en');
  await es.ctx.close();
  const kept = await wordsOf('es-US', 'en');
  check('es-US phone with English saved: stays English', kept.lang === 'en' && await kept.p.getByRole('button', { name: 'Sign in', exact: true }).isVisible());
  await kept.ctx.close();
  const us = await wordsOf('en-US', null);
  check('en-US phone, nothing saved: English', us.lang === 'en' && await us.p.getByRole('button', { name: 'Sign in', exact: true }).isVisible());
  await us.p.getByRole('button', { name: 'Español', exact: true }).click(); await us.p.waitForTimeout(1800);
  check('choosing Español on the first screen works', (await us.p.evaluate(() => document.documentElement.lang)) === 'es');
  await us.ctx.close();
  const ru = await wordsOf('ru-RU', null);
  check('ru-RU phone, nothing saved: English (Russian is only picked by hand)', ru.lang === 'en');
  await ru.ctx.close();
}

await browser.close();
