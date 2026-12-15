// The app's own short words that arrive from the core already written in English, said in the chosen language where they are SHOWN.
// Never used on what is saved, sent or compared, and never on what a person typed: a name that happens to match is the one risk,
// so each helper is given only the fields where the app itself writes the word (a "who", an amount, a starter kind).
// The Spanish is in lang/es/said.js. In English every helper returns exactly what it was given.
import { language, t, tIn } from './lang.js';

const WHO = new Set(['You', 'Everyone', 'Household', 'Someone', 'Pet']);
/** "You", "Everyone", "Household", "Someone" and "Pet" when the core supplies them as a who; anyone else's name is kept as it is. */
export const saidWho = (name) => (typeof name === 'string' && WHO.has(name) ? t(name) : name);

/** An amount the core wrote: "some", "about 4 1/2 lb", "3 cups and some". A unit a person typed is kept as typed. */
export function saidAmount(text) {
  if (typeof text !== 'string' || language === 'en') return text;
  if (text === 'some') return t('some');
  const parts = text.split(' and ');
  if (!parts.every((part) => part === 'some' || /^(about )?\d/.test(part))) return text;
  const said = parts.map((part) => (part === 'some' ? t('some') : part.replace(/^about /, `${tIn('amount', 'about')} `)));
  return said.join(` ${tIn('amount', 'and')} `);
}

/** The name of a starter kind, field, group, section or activity, while it still equals the starter's English exactly. */
export const saidStarter = (name) => (typeof name === 'string' ? tIn('thing', name) : name);
/** A choice of a starter field ("Woven", "Cast iron"). The value that is saved stays English. */
export const saidChoice = (value) => (typeof value === 'string' ? tIn('choice', value) : value);
/** The choices of a field as one line. */
export const saidChoices = (choices) => (choices ?? []).map(saidChoice).join(', ');

/** A unit a reading goes by ("miles", "hours"), in the chosen language. Any other word is kept as typed. */
export function saidUnit(unit) {
  if (typeof unit !== 'string' || language === 'en') return unit;
  const low = unit.trim().toLowerCase();
  const found = tIn('unit', low);
  return found === low ? unit : found;
}

/** A heading things are filed under: a starter group ("Home" says "Casa", not the start page's "Inicio"), or the plain "Other". */
export function saidGroup(name) {
  const found = saidStarter(name);
  return found === name && typeof name === 'string' ? t(name) : found;
}

/** The format of a copy ("Paperback", "Vinyl") when it is one of the fixed list Life Is suggests; a format a person typed is kept as typed. */
export const saidFormat = (format) => (typeof format === 'string' ? tIn('format', format) : format);

/** The name of a group of formats on the collection chips ("All", "Print", "eBooks"). "Print" here is the books on paper, not the button. */
export const saidFormatGroup = (label) => (typeof label === 'string' ? tIn('group', label) : label);

/** The name of a list: the two Life Is makes for everyone ("Wanted", "To watch, read or hear") in the chosen language; a list a person made keeps its name. */
export const saidList = (list) => (list?.builtin ? tIn('list', list.name) : list?.name);

/** A kind of pet the core keeps in lower case ("dog"). With `capital`, the first letter is a capital. A kind a person typed that is not in the list is kept as it is. */
export function saidSpecies(raw, capital = false) {
  if (typeof raw !== 'string' || raw === '') return raw;
  const cap = raw[0].toUpperCase() + raw.slice(1);
  const found = tIn('species', cap);
  if (found === cap) return capital ? cap : raw;
  return capital ? found : found[0].toLowerCase() + found.slice(1);
}

/** An allergen's name ("Dairy", "Tree nuts") as the core writes it. */
export const saidAllergen = (label) => (typeof label === 'string' ? tIn('allergen', label) : label);
