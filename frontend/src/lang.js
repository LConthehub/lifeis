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

// A saved pick always wins (including a saved 'en'). With none, the device's own list of languages is followed, but only
// English and Spanish: Russian and Turkish cover part of the app, so they are chosen by hand and never automatic.
const FOLLOWED = ['en', 'es'];
function fromDevice() {
  try {
    for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
      const code = String(tag ?? '').toLowerCase().split('-')[0];
      if (FOLLOWED.includes(code)) return code;
    }
  } catch { /* no navigator: English */ }
  return 'en';
}
function chosen() {
  try { const code = window.localStorage.getItem(KEY); if (code && (code === 'en' || WORDS[code])) return code; } catch { /* storage is blocked: follow the device */ }
  return fromDevice();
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

// Sentences Life Is itself writes (errors, "Was due Nov 17", what a service is sent) arrive in English, already filled in.
// The list has them under the English with numbered holes: 'Was due {1}': 'Era para el {1}'. The longest fixed words win.
let patterns = null;
function saidPatterns() {
  if (patterns) return patterns;
  patterns = Object.entries(WORDS[language] ?? {}).filter(([key, value]) => typeof value === 'string' && /\{\d+\}/.test(key)).map(([key, value]) => {
    const names = [...key.matchAll(/\{(\d+)\}/g)].map((m) => m[1]);
    const fixed = key.split(/\{\d+\}/);
    return { value, names, size: fixed.join('').length, find: new RegExp(`^${fixed.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)')}$`) };
  }).sort((a, b) => b.size - a.size);
  return patterns;
}
// A short date the core wrote in English ("Dec 3", "Dec 3, 2026", "Mon, March 4"), written the way the chosen language writes it.
const MONTH_WORDS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_WORDS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const SHORT_DATE = /^(?:(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*, )?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)([a-z]*) (\d{1,2})(?:, (\d{4}))?$/;
export function saidDate(english) {
  if (typeof english !== 'string') return english;
  const m = SHORT_DATE.exec(english);
  if (!m) return english;
  const [, weekday, month, rest, day, year] = m;
  const monthNumber = MONTH_WORDS.indexOf(month.toLowerCase());
  // A real day of the month only (2024 is a leap year, so Feb 29 is one); anything else is left as it was written.
  const at = new Date(Date.UTC(year ? Number(year) : 2024, monthNumber, Number(day)));
  if (at.getUTCMonth() !== monthNumber || at.getUTCDate() !== Number(day)) return english;
  const locale = dateLocale();
  const words = at.toLocaleDateString(locale, { day: 'numeric', month: rest ? 'long' : 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  if (!weekday) return words;
  const named = new Date(Date.UTC(2024, 0, 1 + DAY_WORDS.indexOf(weekday.toLowerCase()))).toLocaleDateString(locale, { weekday: english.split(',')[0].length > 3 ? 'long' : 'short', timeZone: 'UTC' });
  return `${named}, ${words}`;
}

// A reading with its unit in a sentence the core wrote ("300 miles", "5,000 miles", "12 hours", "320 gallons"), the unit said in the chosen language.
const READING = /^(-?[\d,.]+) (miles?|hours?|cycles?|gallons|cubic feet|cubic meters|liters|therms)$/i;
function saidReading(text) {
  const m = typeof text === 'string' ? READING.exec(text) : null;
  if (!m) return text;
  const low = m[2].toLowerCase();
  const found = tIn('unit', low);
  return found === low ? text : `${m[1]} ${found}`;
}

// The name of a field the core puts into a refusal ("The amount should be an amount of money"): the list has it under 'The amount|field'.
// Only a hole that is exactly such a name is changed; inside a sentence its first letter is a small one.
function saidField(text, inside) {
  const found = typeof text === 'string' ? WORDS[language]?.[`${text}|field`] : undefined;
  if (typeof found !== 'string') return text;
  return inside ? found.charAt(0).toLowerCase() + found.slice(1) : found;
}

/** A sentence from Life Is itself, in the chosen language. Never for what a person wrote: give it only the app's own words. */
export function said(english) {
  if (typeof english !== 'string' || !WORDS[language]) return english;
  const whole = WORDS[language][english];
  if (typeof whole === 'string') return whole;
  for (const { value, names, find } of saidPatterns()) {
    const m = find.exec(english);
    if (m) return value.replace(/\{(\d+)\}/g, (hole, name, at) => saidReading(saidDate(saidField(m[names.indexOf(name) + 1], at > 0))) ?? hole);
  }
  return english;
}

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
