/** "6:30 pm" from "18:30"; empty for anything that is not a time. */
export function clockWords(time) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

/** Every time in a line said with am and pm: "until 15:00 · The park" becomes "until 3:00 pm · The park". */
export const timesInWords = (text) => (text ? text.replace(/\b(\d{1,2}:\d{2})\b/g, (t) => clockWords(t) || t) : text);
