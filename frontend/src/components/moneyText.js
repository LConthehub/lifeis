/**
 * Reading an amount of money a person typed, in whole cents. This is the one reader for every money box.
 *
 * It never guesses: an amount it cannot read for certain comes back with a plain message and no number, so a box
 * never saves $349.00 for "3,49" or drops the minus from "-20". Plain JavaScript with no page in it, so core's tests
 * can try it (pages cannot import core, but core's tests may import this file).
 *
 *   readMoney("1,234.50")  -> { cents: 123450, message: null }
 *   readMoney("")          -> { cents: null, message: null }      (nothing typed)
 *   readMoney("3,49")      -> { cents: null, message: "Use a period for the cents, like 3.49." }
 *   readMoney("-20")       -> { cents: null, message: "Type the amount without a minus sign." }
 *   readMoney("-20", { allowNegative: true }) -> { cents: -2000, message: null }
 */
/** What each refusal says, by its code. Budget.jsx says the same words through t() so they can be translated. */
export const MESSAGES = {
  minus: 'Type the amount without a minus sign.',
  comma: 'Use a period for the cents, like 3.49.',
  unreadable: "That doesn't look like an amount. Type it like 12.50.",
  decimals: 'Use at most two digits after the period, like 12.50.',
  large: 'That amount is too large.',
};
const MOST_CENTS = 100_000_000_00;

export function readMoney(typed, { allowNegative = false } = {}) {
  let text = String(typed ?? '').trim();
  if (!text) return { cents: null, message: null, code: null };
  const bad = (code) => ({ cents: null, message: MESSAGES[code], code });
  let negative = false;
  // A minus before or after the money sign, or a number in brackets.
  const bracket = /^\((.*)\)$/.exec(text);
  if (bracket) { negative = true; text = bracket[1].trim(); }
  const lead = /^[-−–]\s*/.exec(text);
  if (lead) { negative = true; text = text.slice(lead[0].length); }
  text = text.replace(/^[$€£]\s*/, '');
  const lead2 = /^[-−–]\s*/.exec(text);
  if (lead2) { negative = true; text = text.slice(lead2[0].length); }
  if (!/^[\d.,]+$/.test(text)) return bad('unreadable');
  if (negative && !allowNegative) return bad('minus');

  let whole = text;
  let fraction = '';
  const dot = text.indexOf('.');
  if (dot !== -1) {
    whole = text.slice(0, dot);
    fraction = text.slice(dot + 1);
    if (fraction.includes('.') || fraction.includes(',')) return bad('unreadable');
  }
  if (whole.includes(',')) {
    // Commas may only group thousands: 1,234 and 1,234,567.
    if (!/^[1-9]\d{0,2}(,\d{3})+$/.test(whole)) {
      if (dot === -1 && /^\d+,\d{1,2}$/.test(whole)) return bad('comma');
      return bad('unreadable');
    }
    whole = whole.replace(/,/g, '');
  }
  if (!whole && !fraction) return bad('unreadable');
  if (fraction.length > 2) return bad('decimals');
  if (dot !== -1 && fraction === '' && whole === '') return bad('unreadable');
  const cents = Number(whole || '0') * 100 + Number(fraction.padEnd(2, '0') || '0');
  if (!Number.isSafeInteger(cents) || cents > MOST_CENTS) return bad('large');
  return { cents: negative && cents !== 0 ? -cents : cents, message: null, code: null };
}

/** The cents typed, or null when nothing was typed or the amount can't be read (readMoney says which). */
export const centsOf = (typed, options) => readMoney(typed, options).cents;
