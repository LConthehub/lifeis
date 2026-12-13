/**
 * Webhooks (/api/webhooks), and the hook that tells them about each change (core/src/webhooks.ts says what is sent).
 *
 * `withHooks` goes over the whole address list once: after an address that changes something answers without a
 * problem, the change is announced, after the answer, so a slow webhook never slows Life Is. The same list serves the
 * server and the phone app (there, only while the app is open).
 */
import { announce, webhooks, type Db, type Fetcher } from '../../core/src/index.ts';
import { read, type Body, type Context, type Route } from './http.ts';
import { aboutGuns } from './apiReach.ts';

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID)}$`);

/** Announces each change that went through. Errors are only written down: a webhook never stops a change. */
export function withHooks(db: Db, fetcher: Fetcher | undefined, routes: Route[], onError: (problem: unknown) => void = console.error): Route[] {
  return routes.map((route) => {
    const [method, pattern, handler] = route;
    if (method === 'GET') return route;
    return [method, pattern, async (c: Context) => {
      // A gun or ammunition is never announced, so it is looked up before the change (a deleted one is gone after).
      const guns = await aboutGuns(db, method, c.path, c.query, c.body);
      const reply = await handler(c);
      const status = reply.status ?? 200;
      if (status < 400 && !guns) {
        const made = reply.json && typeof reply.json === 'object' && !Array.isArray(reply.json) && typeof (reply.json as { id?: unknown }).id === 'number' ? (reply.json as { id: number }).id : null;
        const id = c.id || (status === 201 ? made : null) || null;
        setTimeout(() => {
          announce(db, fetcher, { by: c.user.id, method, path: c.path, status, id, now: new Date() }).catch(onError);
        }, 0);
      }
      return reply;
    }] as Route;
  });
}

const hookFrom = (body: Body) => ({
  ...(Object.hasOwn(body, 'name') ? { name: read.maybeText(body, 'name') } : {}),
  ...(Object.hasOwn(body, 'url') ? { url: read.text(body, 'url') } : {}),
  ...(Object.hasOwn(body, 'areas') ? { areas: read.texts(body, 'areas') } : {}),
  ...(Object.hasOwn(body, 'whole_house') ? { whole_house: read.yesNo(body, 'whole_house') } : {}),
  ...(Object.hasOwn(body, 'on') ? { on: read.yesNo(body, 'on') } : {}),
});

/** Settings > Your own tools > Webhooks: each adult's own. */
export function webhookRoutes(db: Db, fetcher: Fetcher | undefined): Route[] {
  const mine = (c: Context) => webhooks(db, c.user.id, () => c.clock(), fetcher);
  return [
    ['GET', at('webhooks'), async (c) => ({ json: { ...await mine(c).list(), can_send: Boolean(fetcher) } })],
    ['POST', at('webhooks'), async (c) => ({ status: 201, json: await mine(c).make(hookFrom(c.body)) })],
    ['PUT', at('webhooks/:id'), async (c) => ({ json: await mine(c).change(c.id, hookFrom(c.body)) })],
    ['POST', at('webhooks/:id/secret'), async (c) => ({ json: await mine(c).newSecret(c.id) })],
    ['POST', at('webhooks/:id/test'), async (c) => ({ json: await mine(c).test(c.id) })],
    ['DELETE', at('webhooks/:id'), async (c) => { await mine(c).remove(c.id); return { json: { ok: true } }; }],
  ];
}
