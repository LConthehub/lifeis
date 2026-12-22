/**
 * The words of every reminder the phone shows by itself (frontend/src/device/phoneWords.js), read by their address the
 * way phoneAnswer.test.ts reads its file. Off (the default) a lock screen sees only how many; on, the real words.
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

type Note = { title: string; body: string; largeBody?: string; url: string };
const file = new URL('../../frontend/src/device/phoneWords.js', import.meta.url);
const words = await import(/* @vite-ignore */ file.href) as {
  countWords: (n: number) => { title: string; body: string };
  morningNote: (digest: { title: string; lines: { title: string; detail: string | null; link: string }[] }, say: boolean) => Note;
  prepNote: (step: { words: string; what: string; eat_time: string }, say: boolean) => Note;
  routineNote: (one: { title: string; steps: number }, say: boolean) => Note;
  timerNote: (label: string, recipeId: number | null | undefined, say: boolean) => Note;
};

const NAMES = /alarms|Thaw the chicken|Roast chicken|Heart pill|George|Dentist|Morrison|Feed the dog|Simmer|secret/i;
const digest = {
  title: '3 things for today, 1 pressing',
  lines: [
    { title: 'Test the alarms', detail: 'due today', link: '/things/upkeep/1' },
    { title: 'Checkup: Dentist with Dr Morrison', detail: 'due today', link: '/checkups' },
    { title: 'Refill: Heart pill', detail: 'George · about 7 days left', link: '/medicines' },
  ],
};
/** Everything a phone could show on a lock screen: the title, the body, the large body, and the extra data that comes with it. */
const shown = (n: Note) => JSON.stringify([n.title, n.body, n.largeBody ?? '', n.url === '/' ? '' : 'address-only']);

it('the morning, off: only how many, with no large body and no names, in the words ntfy uses', () => {
  const note = words.morningNote(digest, false);
  expect(note).toEqual({ title: 'Life Is: 3 things today', body: '3 things need you today. Open Life Is to see what.', url: '/' });
  expect(JSON.stringify(note)).not.toMatch(NAMES);
  expect('largeBody' in note).toBe(false);
  // One thing is still only a count; its address opens the page and names nothing.
  const one = words.morningNote({ ...digest, lines: [digest.lines[0]!] }, false);
  expect([one.title, one.body, one.url]).toEqual(['Life Is: 1 thing today', '1 thing needs you today. Open Life Is to see what.', '/things/upkeep/1']);
  expect(one.title + one.body).not.toMatch(NAMES);
});

it('the morning, on: the real lines, five at most and a count of the rest', () => {
  const note = words.morningNote(digest, true);
  expect(note.title).toBe('Life Is: 3 things for today, 1 pressing');
  expect(note.body.split('\n')).toEqual(['Test the alarms: due today', 'Checkup: Dentist with Dr Morrison: due today', 'Refill: Heart pill: George · about 7 days left']);
  expect(note.largeBody).toBe(note.body);
  const many = words.morningNote({ ...digest, lines: Array.from({ length: 8 }, (_, i) => ({ title: `Thing ${i}`, detail: null, link: '/' })) }, true);
  expect(many.body.split('\n')).toHaveLength(6);
  expect(many.body.split('\n')[5]).toMatch(/and 3 more/);
});

it('prep steps and routine times, off, say only how many; on, they name the step and the meal', () => {
  const step = { words: 'Thaw the chicken', what: 'Roast chicken', eat_time: '6 pm' };
  const routine = { title: 'Feed the dog', steps: 2 };
  for (const note of [words.prepNote(step, false), words.routineNote(routine, false)]) {
    expect([note.title, note.body]).toEqual(['Life Is: 1 thing today', '1 thing needs you today. Open Life Is to see what.']);
    expect(shown(note)).not.toMatch(NAMES);
    expect('largeBody' in note).toBe(false);
  }
  expect(words.prepNote(step, true)).toEqual({ title: 'Life Is: Thaw the chicken', body: 'For Roast chicken at 6 pm', url: '/week' });
  // /api/prep/coming gives the meal time as 24-hour text; the phone says am or pm.
  expect(words.prepNote({ ...step, eat_time: '18:00' }, true).body).toBe('For Roast chicken at 6 pm');
  expect(words.prepNote({ ...step, eat_time: '07:30' }, true).body).toBe('For Roast chicken at 7:30 am');
  expect(words.prepNote({ ...step, eat_time: '19:30' }, true).body).not.toMatch(/\d\d:\d\d/);
  expect(words.routineNote(routine, true)).toEqual({ title: 'Life Is: Feed the dog', body: '2 steps to do', url: '/' });
  expect(words.routineNote({ title: 'Feed the dog', steps: 1 }, true).body).toBe('1 step to do');
});

it('a cooking timer, off, says only that a timer is done: no step and no recipe', () => {
  const off = words.timerNote('Simmer the secret sauce', 7, false);
  expect(off).toEqual({ title: 'Timer done', body: 'A timer is done.', url: '/recipes/7' });
  expect(JSON.stringify(off)).not.toMatch(NAMES);
  expect(words.timerNote('Simmer the secret sauce', null, false).url).toBe('/recipes');
  expect(words.timerNote('Simmer the secret sauce', 7, true)).toEqual({ title: 'Timer done: Simmer the secret sauce', body: 'Your cooking timer has ended.', url: '/recipes/7' });
});

it('nothing due is said plainly, and no notification is made anywhere but in phoneWords.js', () => {
  expect(words.countWords(0)).toEqual({ title: 'Life Is: nothing today', body: 'Nothing needs you today.' });
  // Every notification in phoneReminders.js takes its words from phoneWords.js: no title or body is written out there.
  const source = readFileSync(new URL('../../frontend/src/device/phoneReminders.js', import.meta.url), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  expect(code).not.toMatch(/\btitle\s*:/);
  expect(code).not.toMatch(/\bbody\s*:/);
  expect(code).not.toMatch(/\blargeBody\s*:/);
  expect(code).not.toMatch(/\bsummaryText\s*:/);
  // The five places that make one (the morning, prep, routines, a timer, and the timers set again after a change) each take their
  // words from phoneWords.js (`{ url, ...words } = xNote(...)`) and then spread them into the notification (`{ id, ...words, ... }`):
  // 5 + 5 = 10 mentions of `...words`, and no other way to make one.
  expect([...code.matchAll(/\{ url, \.\.\.words \} = (morningNote|prepNote|routineNote|timerNote)\(/g)]).toHaveLength(5);
  expect([...code.matchAll(/\.\.\.words/g)]).toHaveLength(10);
  // A sixth schedule call is the "Later" button (showLater), which copies the words of the notice it was pressed on and adds none.
  expect([...code.matchAll(/LocalNotifications\.schedule\(/g)]).toHaveLength(6);
  // The choice is read as a plain yes only.
  expect(code).toMatch(/settings\?\.say\?\.phone === true/);
});
