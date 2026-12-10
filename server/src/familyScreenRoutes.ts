/**
 * The family screen's addresses (/api/family-screen): what each one does is core/'s familyScreen.ts, and who may
 * reach them is server/src/kinds.ts (only a family screen sign-in, and a family screen reaches nothing else).
 *
 * Only in a Life Is someone hosts: the phone app keeping its data on the phone has no family screen.
 */
import { familyScreen, type Db, type Fetcher } from '../../core/src/index.ts';
import { read, Refusal, type Context, type Route } from './http.ts';

export function familyScreenRoutes(db: Db, options: { fetcher?: Fetcher }): Route[] {
  const screen = (c: Context) => {
    if (c.user.kind !== 'family') throw new Refusal(403, 'This is only for a family screen.');
    return familyScreen(db, c.user.id, c.clock, options.fetcher);
  };
  return [
    // Everything the screen shows at once: its name, the week, the grocery list and (when turned on) the weather.
    ['GET', /^\/api\/family-screen$/, async (c) => {
      const s = screen(c);
      const week = await s.week(7);
      return { json: { name: c.user.name, today: week.today, lines: week.lines, groceries: await s.groceries(), weather: await s.weather() } };
    }],
    // Where is it? A thing or a title by name, with the place it is kept.
    ['GET', /^\/api\/family-screen\/find$/, async (c) => ({ json: await screen(c).find(c.query.get('q') ?? '') })],
    ['POST', /^\/api\/family-screen\/grocery$/, async (c) => {
      const label = read.text(c.body, 'label').trim();
      if (!label) throw new Refusal(400, 'Type what to add.');
      if (label.length > 80) throw new Refusal(400, 'Keep it shorter: 80 letters at most.');
      return { status: 201, json: await screen(c).addGrocery(label) };
    }],
    ['POST', /^\/api\/family-screen\/grocery\/(\d{1,15})\/tick$/, async (c) => ({ json: await screen(c).tickGrocery(c.id, read.yesNo(c.body, 'done', true)) })],
  ];
}
