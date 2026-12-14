// The language the app's words are in, and with it how dates and numbers are written.
//
// The English words are the keys: t('Add') looks "Add" up in the chosen language and shows the English when
// there is nothing there, so a screen that is only partly translated still reads.
//   t('Add {name}', { name })            words with something dropped in
//   plural(n, '{n} item', '{n} items')   words that change with a number (a language may need more than two forms)
// The words for each language are in lang/<code>.js, and Spanish also in lang/es/. Choosing a language reloads the page.
import esFirst from './lang/es.js';
import ru from './lang/ru.js';
import tr from './lang/tr.js';

// Spanish is one list for each part of the app (lang/es/*.js), all joined here with the first sample. A sentence
// that is in two lists must read the same in both: scripts/lang-check.mjs checks that, and what is missing.
const es = Object.assign({}, esFirst, ...Object.values(import.meta.glob('./lang/es/*.js', { eager: true })).map((list) => list.default));
const WORDS = { es, ru, tr };
/** Each language by its own name, which is how a person looking for theirs will spot it. */
export const LANGUAGES = [['en', 'English'], ['es', 'Español'], ['ru', 'Русский'], ['tr', 'Türkçe']];
const KEY = 'lifeis.language';

// Only what the person picked: the phone's language is not followed until every screen is translated.
function chosen() {
  try { const code = window.localStorage.getItem(KEY); return WORDS[code] ? code : 'en'; } catch { return 'en'; }
}
export const language = chosen();
/** The list in use, English to it, or nothing when the app is in English. For finding a control by what it says. */
export const wordsOnScreen = WORDS[language];
if (typeof document !== 'undefined') document.documentElement.lang = language;

export function setLanguage(code) {
  try { window.localStorage.setItem(KEY, code); } catch { return; /* storage is blocked: the words stay as they are */ }
  window.location.reload();
}

const fill = (words, values) => (values ? words.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole)) : words);

export function t(english, values) {
  const found = WORDS[language]?.[english];
  return fill(typeof found === 'string' ? found : english, values);
}

/** One English word with two meanings ("On" a date, "On" for a switch): the list has it under 'On|date', and English shows "On". */
export const tIn = (meaning, english) => { const found = WORDS[language]?.[`${english}|${meaning}`]; return typeof found === 'string' ? found : english; };

const forms = new Intl.PluralRules(language);
export function plural(n, one, other, values) {
  const found = WORDS[language]?.[other];
  // A language's entry is { one, few, many, other }, under the English plural.
  const words = found ? found[forms.select(n)] ?? found.other : (n === 1 ? one : other);
  return fill(words, { n, ...values });
}

// An English phone keeps its own habits (a British phone writes the day before the month). A phone set to
// Spanish, with the app in English, still gets English weekdays. The same the other way round: the app in
// Spanish on an English phone gets Spanish as it is written in the United States, which is where it is released.
const HOME_LOCALE = { en: 'en-US', es: 'es-US' };
export function dateLocale(wanted = typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]) {
  const mine = [...wanted].find((tag) => (tag ?? '').toLowerCase().split('-')[0] === language);
  return mine ?? HOME_LOCALE[language] ?? language;
}
