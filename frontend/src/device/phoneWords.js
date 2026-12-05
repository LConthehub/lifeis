/**
 * The words of every reminder the phone shows by itself (see phoneReminders.js), in one place with no plugin in
 * it, so a test can read them. Each takes `say`, the person's "Say what each thing is" choice for this phone:
 *
 *   - on: the real words (a thing's name, a step, a routine, a timer's step).
 *   - off (the default): only how many ("1 thing needs you today. Open Life Is to see what."), the same words ntfy
 *     uses, and nothing that names the thing in the title, the body, the large body or what a tap carries along.
 *
 * Only the address a tap opens is kept in both cases. An address names nothing.
 */

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What is said when the person wants only how many: the same sentence core/src/reminders.ts `countWords` makes (a test checks they match). */
export function countWords(n) {
  return {
    title: `Life Is: ${n ? plural(n, 'thing') : 'nothing'} today`,
    body: n ? `${plural(n, 'thing needs', 'things need')} you today. Open Life Is to see what.` : 'Nothing needs you today.',
  };
}

/** 18:00 as "6 pm", 07:30 as "7:30 am", 12:00 as "noon" (the same words as core/src/prep.ts `clockWords`); anything else is left as it is. */
export function clockWords(time) {
  const found = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time));
  if (!found) return time;
  const h = Number(found[1]);
  if (h === 12 && found[2] === '00') return 'noon';
  return `${h % 12 === 0 ? 12 : h % 12}${found[2] === '00' ? '' : `:${found[2]}`} ${h < 12 ? 'am' : 'pm'}`;
}

const lineText = (l) => `${l.title}${l.detail ? `: ${l.detail}` : ''}`;

/** A morning: `digest` is what /api/reminders/digest gave for that day. */
export function morningNote(digest, say) {
  const url = digest.lines.length === 1 ? digest.lines[0].link : '/';
  if (!say) return { ...countWords(digest.lines.length), url };
  const shown = digest.lines.slice(0, 5).map(lineText);
  if (digest.lines.length > 5) shown.push(`…and ${digest.lines.length - 5} more`);
  return { title: `Life Is: ${digest.title}`, body: shown.join('\n'), largeBody: shown.join('\n'), url };
}

/** A prep step ("Thaw the chicken"), as /api/prep/coming gives it. */
export function prepNote(step, say) {
  if (!say) return { ...countWords(1), url: '/week' };
  return { title: `Life Is: ${step.words}`, body: `For ${step.what} at ${clockWords(step.eat_time)}`, url: '/week' };
}

/** A time of a routine, as /api/routines/coming gives it. */
export function routineNote(one, say) {
  if (!say) return { ...countWords(1), url: '/' };
  return { title: `Life Is: ${one.title}`, body: `${one.steps} ${one.steps === 1 ? 'step' : 'steps'} to do`, url: '/' };
}

/** A cooking timer that has ended. Not saying: only that a timer is done, with no step or recipe name. */
export function timerNote(label, recipeId, say) {
  const url = recipeId ? `/recipes/${recipeId}` : '/recipes';
  if (!say) return { title: 'Timer done', body: 'A timer is done.', url };
  return { title: `Timer done: ${label}`, body: 'Your cooking timer has ended.', url };
}
