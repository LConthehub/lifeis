/** What is free on the device, the 14-day trial of the rest, and what happens when it ends. */
import { expect, it } from 'vitest';
import { accessNow, decide, isPaidPath, ENDED_MESSAGE } from '../src/access.ts';

const at = (iso: string) => new Date(iso);
const BEGAN = '2046-03-01T09:00:00.000Z';

it('counts fourteen days from when the trial began, and not before it begins', () => {
  expect(accessNow({ trial_started: null, unlocked: false }, at('2046-03-01T09:00:00Z'))).toMatchObject({ state: 'unstarted', days_left: 14, price: '$14.99' });
  expect(accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-03-01T09:00:01Z'))).toMatchObject({ state: 'trial', days_left: 14 });
  expect(accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-03-14T08:00:00Z'))).toMatchObject({ state: 'trial', days_left: 2 });
  expect(accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-03-15T08:59:59Z'))).toMatchObject({ state: 'trial', days_left: 1 });
  expect(accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-03-15T09:00:00Z'))).toMatchObject({ state: 'ended', days_left: 0 });
  // Setting the clock back doesn't buy more than the fourteen days.
  expect(accessNow({ trial_started: BEGAN, unlocked: false }, at('2040-01-01T00:00:00Z'))).toMatchObject({ state: 'trial', days_left: 14 });
  expect(accessNow({ trial_started: 'nonsense', unlocked: false }, at('2046-03-01T09:00:00Z')).state).toBe('unstarted');
  expect(accessNow({ trial_started: BEGAN, unlocked: true }, at('2050-01-01T00:00:00Z'))).toMatchObject({ state: 'unlocked', days_left: null });
});

it('keeps the kitchen and backups free, whatever the trial says', () => {
  for (const free of ['/api/kitchen/recipes', '/api/device/backup', '/api/device/restore', '/api/home', '/api/life', '/api/health']) expect(isPaidPath(free)).toBe(false);
  for (const paid of ['/api/things/items', '/api/projects/3/costs', '/api/plans', '/api/calendar/events', '/api/media', '/api/mail/accounts', '/api/money/entries', '/api/assistant/ask', '/api/family-screen/grocery']) expect(isPaidPath(paid)).toBe(true);
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  expect(decide(ended, 'POST', '/api/kitchen/recipes')).toBe('go');
  expect(decide(ended, 'POST', '/api/device/backup')).toBe('go');
  // Noting a reading (miles, hours) stays free after the trial.
  expect(decide(ended, 'POST', '/api/things/upkeep/4/reading')).toBe('go');
});

it('keeps tagging recipes free, and covers tagging the rest', () => {
  for (const free of ['/api/tags', '/api/tags/on/recipe/12']) expect(isPaidPath(free)).toBe(false);
  for (const paid of ['/api/tags/on/thing/3', '/api/tags/on/spending/9', '/api/tags/bulk', '/api/tags/4', '/api/tags/4/merge']) expect(isPaidPath(paid)).toBe(true);
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  expect(decide(ended, 'PUT', '/api/tags/on/recipe/12')).toBe('go');
  expect(decide(ended, 'GET', '/api/tags/4')).toBe('go');
  expect(decide(ended, 'PUT', '/api/tags/on/thing/3')).toBe('read_only');
});

it('begins the trial at the first thing written, and afterwards only stops changes, never reading', () => {
  const fresh = accessNow({ trial_started: null, unlocked: false }, at(BEGAN));
  expect(decide(fresh, 'GET', '/api/things/items')).toBe('go'); // looking doesn't start the clock
  expect(decide(fresh, 'POST', '/api/things/items')).toBe('start');
  const trying = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-03-05T00:00:00Z'));
  expect(decide(trying, 'POST', '/api/projects')).toBe('go');
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  expect(decide(ended, 'GET', '/api/projects/3')).toBe('go');
  for (const method of ['POST', 'PUT', 'DELETE']) expect(decide(ended, method, '/api/projects/3')).toBe('read_only');
  const paid = accessNow({ trial_started: BEGAN, unlocked: true }, at('2046-06-01T00:00:00Z'));
  expect(decide(paid, 'DELETE', '/api/projects/3')).toBe('go');
  expect(ENDED_MESSAGE).toMatch(/still here to read/);
});

it('covers making and changing routines, and keeps ticking them free after the trial', () => {
  for (const paid of ['/api/routines', '/api/routines/4', '/api/routines/starters', '/api/tags/on/routine/4']) expect(isPaidPath(paid)).toBe(true);
  for (const free of ['/api/routine-day', '/api/routine-day/steps/7', '/api/routine-day/times/3', '/api/routine-day/steps/7/low']) expect(isPaidPath(free)).toBe(false);
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  // After the trial: reading is still fine, making and changing are not, and ticking (and un-ticking) is.
  expect(decide(ended, 'GET', '/api/routines')).toBe('go');
  expect([decide(ended, 'POST', '/api/routines'), decide(ended, 'PUT', '/api/routines/4'), decide(ended, 'DELETE', '/api/routines/4'), decide(ended, 'POST', '/api/routines/starters')]).toEqual(['read_only', 'read_only', 'read_only', 'read_only']);
  expect([decide(ended, 'PUT', '/api/routine-day/steps/7'), decide(ended, 'PUT', '/api/routine-day/times/3'), decide(ended, 'POST', '/api/routine-day/steps/7/low')]).toEqual(['go', 'go', 'go']);
  // Ticking never begins the trial; making a routine does.
  const fresh = accessNow({ trial_started: null, unlocked: false }, at(BEGAN));
  expect([decide(fresh, 'PUT', '/api/routine-day/steps/7'), decide(fresh, 'POST', '/api/routines')]).toEqual(['go', 'start']);
});

it('covers changing the house manual, home lab, shopping, cooking, keys and recalls once the trial has ended, and keeps reading and the download free', () => {
  const six = ['/api/manual/entries', '/api/manual/entries/4', '/api/manual/share', '/api/home-services', '/api/home-services/2/pin', '/api/shopping/prices', '/api/shopping/trips/3',
    '/api/cooking/timers', '/api/keys', '/api/keys/5', '/api/recalls/check', '/api/recalls/vehicles/2'];
  for (const path of six) expect(isPaidPath(path)).toBe(true);
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  for (const path of six) {
    expect(decide(ended, 'GET', path)).toBe('go');
    for (const method of ['POST', 'PUT', 'DELETE']) expect(decide(ended, method, path)).toBe('read_only');
  }
  // The download of everything is always free, and so are the kitchen and backups.
  expect(decide(ended, 'GET', '/api/export/everything.zip')).toBe('go');
  expect(decide(ended, 'POST', '/api/kitchen/recipes')).toBe('go');
  // Before the trial begins, adding to one of them begins it; after unlocking, nothing is refused.
  expect(decide(accessNow({ trial_started: null, unlocked: false }, at(BEGAN)), 'POST', '/api/manual/entries')).toBe('start');
  expect(decide(accessNow({ trial_started: BEGAN, unlocked: true }, at('2046-06-01T00:00:00Z')), 'POST', '/api/manual/entries')).toBe('go');
});

it('covers changing medicines once the trial has ended, keeps reading free, and keeps checking Taken on a routine step free', () => {
  const paths = ['/api/medicines', '/api/medicines/4', '/api/medicines/4/refilled', '/api/medicines/4/sharing', '/api/medicines/4/photo', '/api/medicines/settings', '/api/care', '/api/care/4/visits/7'];
  for (const path of paths) expect(isPaidPath(path)).toBe(true);
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  for (const path of paths) {
    expect(decide(ended, 'GET', path)).toBe('go');
    for (const method of ['POST', 'PUT', 'DELETE']) expect(decide(ended, method, path)).toBe('read_only');
  }
  // Checking Taken is checking a routine step, which stays free.
  expect(decide(ended, 'PUT', '/api/routine-day/steps/7')).toBe('go');
  expect(decide(accessNow({ trial_started: null, unlocked: false }, at(BEGAN)), 'POST', '/api/medicines')).toBe('start');
});

it('covers shared costs and savings pots, and keeps reading and working out a split free', () => {
  const paths = ['/api/splits', '/api/splits/4', '/api/splits/shares/9/settle', '/api/pots', '/api/pots/4/lines', '/api/pots/lines/7'];
  for (const path of paths) expect(isPaidPath(path)).toBe(true);
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  for (const path of paths) {
    expect(decide(ended, 'GET', path)).toBe('go');
    // Settling a share is finishing, and stays free (finishingAfterTrial.test.ts); the rest is covered.
    for (const method of ['POST', 'PUT', 'DELETE']) expect(decide(ended, method, path)).toBe(path.endsWith('/settle') && method === 'POST' ? 'go' : 'read_only');
  }
  // Working out what a split would come to writes nothing.
  expect(isPaidPath('/api/splits/preview')).toBe(false);
  expect(decide(ended, 'POST', '/api/splits/preview')).toBe('go');
  expect(decide(ended, 'POST', '/api/shopping/trips/4/dismiss')).toBe('go');
  expect(decide(ended, 'POST', '/api/shopping/trips/4/keep')).toBe('read_only');
  expect(decide(accessNow({ trial_started: null, unlocked: false }, at(BEGAN)), 'POST', '/api/pots')).toBe('start');
});

it('keeps check-ins, checkups, the incident log and jottings free, even after the trial', () => {
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  for (const path of ['/api/check-ins', '/api/check-ins/2046-03-02', '/api/checkups', '/api/checkups/4/done', '/api/incidents', '/api/incidents/4/additions', '/api/jottings', '/api/jottings/4']) {
    expect(isPaidPath(path)).toBe(false);
    for (const method of ['POST', 'PUT', 'DELETE']) expect(decide(ended, method, path)).toBe('go');
  }
  // Jot it down (a line on the front page) does not begin the trial.
  expect(decide(accessNow({ trial_started: null, unlocked: false }, at(BEGAN)), 'POST', '/api/jottings')).toBe('go');
});

it('lets prep reminders be taken off after the trial, and nothing else about them', () => {
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  for (const path of ['/api/prep/recipes/4', '/api/prep/meals/4']) {
    expect(decide(ended, 'PUT', path, { steps: [] })).toBe('go');
    for (const body of [undefined, {}, { steps: [{ words: 'Thaw' }] }, { steps: [], eat_time: '18:00' }, { steps: 'none' }]) expect(decide(ended, 'PUT', path, body)).toBe('read_only');
  }
});

it('keeps the everyday kitchen free, and covers its time and money savers with the same trial', () => {
  const ended = accessNow({ trial_started: BEGAN, unlocked: false }, at('2046-06-01T00:00:00Z'));
  const fresh = accessNow({ trial_started: null, unlocked: false }, at(BEGAN));
  const free: [string, string][] = [
    ['POST', '/api/kitchen/recipes'], ['PUT', '/api/kitchen/recipes/4'], ['POST', '/api/kitchen/recipes/from-web'], ['POST', '/api/kitchen/recipes/read'], ['POST', '/api/kitchen/recipes/import'],
    ['POST', '/api/kitchen/recipes/file/read'], ['POST', '/api/kitchen/recipes/4/cooked'], ['PUT', '/api/kitchen/recipes/4/star'], ['POST', '/api/kitchen/plan'], ['POST', '/api/kitchen/plan/copy'],
    ['POST', '/api/kitchen/plan/templates'], ['POST', '/api/kitchen/meal-names'], ['POST', '/api/kitchen/grocery'], ['POST', '/api/kitchen/grocery/4/tick'], ['POST', '/api/kitchen/grocery/from-plan'],
    ['POST', '/api/kitchen/grocery/paste'], ['POST', '/api/kitchen/grocery/from-pantry-low'], ['POST', '/api/kitchen/next-trip'], ['PUT', '/api/kitchen/pantry'], ['POST', '/api/kitchen/pantry/4/move'],
    ['POST', '/api/kitchen/pantry/4/batch'], ['PUT', '/api/kitchen/allergies/watch'], ['PUT', '/api/shopping/snap'], ['PUT', '/api/shopping/snap-fix/4'], ['PUT', '/api/shopping/snap-food/4'],
    // Finishing with what is already there.
    ['POST', '/api/kitchen/leftovers/4/close'], ['DELETE', '/api/kitchen/leftovers/4'], ['POST', '/api/kitchen/pantry/preserving/4/open-one'], ['DELETE', '/api/kitchen/pantry/preserving/4'], ['POST', '/api/kitchen/pantry/scan/undo'],
  ];
  for (const [method, path] of free) expect([path, decide(ended, method, path), decide(fresh, method, path)]).toEqual([path, 'go', 'go']);
  const paid: [string, string][] = [
    ['POST', '/api/kitchen/recipes/file'], ['POST', '/api/kitchen/mealboard'], ['POST', '/api/kitchen/mealboard/paste'], ['POST', '/api/kitchen/book-import/save'], ['POST', '/api/kitchen/two-weeks/put'],
    ['POST', '/api/kitchen/leftovers'], ['PUT', '/api/kitchen/leftovers/4'], ['POST', '/api/kitchen/grocery/note/read'], ['POST', '/api/kitchen/pantry/scan'], ['POST', '/api/kitchen/pantry/preserving'],
    ['POST', '/api/kitchen/pantry/preserving/4/seal'], ['PUT', '/api/prep/meals/4'], ['PUT', '/api/prep/recipes/4'], ['POST', '/api/shopping/coupons'], ['POST', '/api/shopping/stores'], ['POST', '/api/shopping/prices'],
  ];
  for (const [method, path] of paid) {
    expect([path, decide(ended, method, path), decide(fresh, method, path)]).toEqual([path, 'read_only', 'start']);
    expect(decide(ended, 'GET', path)).toBe('go');
  }
});

it('on the iPhone an unstarted trial asks instead of starting, for exactly the requests that would have started it', () => {
  const android = accessNow({ trial_started: null, unlocked: false }, at(BEGAN));
  const iphone = accessNow({ trial_started: null, unlocked: false, asks_first: true }, at(BEGAN));
  expect(android).not.toHaveProperty('asks_first');
  expect(iphone).toMatchObject({ state: 'unstarted', asks_first: true });
  expect([decide(android, 'POST', '/api/projects'), decide(iphone, 'POST', '/api/projects')]).toEqual(['start', 'ask']);
  // Reading, the free kitchen, finishing and backups never ask.
  expect([decide(iphone, 'GET', '/api/projects'), decide(iphone, 'POST', '/api/kitchen/recipes'), decide(iphone, 'POST', '/api/things/upkeep/4/done'), decide(iphone, 'POST', '/api/device/backup')]).toEqual(['go', 'go', 'go', 'go']);
  // Once started, ended or unlocked it is the same everywhere.
  for (const [held, now] of [[{ trial_started: BEGAN, unlocked: false }, '2046-03-05T00:00:00Z'], [{ trial_started: BEGAN, unlocked: false }, '2046-06-01T00:00:00Z'], [{ trial_started: null, unlocked: true }, BEGAN]] as const) {
    expect(accessNow({ ...held, asks_first: true }, at(now))).toEqual(accessNow(held, at(now)));
  }
});
