/**
 * Use Life Is from your AI app: the addresses.
 *
 * - /api/connector, for the person signed in (session cookie, the usual checks): the switch for the household, their
 *   connections and log, and the approval page's two questions (what is this app asking, and yes or no).
 * - The public addresses, outside /api and never reading the session cookie: the sign-in documents (/.well-known/...),
 *   registering an app (/oauth/register), swapping a code or refresh token (/oauth/token), and /mcp itself (MCP over
 *   Streamable HTTP: stateless, plain JSON answers). They answer only while the household switch is on, and never in the demo.
 * What an AI app may see and do is core/'s connector.ts; the sign-in is connectorAuth.ts.
 */
import type { IncomingMessage } from 'node:http';
import {
  callToolFull, CONNECTOR_ADDS, CONNECTOR_ADDS_MORE,CONNECTOR_NEVER, CONNECTOR_SECTIONS, CONNECTOR_SERVICE, connectionTools, connector, connectorInstructions, householdOn, isLocalAddress, Problem, UNUSED_DAYS,
  type Db, type Live,
} from '../../core/src/index.ts';
import type { Clock } from './auth.ts';
import * as sign from './connectorAuth.ts';
import { randomBytes } from 'node:crypto';
import { stickerLine, stickerSheetPdf } from './stickerSheet.ts';
import { read, Refusal, type Body, type Context, type Reply, type Route } from './http.ts';

const ID = '(\\d{1,15})';
const VERSION = '0.5.0';
const MAX_OAUTH_BODY = 64 * 1024;
const MAX_MCP_BODY = 1024 * 1024;
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const sent = (body: Body, name: string) => Object.hasOwn(body, name);

/** Whether an AI app out on the internet could reach this address. Looks at the address only; never contacts anything. */
export function reachOf(origin: string | undefined): { ok: boolean; why: string | null } {
  if (!origin || !origin.startsWith('https://')) return { ok: false, why: 'AI apps only connect to addresses that start with https://.' };
  if (isLocalAddress(origin)) return { ok: false, why: "This Life Is is only on your home network, so an AI app on the internet can't reach it." };
  return { ok: true, why: null };
}

/** The redirect an app is sent back to: its own address with what it needs added, and anything already in it kept. */
function redirectWith(redirectUri: string, extra: Record<string, string | null>): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries(extra)) if (value) url.searchParams.set(name, value);
  return url.toString();
}

// ---------- for the person signed in ----------

export function connectorRoutes(db: Db, tools: { clock: Clock; demo: boolean }): Route[] {
  const mine = (c: Context) => connector(db, c.user.id, c.clock);
  const state = async (c: Context) => ({
    ...await mine(c).status(),
    available: !tools.demo,
    is_admin: c.user.is_admin,
    address: c.origin ? `${c.origin}/mcp` : '',
    reach: reachOf(c.origin),
  });
  const notDemo = () => { if (tools.demo) throw new Refusal(403, "AI apps can't connect to the demo: everyone shares it"); };
  const mustBeOn = async () => {
    notDemo();
    if (!(await householdOn(db))) throw new Refusal(403, "The person in charge of this Life Is hasn't turned this on.");
  };
  /** The mcp address (or the plain address) this app says it wants a token for. Anything else is not this Life Is. */
  const checkResource = (c: Context, resource: string | null) => {
    if (resource && c.origin && resource !== `${c.origin}/mcp` && resource !== c.origin) throw new Refusal(400, "That AI app asked for a different address than this one. Nothing was shared.");
  };
  const asked = (body: Body | URLSearchParams) => {
    const get = (name: string) => body instanceof URLSearchParams ? body.get(name) : read.maybeText(body, name);
    return { client_id: get('client_id'), redirect_uri: get('redirect_uri'), code_challenge: get('code_challenge'), code_challenge_method: get('code_challenge_method'),
      state: get('state'), resource: get('resource') };
  };

  return [
    ['GET', /^\/api\/connector$/, async (c) => ({ json: await state(c) })],
    ['PUT', /^\/api\/connector\/household$/, async (c) => {
      notDemo();
      await mine(c).setHousehold(read.yesNo(c.body, 'on'), c.user.is_admin);
      return { json: await state(c) };
    }],
    ['PUT', new RegExp(`^/api/connector/connections/${ID}$`), async (c) => {
      notDemo();
      await mine(c).update(c.id, {
        ...(sent(c.body, 'name') ? { name: read.maybeText(c.body, 'name') } : {}),
        ...(sent(c.body, 'sections') ? { sections: read.texts(c.body, 'sections') } : {}),
        ...(sent(c.body, 'may_add') ? { may_add: read.yesNo(c.body, 'may_add') } : {}),
        ...(sent(c.body, 'may_change_pantry') ? { may_change_pantry: read.yesNo(c.body, 'may_change_pantry') } : {}),
        ...(sent(c.body, 'may_tidy_groceries') ? { may_tidy_groceries: read.yesNo(c.body, 'may_tidy_groceries') } : {}),
        ...(sent(c.body, 'may_trash_pantry') ? { may_trash_pantry: read.yesNo(c.body, 'may_trash_pantry') } : {}),
        ...(sent(c.body, 'may_change_wishlist') ? { may_change_wishlist: read.yesNo(c.body, 'may_change_wishlist') } : {}),
        ...(sent(c.body, 'may_edit') ? { may_edit: read.yesNo(c.body, 'may_edit') } : {}),
        ...(sent(c.body, 'may_remove') ? { may_remove: read.yesNo(c.body, 'may_remove') } : {}),
      });
      return { json: await state(c) };
    }],
    ['DELETE', new RegExp(`^/api/connector/connections/${ID}$`), async (c) => {
      await mine(c).cutOff(c.id);
      return { json: await state(c) };
    }],
    ['POST', new RegExp(`^/api/connector/log/${ID}/undo$`), async (c) => {
      notDemo();
      await mine(c).undo(c.id);
      return { json: await state(c) };
    }],

    // What the approval page shows before the person says yes or no.
    ['GET', /^\/api\/connector\/request$/, async (c) => {
      await mustBeOn();
      const q = asked(c.query);
      if (q.client_id === null && q.redirect_uri === null) throw new Refusal(400, "This page opens from an AI app. Start from the app's settings.");
      const client = await sign.checkAsking(db, q);
      sign.checkChallenge(q);
      checkResource(c, q.resource);
      return { json: {
        app_name: client.name, goes_to: new URL(q.redirect_uri!).host, suggested_name: client.name,
        sections: CONNECTOR_SECTIONS, never: CONNECTOR_NEVER, adds: CONNECTOR_ADDS, adds_more: CONNECTOR_ADDS_MORE, service: CONNECTOR_SERVICE, unused_days: UNUSED_DAYS,
      } };
    }],
    ['POST', /^\/api\/connector\/allow$/, async (c) => {
      await mustBeOn();
      const q = asked(c.body);
      checkResource(c, q.resource);
      const code = await sign.makeCode(db, c.user.id,
        { client_id: q.client_id ?? '', redirect_uri: q.redirect_uri ?? '', code_challenge: q.code_challenge ?? '', code_challenge_method: q.code_challenge_method ?? '' },
        { name: read.maybeText(c.body, 'name'), sections: read.texts(c.body, 'sections'), may_add: read.yesNo(c.body, 'may_add', false), may_trash_pantry: read.yesNo(c.body, 'may_trash_pantry', true) }, c.clock);
      return { json: { redirect: redirectWith(q.redirect_uri!, { code, state: q.state }) } };
    }],
    ['POST', /^\/api\/connector\/deny$/, async (c) => {
      notDemo();
      const q = asked(c.body);
      await sign.checkAsking(db, q);
      return { json: { redirect: redirectWith(q.redirect_uri!, { error: 'access_denied', state: q.state }) } };
    }],
  ];
}

// ---------- the public addresses ----------

const PUBLIC = /^\/(\.well-known\/oauth-(protected-resource(\/mcp)?|authorization-server)|oauth\/(register|token)|mcp|register|token|authorize|connector-file\/[0-9a-f]{32}\.pdf)$/;
/**
 * The addresses the open standard falls back to when an app does not use the ones named in the sign-in documents
 * (Claude does, at times). Each does exactly what Life Is's own address does.
 */
const FALLBACK: Record<string, string> = { '/register': '/oauth/register', '/token': '/oauth/token' };
const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id', 'Access-Control-Expose-Headers': 'WWW-Authenticate',
};
const HEADERS: Record<string, string> = { ...CORS, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

async function readRaw(req: IncomingMessage, most: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > most) throw new Refusal(413, "That's too much to send at once");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** What an OAuth address was sent: a form (the usual) or JSON, as text values. */
async function readOAuth(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text: string;
  try { text = await readRaw(req, MAX_OAUTH_BODY); } catch (problem) {
    if (problem instanceof Refusal) throw new sign.OAuthError('invalid_request', problem.message, problem.status);
    throw problem;
  }
  if (!text.trim()) return {};
  if (String(req.headers['content-type'] ?? '').toLowerCase().includes('application/json')) {
    try {
      const data: unknown = JSON.parse(text);
      if (typeof data === 'object' && data !== null && !Array.isArray(data)) return data as Record<string, unknown>;
    } catch { /* said below */ }
    throw new sign.OAuthError('invalid_request', "That couldn't be read");
  }
  return Object.fromEntries(new URLSearchParams(text));
}
const textOf = (body: Record<string, unknown>, name: string) => typeof body[name] === 'string' ? body[name] as string : undefined;

const rpcError = (id: unknown, code: number, message: string, status = 200): Reply =>
  ({ status, json: { jsonrpc: '2.0', id: id ?? null, error: { code, message } } });

/** How long a sticker sheet's link works, and how many are kept at once. The sheets are kept in memory only. */
const FILE_MINUTES = 60;
const FILES_KEPT = 20;

export type PublicAddresses = {
  owns(path: string): boolean;
  answer(req: IncomingMessage, path: string, where: { ip: string; origin: string | undefined }): Promise<Reply>;
};

export function connectorPublic(db: Db, tools: { clock: Clock; demo: boolean; onError?: (problem: unknown) => void }): PublicAddresses {
  const { clock } = tools;
  const json = (value: unknown, status = 200): Reply => ({ status, json: value });
  /** Sticker sheets made for an AI app, under a code nobody can guess. Gone after an hour or when the server restarts. */
  const files = new Map<string, { bytes: Uint8Array; until: number }>();
  const keepFile = (bytes: Uint8Array): string => {
    const now = clock().getTime();
    for (const [key, f] of files) if (f.until <= now) files.delete(key);
    while (files.size >= FILES_KEPT) files.delete(files.keys().next().value as string);
    const key = randomBytes(16).toString('hex');
    files.set(key, { bytes, until: now + FILE_MINUTES * 60_000 });
    return key;
  };

  async function mcp(req: IncomingMessage, ip: string, origin: string): Promise<Reply> {
    if (req.method !== 'POST') return { status: 405, headers: { Allow: 'POST' }, json: { detail: 'Method not allowed' } };
    const live = await sign.useToken(db, sign.bearerToken(req.headers.authorization), ip, clock);
    let message: unknown;
    try {
      message = JSON.parse(await readRaw(req, MAX_MCP_BODY));
    } catch (problem) {
      if (problem instanceof Refusal) return rpcError(null, -32600, problem.message, problem.status);
      return rpcError(null, -32700, "That couldn't be read", 400);
    }
    if (Array.isArray(message)) return rpcError(null, -32600, 'Send one message at a time', 400);
    if (typeof message !== 'object' || message === null) return rpcError(null, -32600, 'That is not a message', 400);
    const { id, method, params } = message as { id?: unknown; method?: unknown; params?: unknown };
    // Notifications, and answers the app sends back, get no reply.
    if (typeof method !== 'string') return { status: 202 };
    if (method.startsWith('notifications/')) return { status: 202 };
    const ok = (result: unknown): Reply => ({ json: { jsonrpc: '2.0', id: id ?? null, result } });
    const given = (typeof params === 'object' && params !== null && !Array.isArray(params) ? params : {}) as Record<string, unknown>;
    switch (method) {
      case 'initialize': {
        const asked = typeof given.protocolVersion === 'string' ? given.protocolVersion : '';
        return ok({ protocolVersion: PROTOCOLS.includes(asked) ? asked : '2025-06-18', capabilities: { tools: {} },
          serverInfo: { name: 'Life Is', version: VERSION, title: 'Life Is', websiteUrl: 'https://lifeis.living',
            // The app's own icon, served by this same address (the pages folder is public). AI apps that read it show it.
            icons: origin ? [{ src: `${origin}/icon-192.png`, mimeType: 'image/png', sizes: ['192x192'] }, { src: `${origin}/icon-512.png`, mimeType: 'image/png', sizes: ['512x512'] }] : [] }, instructions: connectorInstructions(live) });
      }
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: connectionTools(live) });
      case 'tools/call': return ok(await call(live, given, origin));
      default: return rpcError(id, -32601, 'That method is not offered');
    }
  }

  async function call(live: Live, given: Record<string, unknown>, origin: string) {
    const name = given.name;
    const args = given.arguments ?? {};
    if (typeof name !== 'string' || typeof args !== 'object' || args === null || Array.isArray(args)) {
      return { content: [{ type: 'text', text: 'That tool call could not be read.' }], isError: true };
    }
    try {
      const done = await callToolFull(db, clock, live, name, args as Record<string, unknown>);
      if (!done.stickers) return { content: [{ type: 'text', text: done.text }] };
      if (!origin) throw new Problem(400, "Life Is doesn't know its own address here, so a sticker's code can't be made. Nothing was printed.");
      const st = done.stickers;
      const pdf = await stickerSheetPdf(st.items.map((i) => ({ name: i.name, line: stickerLine(i, st.show), address: `${origin}/t/${i.code}` })), st.size, { theme: st.theme, show: st.show, orientation: st.orientation });
      const link = `${origin}/connector-file/${keepFile(pdf)}.pdf`;
      return { content: [{ type: 'text', text: `${done.text} The sticker sheet is a PDF to print at actual size (100%, not "fit to page"): ${link} The link works for ${FILE_MINUTES} minutes. Anyone with the link can open the sheet, so share it only with the person. Each code opens the thing in their own Life Is, where only someone signed in can see it.` }] };
    } catch (problem) {
      if (problem instanceof Problem) return { content: [{ type: 'text', text: problem.message }], isError: true };
      // Anything unexpected is said in words too. Left as a bare failure, an AI app shows the person an empty error.
      (tools.onError ?? console.error)(problem);
      return { content: [{ type: 'text', text: `Life Is couldn't finish ${name} just now. Try again in a moment.` }], isError: true };
    }
  }

  async function answerOne(req: IncomingMessage, path: string, where: { ip: string; origin: string | undefined }): Promise<Reply> {
    const method = req.method ?? 'GET';
    const origin = where.origin ?? '';
    if (path === '/mcp') return mcp(req, where.ip, where.origin ?? '');
    // The page where the person says yes is /connect; an app that goes to /authorize is sent there with what it asked.
    if (path === '/authorize') {
      if (method !== 'GET' && method !== 'HEAD') return { status: 405, json: { detail: 'Method not allowed' } };
      const asked = req.url ?? '';
      const query = asked.includes('?') ? asked.slice(asked.indexOf('?')).slice(0, 4000) : '';
      return { status: 302, headers: { Location: `/connect${query}` } };
    }
    path = FALLBACK[path] ?? path;
    const wrongMethod = (): Reply => ({ status: 405, json: { detail: 'Method not allowed' } });
    if (path.startsWith('/.well-known/')) {
      if (method !== 'GET' && method !== 'HEAD') return wrongMethod();
      if (path === '/.well-known/oauth-authorization-server') {
        return json({
          issuer: origin, authorization_endpoint: `${origin}/connect`, token_endpoint: `${origin}/oauth/token`, registration_endpoint: `${origin}/oauth/register`,
          response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
        });
      }
      return json({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ['header'] });
    }
    if (path.startsWith('/connector-file/')) {
      if (method !== 'GET') return wrongMethod();
      const f = files.get(path.slice('/connector-file/'.length, -'.pdf'.length));
      if (!f || f.until <= clock().getTime()) return { status: 404, json: { detail: 'That sticker sheet is gone. Ask for it again.' } };
      return { body: f.bytes, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="life-is-stickers.pdf"' } };
    }
    if (method !== 'POST') return wrongMethod();
    const body = await readOAuth(req);
    if (path === '/oauth/register') {
      const made = await sign.registerClient(db, body, where.ip, clock);
      return json({ ...made, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }, 201);
    }
    const grant = textOf(body, 'grant_type');
    if (grant === 'authorization_code') {
      return json(await sign.exchangeCode(db, { code: textOf(body, 'code'), code_verifier: textOf(body, 'code_verifier'),
        client_id: textOf(body, 'client_id'), redirect_uri: textOf(body, 'redirect_uri') }, where.ip, clock));
    }
    if (grant === 'refresh_token') {
      return json(await sign.refresh(db, { refresh_token: textOf(body, 'refresh_token'), client_id: textOf(body, 'client_id') }, where.ip, clock));
    }
    throw new sign.OAuthError(grant === undefined ? 'invalid_request' : 'unsupported_grant_type', grant === undefined ? 'grant_type is needed' : 'Only authorization_code and refresh_token are offered');
  }

  return {
    owns: (path) => PUBLIC.test(path),
    async answer(req, path, where) {
      let reply: Reply;
      if (req.method === 'OPTIONS') {
        reply = { status: 204 };
      } else if (tools.demo || !(await householdOn(db))) {
        // While the switch is off nothing here answers, /mcp included: a stranger can't tell this Life Is from one without it.
        reply = { status: 404, json: { detail: 'Not found' } };
      } else {
        try {
          reply = await answerOne(req, path, where);
        } catch (problem) {
          if (problem instanceof sign.OAuthError) {
            reply = { status: problem.status, json: { error: problem.code, error_description: problem.message } };
          } else if (problem instanceof Refusal || problem instanceof Problem) {
            const status = problem.status;
            reply = { status, json: path === '/mcp' ? { error: status === 401 ? 'invalid_token' : 'error', error_description: problem.message } : { detail: problem.message } };
            if (path === '/mcp' && status === 401) {
              reply.headers = { 'WWW-Authenticate': `Bearer resource_metadata="${where.origin ?? ''}/.well-known/oauth-protected-resource/mcp"` };
            }
          } else {
            throw problem;
          }
        }
      }
      return { ...reply, headers: { ...HEADERS, ...reply.headers } };
    },
  };
}
