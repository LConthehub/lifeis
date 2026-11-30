// Picking a kind of thing in a form, the way a person does: open the picker, type a word, tap the kind. Shared by the walk-throughs
// that add a thing from its form. `scope` is the form's dialog (or the page); `key` is the kind's key in the shared list
// (core/src/catalog.ts, for example 'kitchen.cookware'), or a word to look for when it is one of the person's own.
export const SHEET = 'What kind of thing?';

/** Opens the picker in `scope`, searches for `words`, and taps the row for `key` (or the first match). Returns once the picker is closed. */
export async function pickKind(page, scope, words, key = null) {
  await scope.locator('[data-picker-button]').first().click();
  const sheet = page.getByRole('dialog', { name: SHEET });
  await sheet.waitFor({ state: 'visible' });
  await sheet.getByLabel('Search the kinds of things').fill(words);
  const row = key ? sheet.locator(`[data-kind-key="${key}"]`).first() : sheet.locator('[data-kind-key]').first();
  await row.click();
  await sheet.waitFor({ state: 'detached', timeout: 8000 });
}

/** The same for the recipe in the add-a-meal form. */
export async function pickRecipe(page, scope, title) {
  await scope.locator('[data-picker-button]').first().click();
  const sheet = page.getByRole('dialog', { name: 'Pick a recipe' });
  await sheet.waitFor({ state: 'visible' });
  await sheet.getByRole('button', { name: title }).click();
  await sheet.waitFor({ state: 'detached', timeout: 8000 });
}

/** Makes the ready-made kind by key through the same call the picker uses, and returns it. Safe to call again. */
export async function makeKind(page, key) {
  return page.evaluate(async (k) => {
    const r = await fetch('/api/things/catalog/make', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: k }) });
    return (await r.json()).kind;
  }, key);
}
