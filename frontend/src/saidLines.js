// Lines Life Is words itself (a calendar entry's extra words, a morning reminder line), said in the chosen language.
// Each line mixes what the person typed (a name, a note) with the app's own words, so only the app's own words go through said().
import { said, language, t } from './lang.js';

/** A line of parts joined by " · ", each part said. Only for a field the app itself writes; never one a person can type into. */
export const saidParts = (text) => (typeof text === 'string' ? text.split(' · ').map(said).join(' · ') : text);

// What the core writes in a calendar entry's `detail`, by the kind of entry. An event's detail is the note the person typed, so it is left alone.
const APP_PART = {
  plan: /^(day \d+ of \d+|until \d\d:\d\d)$/,
  care: /^(Ride|Appointment|.+ is driving)$/,
  outside: /^until \d\d:\d\d$/,
  media: /^while working on /,
  upkeep: /^(Was due |Past due since |Past its |for )/,
  meal: /^(breakfast|lunch|dinner|snack)$/,
};
const WHOLE = new Set(['due', 'use_by']);

/** The extra words of a calendar entry. */
export function entryDetail(entry) {
  const detail = entry.detail;
  if (typeof detail !== 'string' || !detail) return detail;
  if (WHOLE.has(entry.kind)) return said(detail);
  const gate = APP_PART[entry.kind];
  return gate ? detail.split(' · ').map((part) => (gate.test(part) ? said(part) : part)).join(' · ') : detail;
}

/** The title of a calendar entry: only a meal with no name says "A meal" in the app's own words. */
export const entryTitle = (entry) => (entry.kind === 'meal' && entry.title === 'A meal' ? said(entry.title) : entry.title);

// A morning line's title is the name of a job, a thing, a plan or a date when the person typed it, and the app's words when it says
// something itself ("Warranty: Television"). These are the lines whose title is the person's.
const TYPED_TITLE = [
  (l) => l.kind === 'upkeep' && String(l.link).startsWith('/things/upkeep/'),
  (l) => l.kind === 'low' && /^(running low|past its date|use it today|use within )/.test(l.detail ?? ''),
  (l) => l.kind === 'dates' && /^(today|tomorrow)( \(\d+ years?\))?$|^today at |^starts (today|tomorrow)$/.test(l.detail ?? ''),
  (l) => l.kind === 'coupons' && /^with .* for \d+ days?$/.test(l.detail ?? ''),
];

/** A line of the morning reminder: the app's words said, a typed title kept as typed. */
export function saidLine(line) {
  return {
    ...line,
    title: TYPED_TITLE.some((typed) => typed(line)) ? line.title : said(line.title),
    detail: saidParts(line.detail),
  };
}

// The first-run setup writes two sentences out of counted parts ("2 pets and 3 upkeep jobs"). Each part is said by its noun.
const COUNTED = [
  [/^(\d+) (?:person|people) added for chores$/, (n) => `${n} ${Number(n) === 1 ? 'persona agregada' : 'personas agregadas'} para las tareas`],
  [/^(\d+) pets?$/, (n) => `${n} ${Number(n) === 1 ? 'mascota' : 'mascotas'}`],
  [/^(\d+) upkeep jobs?$/, (n) => `${n} ${Number(n) === 1 ? 'tarea de mantenimiento' : 'tareas de mantenimiento'}`],
  [/^(\d+) example recipes? with this week’s dinners$/, (n) => `${n} ${Number(n) === 1 ? 'receta de ejemplo' : 'recetas de ejemplo'} con las cenas de esta semana`],
  [/^(\d+) recipes?$/, (n) => `${n} ${Number(n) === 1 ? 'receta' : 'recetas'}`],
  [/^(\d+) dinners?$/, (n) => `${n} ${Number(n) === 1 ? 'cena' : 'cenas'}`],
  [/^(\d+) grocery lines?$/, (n) => `${n} ${Number(n) === 1 ? 'línea de compras' : 'líneas de compras'}`],
  [/^(\d+) things?$/, (n) => `${n} ${Number(n) === 1 ? 'cosa' : 'cosas'}`],
  [/^(\d+) calendar dates?$/, (n) => `${n} ${Number(n) === 1 ? 'fecha del calendario' : 'fechas del calendario'}`],
];
const splitList = (list) => { const at = list.lastIndexOf(' and '); return at < 0 ? [list] : [...list.slice(0, at).split(', '), list.slice(at + 5)]; };
const saidCounted = (list) => {
  const parts = splitList(list).map((part) => { for (const [re, make] of COUNTED) { const m = part.match(re); if (m) return make(m[1]); } return null; });
  if (parts.some((p) => p === null)) return null;
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}`;
};
const lang = () => language === 'es';

/** "You’re set up with 2 pets and 3 upkeep jobs, and the parts you asked for are showing." */
export function saidSetup(text) {
  if (typeof text !== 'string' || !lang()) return text;
  if (text === 'You’re set up, and the parts you asked for are showing.') return said(text);
  const m = text.match(/^You’re set up with (.+), and the parts you asked for are showing\.$/);
  const list = m && saidCounted(m[1]);
  return list ? `Todo listo con ${list}, y las partes que pediste ya se ven.` : text;
}

/** "Cleared the examples: 2 recipes and 1 dinner. Kept “Soup” because you have changed it." (the title is typed, so it stays as it is). */
export function saidCleared(text) {
  if (typeof text !== 'string' || !lang()) return text;
  const why = { 'you have changed it': 'lo cambiaste', 'it is in one of your plans': 'está en uno de tus planes', 'you have used it': 'lo usaste' };
  let rest = text;
  const out = [];
  const gone = rest.match(/^Cleared the examples: (.+?)\.(?= Kept “|$)/);
  if (gone) { const list = saidCounted(gone[1]); if (!list) return text; out.push(`Ejemplos borrados: ${list}.`); rest = rest.slice(gone[0].length).trim(); }
  else for (const plain of ['Nothing was cleared.', 'The examples were already gone.']) if (rest.startsWith(plain)) { out.push(said(plain)); rest = rest.slice(plain.length).trim(); break; }
  for (;;) {
    const k = rest.match(/^Kept “([\s\S]+?)” because (you have changed it|it is in one of your plans|you have used it)\./);
    if (!k) break;
    out.push(`Se conservó “${k[1]}” porque ${why[k[2]]}.`);
    rest = rest.slice(k[0].length).trim();
  }
  return rest ? text : out.join(' ');
}

/**
 * How a holiday finds its day, as the core says it: "Fourth Thursday of November", "July 4", "The first Tuesday on or after November 2",
 * "Day 15 of Second Month on the Chinese calendar", "Set each year", each with ", every 5 years" after it when it skips years.
 */
export function saidRule(words) {
  if (language === 'en' || typeof words !== 'string') return words;
  const [, rule, years] = /^(.*?)(?:, every (\d+) years)?$/.exec(words);
  const day = (month, n) => t('{month} {n}', { month: t(month), n });
  let m;
  let line;
  if ((m = /^The first (\w+) on or after (\w+) (\d+)$/.exec(rule))) line = t('The first {weekday} on or after {day}', { weekday: t(m[1]), day: day(m[2], m[3]) });
  else if ((m = /^Day (\d+) of (.+) on the Chinese calendar$/.exec(rule))) line = t('Day {n} of {month} on the Chinese calendar', { n: m[1], month: said(m[2]) });
  else if ((m = /^(First|Second|Third|Fourth|Last) (\w+) of (\w+)$/.exec(rule))) line = t('{which} {weekday} of {month}', { which: t(m[1]), weekday: t(m[2]), month: t(m[3]) });
  else if ((m = /^([A-Z][a-z]+) (\d{1,2})$/.exec(rule))) line = day(m[1], m[2]);
  else line = said(rule);
  return years ? `${line}, ${t('every {n} years', { n: years })}` : line;
}
