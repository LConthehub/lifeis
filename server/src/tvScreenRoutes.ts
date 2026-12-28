/**
 * The TV screen's one address (/api/tv-screen/snapshot): the copy of the week and the grocery list that the page locks
 * and sends to a paired TV (frontend/src/tvScreen.js). What goes in it is core/'s tvScreen.ts. Adults only.
 * Answers in the phone app too, from the same file, so someone with no server can feed a TV.
 */
import { tvSnapshot, TV_SCREEN_SENDS } from '../../core/src/index.ts';
import { type Db } from '../../core/src/index.ts';
import type { Route } from './http.ts';

export function tvScreenRoutes(db: Db): Route[] {
  return [
    ['GET', /^\/api\/tv-screen\/snapshot$/, async (c) => ({ json: { ...(await tvSnapshot(db, c.user.id, c.clock)), sends: TV_SCREEN_SENDS } })],
  ];
}
