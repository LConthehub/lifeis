// The language dates and numbers are written in. It follows the app's words, not the phone: the words are
// English, so a phone set to Spanish still gets English weekdays. An English phone keeps its own habits (a
// British phone writes the day before the month).
export function dateLocale(wanted = typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]) {
  return [...wanted].find((tag) => /^en(-|$)/i.test(tag ?? '')) ?? 'en-US';
}
