# Putting a page into another language

The English words in the code are the keys. `t('Add')` shows "Add" in English and looks "Add" up in the chosen
language. A sentence with no translation shows in English, so nothing breaks while a page is half done.

```js
import { dateLocale, plural, t } from '../lang.js';
import { rich } from '../components/Rich';

t('Add')                                              // plain words
t('Add {name} to the list', { name })                  // something dropped in
plural(n, '{n} item', '{n} items')                     // words that change with a number
plural(n, '{names} has it', '{names} have it', { names })
rich(t('Read {guide} first.'), { guide: <a href="…">{t('the guide')}</a> })   // a link or bold part inside a sentence
date.toLocaleDateString(dateLocale(), { … })           // dates and numbers follow the app's language, never the phone's
```

## Rules for the code

1. **The English a person sees must not change**, not by a letter. Walk-throughs find things by their English words.
   The only change is that the words now pass through `t()`.
2. Wrap everything a person can see or hear: text between tags, `placeholder`, `title`, `aria-label`, `alt`, button
   and heading words, messages set with `setMessage`/`setError`, the fallback given to `errorMessage(err, …)`,
   `window.confirm(…)` words, option labels, table headings, printed sheets.
3. **Whole sentences, never pieces.** `` `You have ${n} item${n === 1 ? '' : 's'}` `` becomes
   `plural(n, 'You have {n} item', 'You have {n} items')`. Two halves joined by code become one sentence with a
   `{hole}`. A file's own little `plural` helper is replaced by the one from `lang.js`.
4. The key is a plain quoted string (`'…'` or `"…"`), written out in full where it is used, so
   `scripts/lang-check.mjs` can find it. For a fixed list (`const MEALS = ['breakfast', …]`) keep the list as it
   is and translate where it is shown: `t(cap(meal))`, and add each word to the Spanish list by hand.
5. Do not translate: what the person typed or saved (names, notes, recipe text), words that are compared or sent
   to the API (`'aisle'`, `'dinner'`), data attributes, class names, anything in `console`.
6. Sentences that arrive from the API already written in English (errors, "Was due Nov 17", Home lines) stay as
   they are for now. Note them in your report with file and line; they are handled in one place later.
7. A module-level constant is fine: `t()` is ready as soon as `lang.js` is loaded, and choosing a language reloads
   the page.
8. Import path: `'../lang.js'` from `pages/`, `components/`, `device/` and `print/`.

## Rules for the Spanish

- Spanish goes in a list in `lang/es/`. The first sample is `lang/es.js`. Before adding a sentence, look for it in
  `lang/es.js` and `lang/es/shared.js`: if it is there, leave it there and do not add it again.
- Keep to the word list at the top of `lang/es/shared.js`. One thing has one name everywhere.
- Spanish as it is spoken in the United States and Latin America: "tú", `agregar` (not añadir), `refrigerador`,
  `computadora`, `celular` or `teléfono`. Short and plain, a calm, practical friend. Never "yo" or "nosotros".
  No `¡…!`. Straight "quotes". "Life Is" is never translated. A button's name inside a sentence uses that
  button's Spanish name.
- A plural entry sits under the English plural form: `'{n} items': { one: '{n} artículo', other: '{n} artículos' }`.
- Every `{hole}` in the English is in the Spanish, spelled the same.
- Units a person types stay as they type them (lb, oz, cups). Money and dates are not written into sentences by
  hand: they come in through a `{hole}`.
- No religious words or examples. No brand names that are not already in the English.

## Checking

```
node scripts/lang-check.mjs Week Recipes          # missing words, clashes, plural shape, dropped {holes}
node scripts/lang-check.mjs --loose Week          # also lists English that still looks unwrapped
npx esbuild frontend/src/pages/Week.jsx --loader:.jsx=jsx --log-level=error > /dev/null   # the file still parses (run in frontend/)
```

`--loose` is a rough net: it also catches things that are not for people. Read each line it prints and decide.
