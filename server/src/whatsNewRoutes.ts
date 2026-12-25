/** The addresses for "What's new" after an update (/api/whats-new). Adults only; what it keeps is core/'s whatsNew.ts. */
import { whatsNew, type Db } from '../../core/src/index.ts';
import { read, type Route } from './http.ts';

export function whatsNewRoutes(db: Db): Route[] {
  return [
    ['GET', /^\/api\/whats-new$/, async (c) => ({ json: await whatsNew(db, c.user.id).view() })],
    ['PUT', /^\/api\/whats-new$/, async (c) => ({ json: await whatsNew(db, c.user.id).seen(read.text(c.body, 'last')) })],
  ];
}
