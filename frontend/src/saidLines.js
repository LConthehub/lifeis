// Lines Life Is words itself (a calendar entry's extra words, a morning reminder line), said in the chosen language.
// Each line mixes what the person typed (a name, a note) with the app's own words, so only the app's own words go through said().
import { said, saidDate, dateLocale, language, t, tIn } from './lang.js';

/** A line of parts joined by " · ", each part said. Only for a field the app itself writes; never one a person can type into. */
export const saidParts = (text) => (typeof text === 'string' ? text.split(' · ').map(said).join(' · ') : text);

// What the core writes in a calendar entry's `detail`, by the kind of entry. An event's detail is the note the person typed, so it is left alone.
const APP_PART = {
  plan: /^(day \d+ of \d+|until \d\d:\d\d)$/,
  care: /^(Ride|Appointment|.+ is driving)$/,
  outside: /^until \d\d:\d\d$/,
  media: /^while working on /,
  upkeep: /^(Was due |Past due since |Past its |for |Not done yet$)/,
  meal: /^(breakfast|lunch|dinner|snack)$/,
  event: /^\d+ years?$/,
};
const WHOLE = new Set(['due', 'use_by']);

// "3 years" on a birthday or a yearly date ("1 year" is a whole line of its own in the list).
const saidYears = (part) => (language === 'es' ? part.replace(/^(\d+) years$/, '$1 años') : part);

/** The extra words of a calendar entry. */
export function entryDetail(entry) {
  const detail = entry.detail;
  if (typeof detail !== 'string' || !detail) return detail;
  if (WHOLE.has(entry.kind)) return said(detail);
  const gate = APP_PART[entry.kind];
  return gate ? detail.split(' · ').map((part) => (gate.test(part) ? saidYears(said(part)) : part)).join(' · ') : detail;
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
  else for (const plain of ['Nothing was cleared.', 'The examples were already gone.', 'There are no examples to clear.']) if (rest.startsWith(plain)) { out.push(said(plain)); rest = rest.slice(plain.length).trim(); break; }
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
// "Primer" and "Tercer" before a weekday ("Tercer domingo"), where the plain "Primero" and "Tercero" stand alone.
const apocope = (which) => { const short = tIn('rule', which); return short === which ? t(which) : short; };

export function saidRule(words) {
  if (language === 'en' || typeof words !== 'string') return words;
  const [, rule, years] = /^(.*?)(?:, every (\d+) years)?$/.exec(words);
  const day = (month, n) => t('{month} {n}', { month: t(month), n });
  let m;
  let line;
  if ((m = /^The first (\w+) on or after (\w+) (\d+)$/.exec(rule))) line = t('The first {weekday} on or after {day}', { weekday: t(m[1]), day: day(m[2], m[3]) });
  else if ((m = /^Day (\d+) of (.+) on the Chinese calendar$/.exec(rule))) line = t('Day {n} of {month} on the Chinese calendar', { n: m[1], month: said(m[2]) });
  else if ((m = /^(First|Second|Third|Fourth|Last) (\w+) of (\w+)$/.exec(rule))) line = t('{which} {weekday} of {month}', { which: apocope(m[1]), weekday: t(m[2]), month: t(m[3]) });
  else if ((m = /^([A-Z][a-z]+) (\d{1,2})$/.exec(rule))) line = day(m[1], m[2]);
  else line = said(rule);
  return years ? `${line}, ${t('every {n} years', { n: years })}` : line;
}

// ---- A holiday's "what is next", a countdown step's time, and an allergy check, said where they are shown ----
const isoShort = (day) => (/^\d{4}-\d\d-\d\d$/.test(day) ? new Date(`${day}T00:00:00Z`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }) : day);
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A day as the words say it ("Feb 28", "Feb 28, 2027") or as numbers, in this person's language; anything else as it is. */
const saidDayText = (day) => {
  const w = /^([A-Z][a-z]{2}) (\d{1,2})(?:, (\d{4}))?$/.exec(day);
  const at = w ? MONTH_ABBR.indexOf(w[1]) : -1;
  if (at < 0) return isoShort(day);
  return new Date(Date.UTC(w[3] ? Number(w[3]) : 2000, at, Number(w[2]))).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', ...(w[3] ? { year: 'numeric' } : {}), timeZone: 'UTC' });
};
const DAYTEXT = '(\\d{4}-\\d\\d-\\d\\d|[A-Z][a-z]{2} \\d{1,2}(?:, \\d{4})?)';
const saidClock = (clock) => (clock === 'noon' ? t('noon') : clock.replace(/^(\d{1,2}(?::\d{2})?) (am|pm)$/, (all, n, ap) => `${n} ${t(ap)}`));
const WEEKDAY_NAMES = /^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)$/;

/** "tonight 8 pm", "tomorrow morning 7 am", "Thursday 3 pm": when a countdown step is due, as the core words it. */
export function saidWhen(label) {
  if (!lang() || typeof label !== 'string') return label;
  const m = /^(tonight|this morning|today|tomorrow morning|tomorrow night|tomorrow|yesterday|Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) (noon|\d{1,2}(?::\d{2})? (?:am|pm))$/.exec(label);
  return m ? `${t(m[1])}, ${saidClock(m[2])}` : label;
}

/** The words of a step the app wrote itself (thawing, starting to cook, moving to the fridge); a step a person wrote is kept as typed. */
export function saidStepWords(words) {
  if (!lang() || typeof words !== 'string') return words;
  let m;
  if ((m = /^Put the (\d+(?:\.\d)? lb) ([\s\S]+) in the refrigerator to thaw$/.exec(words))) return `Pon ${m[2]} (${m[1]}) en el refrigerador para descongelar`;
  if ((m = /^Start cooking ([\s\S]+)$/.exec(words))) return `Empieza a cocinar ${m[1]}`;
  if ((m = /^([\s\S]+): Move to the fridge by (today|tomorrow|[A-Z][a-z]+day|\d{4}-\d\d-\d\d)$/.exec(words))) return `${m[1]}: pásalo al refrigerador para ${WEEKDAY_NAMES.test(m[2]) || m[2] === 'today' || m[2] === 'tomorrow' ? t(m[2]) : isoShort(m[2])}`;
  if ((m = /^([\s\S]+) is still in the freezer$/.exec(words))) return `${m[1]} sigue en el congelador`;
  return words;
}

/** "Cold water way: about 30 minutes per pound (about 2 hours for 4 lb). Change the water every 30 minutes, and cook it right away." */
export function saidColdWater(text) {
  if (!lang() || typeof text !== 'string') return text;
  const m = /^Cold water way: about (\d+) minutes per pound(?: \(about (\d+(?:\.\d)?) (hours?|minutes) for ([\d.]+ lb)\))?\. Change the water every 30 minutes, and cook it right away\.$/.exec(text);
  if (!m) return text;
  const total = m[2] ? ` (unas ${m[2]} ${m[3].startsWith('hour') ? (m[2] === '1' ? 'hora' : 'horas') : 'minutos'} para ${m[4]})` : '';
  return `Método de agua fría: unos ${m[1]} minutos por libra${total}. Cambia el agua cada 30 minutos y cocínalo enseguida.`;
}

/** What is next on a holiday card: "2 decorations to put up by 2026-12-01", "Everything is ready", a countdown step, or a question about next year. */
export function saidNext(text) {
  if (!lang() || typeof text !== 'string') return text;
  let m;
  if ((m = /^(\d+) decorations? to put up(?: by (\d{4}-\d\d-\d\d))?$/.exec(text))) return `${m[1]} ${m[1] === '1' ? 'decoración' : 'decoraciones'} por poner${m[2] ? ` para el ${isoShort(m[2])}` : ''}`;
  if ((m = /^(\d+) things? left on the checklist$/.exec(text))) return `${m[1]} ${m[1] === '1' ? 'cosa pendiente' : 'cosas pendientes'} en la lista`;
  if ((m = /^(\d+) decorations? to take down and put back in their boxes$/.exec(text))) return `${m[1]} ${m[1] === '1' ? 'decoración' : 'decoraciones'} por quitar y guardar en sus cajas`;
  if ((m = /^When is next year's ([\s\S]+)\?$/.exec(text))) return `¿Qué día es ${m[1]} el año que viene?`;
  if (/^[^:]+: /.test(text)) {
    const at = text.lastIndexOf(': ');
    const when = saidWhen(text.slice(at + 2));
    if (when !== text.slice(at + 2)) return `${saidStepWords(text.slice(0, at))}: ${when}`;
  }
  return said(text);
}

const ALLERGEN_WORDS = { dairy: 'lácteos', eggs: 'huevos', peanuts: 'cacahuates', 'tree nuts': 'nueces de árbol', wheat: 'trigo', soy: 'soya', fish: 'pescado', shellfish: 'mariscos', sesame: 'ajonjolí' };

/** What an allergy check found: "Checked on Dec 9: found milk (dairy)", with what could not be read said after it. Never promises anything. */
export function saidCheck(text) {
  if (!lang() || typeof text !== 'string') return text;
  const m = /^Checked on ([A-Z][a-z]{2} \d{1,2}): found ([\s\S]+?)(\. Life Is could not read part of this label, so read the rest yourself\.)?$/.exec(text);
  if (!m) return said(text);
  const words = m[2].replace(/ \((dairy|eggs|peanuts|tree nuts|wheat|soy|fish|shellfish|sesame)\)/g, (all, key) => ` (${ALLERGEN_WORDS[key]})`);
  return `Revisado el ${saidDate(m[1])}: se encontró ${words}${m[3] ? '. Life Is no pudo leer una parte de esta etiqueta, así que lee tú el resto.' : ''}`;
}

const MEAL_ES = { breakfast: 'desayuno', lunch: 'almuerzo', dinner: 'cena', snack: 'merienda' };
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A line of the ticker band: the next meal ("Dinner tonight: Soup"), the next thing to prepare, or what is running low.
 * What a person typed (a recipe, a name, a meal's own name) is kept. A list of low foods is changed only where its joining
 * words are surely the app's: after a comma, or "and 3 more". A pair ("eggs and milk") is left, since a name can hold "and".
 */
export function saidTicker(line) {
  if (!lang() || typeof line !== 'string') return line;
  let m;
  // Private wording (the person turned off "Say what each thing is"): only how many.
  if ((m = /^(\d+) (thing|things) to get ready$/.exec(line))) return m[1] === '1' ? '1 cosa que preparar' : `${m[1]} cosas que preparar`;
  if ((m = /^(\d+) running low$/.exec(line))) return m[1] === '1' ? '1 se está acabando' : `${m[1]} se están acabando`;
  if ((m = /^Running low: ([\s\S]+)$/.exec(line))) {
    const list = m[1].replace(/ and (\d+) more$/, ' y $1 más').replace(/^([\s\S]*,[\s\S]*?) and ([^,]+)$/, '$1 y $2');
    return `Se está acabando: ${list}`;
  }
  if ((m = /^(Today|Tomorrow|Dinner tonight|(?:Breakfast|Lunch|Dinner|Snack) (?:today|tomorrow)|(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)(?:, (?:breakfast|lunch|dinner|snack))?): ([\s\S]+)$/.exec(line))) {
    const when = m[1];
    const meal = (word) => MEAL_ES[word.toLowerCase()];
    let head;
    if (when === 'Today') head = 'Hoy';
    else if (when === 'Tomorrow') head = 'Mañana';
    else if (when === 'Dinner tonight') head = 'Cena de esta noche';
    else if (/ (today|tomorrow)$/.test(when)) { const [word, day] = when.split(' '); head = `${capital(meal(word))} ${day === 'today' ? 'de hoy' : 'de mañana'}`; }
    else { const [day, word] = when.split(', '); head = capital(`${t(day)}${word ? `, ${meal(word)}` : ''}`); }
    return `${head}: ${m[2] === 'on the plan' ? 'en el plan' : m[2]}`;
  }
  const at = line.lastIndexOf(': ');
  if (at > 0) { const when = saidWhen(line.slice(at + 2)); if (when !== line.slice(at + 2)) return `${saidStepWords(line.slice(0, at))}: ${when}`; }
  const cold = line.indexOf('. Cold water way: ');
  if (cold > 0) return `${saidStepWords(line.slice(0, cold))}. ${saidColdWater(line.slice(cold + 2))}`;
  return line;
}

/** "$4 off in March, July and November; $2.50 off in June": what a thing saved, by how much and when. The months are the app's. */
export function saidSavings(text) {
  if (!lang() || typeof text !== 'string' || text === '') return text;
  const parts = text.split('; ').map((part) => {
    const m = /^(\S+) off in ((?:[A-Z][a-z]+(?: \d{4})?)(?:(?:, | and )[A-Z][a-z]+(?: \d{4})?)*)$/.exec(part);
    if (!m) return null;
    const months = m[2].split(/, | and /).map((when) => when.replace(/^[A-Z][a-z]+/, (name) => t(name).toLowerCase()).replace(/^(\S+) (\d{4})$/, '$1 de $2'));
    const list = months.length < 2 ? months[0] : `${months.slice(0, -1).join(', ')} y ${months.at(-1)}`;
    return `${m[1]} de descuento en ${list}`;
  });
  return parts.some((p) => p === null) ? text : parts.join('; ');
}

const KIND_ES = { camping: 'campamento', fishing: 'pesca', hunting: 'caza' };

/** What a trip's license and ammunition checks say. A license or caliber name is the person's own and is kept. */
export function saidTripWords(words) {
  if (!lang() || typeof words !== 'string') return words;
  let m;
  if ((m = /^No (camping|fishing|hunting) license is kept in Licenses yet\.$/.exec(words))) return `Todavía no hay una licencia de ${KIND_ES[m[1]]} en Licencias.`;
  if ((m = new RegExp(`^([\\s\\S]+) is good through ${DAYTEXT}\\.$`).exec(words))) return `${m[1]} vale hasta el ${saidDayText(m[2])}.`;
  if ((m = /^([\s\S]+) has no end day\.$/.exec(words))) return `${m[1]} no tiene día de vencimiento.`;
  if ((m = new RegExp(`^([\\s\\S]+) ends ${DAYTEXT}, before the trip is over \\(${DAYTEXT}\\)\\. Renew it first\\.$`).exec(words))) return `${m[1]} vence el ${saidDayText(m[2])}, antes de que termine el viaje (${saidDayText(m[3])}). Renuévala primero.`;
  if ((m = /^No ([\s\S]+) ammunition is kept in Things yet\. Add it under Ammunition\.$/.exec(words))) return `Todavía no hay municiones ${m[1]} en Cosas. Agrégalas en Municiones.`;
  if ((m = /^You bring (\d+) and have (\d+): (\d+) short\.$/.exec(words))) return `Llevas ${m[1]} y tienes ${m[2]}: faltan ${m[3]}.`;
  if ((m = /^You bring (\d+) and have (\d+)\.$/.exec(words))) return `Llevas ${m[1]} y tienes ${m[2]}.`;
  return words;
}

const FIRST_WORD = { tag: 'Tag', recipe: 'Recipe', pantry: 'In the pantry', grocery: 'Grocery list', service: 'Home lab', job: 'Upkeep', pet: 'Pet' };
const FIRST_ES = { place: 'Lugar', list: 'Lista', project: 'Proyecto', routine: 'Rutina', license: 'Licencia', plan: 'Plan', jotting: 'Anotación', manual: 'Manual de casa' };
const FIRST_EN = { place: 'Place', list: 'List', project: 'Project', routine: 'Routine', license: 'License', plan: 'Plan', jotting: 'Jotting', manual: 'House manual' };
const USE_THE = { oven: 'the oven', microwave: 'the microwave', stovetop: 'the stovetop', dishwasher: 'the dishwasher', freezer: 'the freezer', broiler: 'the broiler' };

/**
 * The line under a search result: the app's own word for the kind first ("Recipe · Soup, Stew"), then what a person wrote.
 * Only the app's own words are changed: a kind of result, "shared", "On a list: ...", "Every year, 12-25", a "safe for" answer.
 */
export function saidResultDetail(result) {
  const detail = result?.detail;
  if (!lang() || typeof detail !== 'string') return detail;
  const parts = detail.split(' · ');
  const first = parts[0];
  if (result.kind === 'thing' && result.safe_for) {
    const m = /^(?:(Not) )?(oven|microwave|stovetop|dishwasher|freezer|broiler) safe(?: up to (\d+)°F)?/i.exec(parts.find((p) => / safe\b/i.test(p)) ?? '');
    if (m) {
      const use = t(USE_THE[m[2].toLowerCase()]);
      const words = `${m[1] ? 'No apto' : 'Apto'} para ${use}${m[3] ? ` hasta ${m[3]}°F` : ''}`;
      const at = parts.findIndex((p) => / safe\b/i.test(p));
      const rest = parts[at].replace(m[0], '').replace(/^ on /, ' en ');
      return [...parts.slice(0, at), `${words}${rest}`, ...parts.slice(at + 1)].join(' · ');
    }
  }
  const out = parts.map((part, i) => {
    let m;
    if (i === 0 && result.kind in FIRST_WORD && part === FIRST_WORD[result.kind]) return said(part);
    if (i === 0 && result.kind in FIRST_ES && part === FIRST_EN[result.kind]) return FIRST_ES[result.kind];
    if (result.kind === 'jotting' && part === 'checked off') return 'marcada';
    if (result.kind === 'manual' && i === 1) return said(part);
    if (result.kind === 'grocery' && part === 'Next trip') return 'Próxima compra';
    if (result.kind === 'grocery' && part === 'in the buggy') return 'en el carrito';
    if (result.kind === 'list' && part === 'shared') return 'compartida';
    if (result.kind === 'list' && part === 'shared with you') return 'compartida contigo';
    if (result.kind === 'thing' && (m = /^piece: ([\s\S]+)$/.exec(part))) return `pieza: ${m[1]}`;
    if (result.kind === 'title' && (m = /^On a list: ([\s\S]+)$/.exec(part))) return `En una lista: ${m[1] === 'none' ? 'ninguna' : m[1]}`;
    if (result.kind === 'list' && (m = /^On the shared list ([\s\S]+)$/.exec(part))) return `En la lista compartida ${m[1]}`;
    if (result.kind === 'event' && (m = /^Every (week|two weeks|month), from (\d{4}-\d\d-\d\d)$/.exec(part))) return `${{ week: 'Cada semana', 'two weeks': 'Cada dos semanas', month: 'Cada mes' }[m[1]]}, desde ${m[2]}`;
    if (result.kind === 'event' && (m = /^Every year, (\d\d)-(\d\d)$/.exec(part))) return `Cada año, ${new Date(Date.UTC(2024, Number(m[1]) - 1, Number(m[2]))).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
    return part;
  });
  return out.join(' · ');
}
