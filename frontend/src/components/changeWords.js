/** Controls that add, change or remove something, by the English words they carry. */
const CHANGES = /^(\+\s*|add\b|new\b|edit\b|delete\b|remove\b|rename\b|import\b|copy\b|move\b|make\b|create\b|plan (a|the|meal)\b|share\b|choose several\b)/i;

const plain = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A check for "do these words add, change or remove something?", in the language on screen. `words` is that language's
 * list (English to it, lang.js), or nothing in English. Every sentence whose English is such a control is looked for in
 * its translation, so a new button needs no second list. A part still in English is caught by the English words.
 */
export function changeTest(words) {
  if (!words) return (text) => CHANGES.test(text.trim());
  const said = new Set();
  const harmless = new Set(); // "Quitar filtros" (Clear filters) would otherwise read as "Quitar {name}" (Remove {name})
  for (const [english, theirs] of Object.entries(words)) {
    for (const one of typeof theirs === 'string' ? [theirs] : Object.values(theirs)) {
      if (CHANGES.test(english)) said.add(one.trim());
      else if (!one.includes('{')) harmless.add(one.trim());
    }
  }
  const whole = new RegExp(`^(?:${[...said].map((one) => one.split(/\{\w+\}/).map(plain).join('.+?')).join('|') || '(?!)'})$`, 'iu');
  return (shown) => {
    const text = shown.trim();
    if (harmless.has(text) && !said.has(text)) return false;
    return CHANGES.test(text) || whole.test(text);
  };
}
