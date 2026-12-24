/**
 * Finds settings by their name or the words kept beside them (settingsList.js), for the box in Settings and for the
 * search at the top. No care for capitals or accents. A word counts from its start ("pass" finds Password, "word" does not).
 */
const plain = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const split = (text) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Words people say around a setting ("turn on dark mode", "where is my password setting") that are not its name.
const AROUND = new Set(split(`a an the my your i is are me to for of in on off do does how where can what turn change switch set open go find show
  setting settings option options preference preferences
  el la los las un una mi mis tu tus su de del en para como donde esta cambiar cambia activar activa desactivar desactiva poner abrir abre ir buscar mostrar
  ajuste ajustes configuracion opcion opciones`));
const SETTINGS = new Set(['setting', 'settings', 'preferences', 'ajuste', 'ajustes', 'configuracion']);

const every = (asked, words) => asked.length > 0 && asked.every((w) => words.some((x) => x.startsWith(w)));
// The name is wholly said: every word of it that matters is begun by a word that was typed.
const whole = (asked, name) => { const own = name.filter((x) => !AROUND.has(x)); return own.length > 0 && own.every((x) => asked.some((w) => x.startsWith(w))); };
const wordsOf = (s, spanish) => split(`${s.words ?? ''} ${spanish ? s.es ?? '' : ''}`);

/**
 * What the search at the top shows. `first` are the settings (and groups) named outright, "password" or "weather", which go above
 * everything else. `more` are the ones found by a part of their name or by another word for them, which go below, the
 * nearest four. `page` is true when only the word "settings" was typed.
 */
export function searchSettings(groups, query, { spanish = false } = {}) {
  const typed = split(query);
  const asked = typed.filter((w) => !AROUND.has(w));
  if (!asked.length) return { page: typed.some((w) => SETTINGS.has(w)), first: [], more: [] };
  const first = []; const named = []; const near = [];
  for (const group of groups) {
    const label = split(group.label);
    if (every(asked, label)) (whole(asked, label) ? first : named).push({ group });
    for (const section of group.sections) {
      const title = split(section.title); const words = wordsOf(section, spanish);
      if (every(asked, title)) (whole(asked, title) ? first : named).push({ group, section });
      // The group's name may help ("connections weather"), but never finds all its parts by itself.
      else if (every(asked, [...title, ...words, ...label]) && !every(asked, label)) near.push({ group, section });
    }
  }
  return { page: false, first: first.slice(0, 4), more: [...named, ...near].slice(0, 4) };
}

/** What the box in Settings shows: every part whose name, words or group has what was typed. */
export function filterSettings(groups, query, { spanish = false } = {}) {
  const q = plain(query).trim();
  if (!q) return null;
  const typed = split(q); const asked = typed.filter((w) => !AROUND.has(w));
  return groups.flatMap((group) => group.sections
    .filter((s) => {
      const text = `${s.title} ${s.words ?? ''} ${spanish ? s.es ?? '' : ''} ${group.label}`;
      return plain(text).includes(q) || every(asked, split(text));
    })
    .map((section) => ({ group, section })));
}
