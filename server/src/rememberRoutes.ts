/**
 * The addresses for a home that remembers: the story of one thing, recipe, project, plan or pet. What they do is core/'s
 * story.ts. Each answers only for the signed-in person, with what that person can already see on the page itself.
 * An API key reaches none of them: they are in no part a key can be given.
 */
import { storyOf, TIE_KINDS, type Db } from '../../core/src/index.ts';
import type { Route } from './http.ts';

const ID = '([0-9]{1,15})';

export function rememberRoutes(db: Db): Route[] {
  return [
    // /api/story/thing/12: the kind is the third part of the address, the id the last.
    ['GET', new RegExp(`^/api/story/(?:${TIE_KINDS.join('|')})/${ID}$`), async (c) => ({ json: await storyOf(db, c.user.id, c.path.split('/')[3], c.id, c.clock) })],
  ];
}
