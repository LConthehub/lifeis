/**
 * Single sign-on: signing in to a Life Is you host through your own sign-in provider (Authentik, Authelia, Pocket ID,
 * Keycloak or any other that speaks OpenID Connect). The password sign-in keeps working beside it.
 *
 * Off until the admin turns it on in Settings, like every outside connection. Then:
 *
 *   1. The sign-in page asks POST /api/auth/sso/begin. Life Is answers the provider's address to go to, with a random
 *      `state`, a `nonce` and a PKCE check, and sets a short cookie holding the same state, so the answer can only
 *      finish in the browser that started it.
 *   2. The provider signs the person in, its own way, and sends the browser back to GET /api/auth/sso/callback with
 *      a one-time code.
 *   3. Life Is trades that code at the provider for an ID token, checks its signature, who issued it, who it is for,
 *      when it ends and the nonce, and asks the provider's "userinfo" address for the person's name and username.
 *   4. The provider's id for the person (issuer + subject) finds their Life Is account, and a session opens.
 *
 * Who gets in the first time is the admin's choice:
 *   - `added`: only people who already have a Life Is account. Each links their own from Settings, signed in with
 *     their password. Matching a first sign-in to an account by username happens only if the admin has checked "my
 *     provider controls usernames" (off by default): many providers let people change their own username. Accounts that
 *     are already linked keep working either way.
 *   - `make`: anyone the provider lets in gets an account of their own, as an adult in the household.
 * A match by username never takes an admin's account, one that is already linked, or one with two-step sign-in or a
 * passkey: those link themselves, from Settings. So a provider account that renames itself can't take them over.
 *
 * The link is kept with the person's settings (user_settings, key `sso_link`), so there is no new table. The
 * provider's client secret is kept sealed, like the other saved secrets.
 */
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify, type KeyObject } from 'node:crypto';
import { atomic, type Db, type Queries, type Fetcher, type Sealer } from '../../core/src/index.ts';
import { NAME_SETTING } from '../../core/src/displayName.ts';
import * as auth from './auth.ts';
import { read, Refusal, type Context, type Reply, type Route } from './http.ts';
import { makeChallenge, takeChallenge } from './secondStep.ts';

export const SETTING = 'single_sign_on';
export const LINK = 'sso_link';
export const BINDING_COOKIE = 'lifeis_sso';
export const CALLBACK_PATH = '/api/auth/sso/callback';
const MINUTES = 10;
const CACHE_MS = 10 * 60_000;
/** Seconds a provider's clock may be off from this computer's. */
const SKEW = 120;

export type SsoTools = { fetcher: Fetcher; sealer: Sealer };

export type Config = {
  on: boolean;
  /** The provider's address, as its discovery document gives it. */
  issuer: string;
  client_id: string;
  /** The client secret, sealed. Null for a public client (PKCE only). */
  secret: string | null;
  /** This Life Is's own web address, as people open it. The callback is built from it. */
  address: string;
  /** Who gets in the first time: only people already added, or anyone the provider lets in. */
  newcomers: 'added' | 'make';
  /** The button's words: "Sign in with <label>". */
  label: string;
  /**
   * The admin says their provider controls usernames (nobody can pick or change the one they sign in with). Only then is a
   * first sign-in matched to an existing account by username. Off when missing, so setups made before this stay off.
   */
  trust_usernames?: boolean;
};

/** What single sign-on sends, and to whom. Shown before it is turned on, and in "What this app sends". */
export const sendsFor = (issuer: string | null) =>
  `When someone signs in with it, Life Is asks your sign-in provider${issuer ? ` (${issuer})` : ''} who they are. It sends the one-time code from that sign-in, this Life Is's client ID and secret, and its own web address to send people back to. The provider answers with their ID there, name, username and email. Nothing else is sent, and nothing is sent while it is off.`;

/** Why a sign-in through the provider didn't finish. The page shows the words for the code; nothing else comes back from the address. */
export const PROBLEMS: Record<string, string> = {
  off: 'Single sign-on is off. Sign in with your password.',
  stale: 'That sign-in took too long or was started in another browser. Try again.',
  provider: "Your sign-in provider didn't let that sign-in finish. Try again, or sign in with your password.",
  unreachable: "Life Is couldn't reach your sign-in provider. Try again in a moment, or sign in with your password.",
  checks: "Life Is couldn't check the answer from your sign-in provider, so you weren't signed in. Ask the admin to check the single sign-on settings.",
  not_added: "There's no Life Is account for you yet. Ask the admin to add you, then sign in.",
  taken: 'That sign-in provider account is already linked to someone else here.',
  linked: 'Your sign-in provider account is linked. Next time, you can sign in with it.',
  ended: 'This sign-in has ended. Ask an adult in your household to turn it back on.',
};

// ---------- small helpers ----------

/** True for an account the provider made: its password_hash is a random marker that no password matches. */
async function noPassword(q: Queries, userId: number): Promise<boolean> {
  const row = await q.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [userId]);
  return Boolean(row?.password_hash.startsWith('sso$'));
}

const now = (clock: auth.Clock) => clock().toISOString().slice(0, 19) + '+00:00';
const b64url = (data: Buffer) => data.toString('base64url');
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest();

/** An http(s) address with nothing that could be a sign-in in it, or null. */
export function plainUrl(given: string): string | null {
  try {
    const url = new URL(given.trim());
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.hash) return null;
    return url.toString();
  } catch { return null; }
}
const noSlash = (address: string) => address.replace(/\/+$/, '');

/** Two strings equal, taking the same time whatever they hold. */
function same(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function configOf(db: Db): Promise<Config | null> {
  const row = await db.get<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', [SETTING]);
  if (!row?.value) return null;
  try {
    const c = JSON.parse(row.value) as Config;
    return typeof c.issuer === 'string' && typeof c.client_id === 'string' ? c : null;
  } catch { return null; }
}

async function saveConfig(db: Db, config: Config): Promise<void> {
  await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [SETTING, JSON.stringify(config)]);
}

/** The account a provider's person is linked to, if any. */
async function linkedUser(db: Db, link: string): Promise<number | null> {
  return (await db.get<{ user_id: number }>('SELECT user_id FROM user_settings WHERE key = ? AND value = ? ORDER BY user_id LIMIT 1', [LINK, link]))?.user_id ?? null;
}

/** A username Life Is accepts, made from what the provider calls the person, and not taken yet. */
async function freeUsername(db: Queries, wanted: string[]): Promise<string> {
  for (const said of wanted) {
    const base = said.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}._-]+/gu, '').slice(0, 44);
    if (base.length < 2 || !/[\p{L}\p{N}]/u.test(base)) continue;
    for (let n = 1; n < 100; n++) {
      const name = n === 1 ? base : `${base}-${n}`;
      if (!(await db.get('SELECT 1 AS taken FROM users WHERE username = ?', [name]))) return name;
    }
  }
  for (;;) {
    const name = `person-${randomBytes(3).toString('hex')}`;
    if (!(await db.get('SELECT 1 AS taken FROM users WHERE username = ?', [name]))) return name;
  }
}

// ---------- the provider ----------

type Discovery = {
  issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string;
  userinfo_endpoint?: string; token_endpoint_auth_methods_supported?: string[]; code_challenge_methods_supported?: string[];
};
type Jwk = { kty?: string; kid?: string; use?: string; alg?: string; [k: string]: unknown };

/** What the provider says about itself, and its signing keys: asked once and kept for ten minutes. */
export function providerCache(fetcher: Fetcher, clock: auth.Clock) {
  const found = new Map<string, { at: number; doc: Discovery }>();
  const keys = new Map<string, { at: number; keys: Jwk[] }>();

  async function getJson(url: string): Promise<unknown> {
    let answer;
    try { answer = await fetcher(url, { Accept: 'application/json' }); } catch { throw new Refusal(502, 'unreachable'); }
    if (answer.status !== 200) throw new Refusal(502, 'unreachable');
    try { return await answer.json(); } catch { throw new Refusal(502, 'unreachable'); }
  }

  return {
    /** The discovery document for an issuer. Its own `issuer` must be the one asked for (give or take a last slash). */
    async discover(issuer: string, fresh = false): Promise<Discovery> {
      const kept = found.get(issuer);
      if (!fresh && kept && clock().getTime() - kept.at < CACHE_MS) return kept.doc;
      const doc = await getJson(`${noSlash(issuer)}/.well-known/openid-configuration`) as Partial<Discovery> | null;
      const endpoints = ['authorization_endpoint', 'token_endpoint', 'jwks_uri'] as const;
      if (!doc || typeof doc.issuer !== 'string' || noSlash(doc.issuer) !== noSlash(issuer)
        || endpoints.some((e) => typeof doc[e] !== 'string' || !plainUrl(doc[e]!))
        || (doc.userinfo_endpoint !== undefined && (typeof doc.userinfo_endpoint !== 'string' || !plainUrl(doc.userinfo_endpoint)))) {
        throw new Refusal(502, 'checks');
      }
      found.set(issuer, { at: clock().getTime(), doc: doc as Discovery });
      return doc as Discovery;
    },
    /** The provider's public keys. Asked again (once) when a token names a key that isn't among them. */
    async keys(jwksUri: string, fresh = false): Promise<Jwk[]> {
      const kept = keys.get(jwksUri);
      if (!fresh && kept && clock().getTime() - kept.at < CACHE_MS) return kept.keys;
      const set = await getJson(jwksUri) as { keys?: unknown } | null;
      const list = Array.isArray(set?.keys) ? (set!.keys as Jwk[]).filter((k) => k && typeof k === 'object') : [];
      keys.set(jwksUri, { at: clock().getTime(), keys: list });
      return list;
    },
  };
}
export type ProviderCache = ReturnType<typeof providerCache>;

// ---------- checking an ID token ----------

const HASHES: Record<string, string> = { '256': 'sha256', '384': 'sha384', '512': 'sha512' };

/** Whether `signature` over `data` is right for this algorithm and key. Only the usual OpenID Connect ones; never "none". */
function signedRight(alg: string, data: Buffer, signature: Buffer, key: KeyObject | Buffer): boolean {
  try {
    const bits = alg.slice(2);
    if (/^HS(256|384|512)$/.test(alg) && Buffer.isBuffer(key)) {
      const expected = createHmac(HASHES[bits]!, key).update(data).digest();
      return expected.length === signature.length && timingSafeEqual(expected, signature);
    }
    if (Buffer.isBuffer(key)) return false;
    if (/^RS(256|384|512)$/.test(alg)) return verify(HASHES[bits]!, data, key, signature);
    if (/^PS(256|384|512)$/.test(alg)) return verify(HASHES[bits]!, data, { key, padding: 6 /* RSA_PKCS1_PSS_PADDING */, saltLength: Number(bits) / 8 }, signature);
    if (/^ES(256|384|512)$/.test(alg)) return verify(HASHES[bits]!, data, { key, dsaEncoding: 'ieee-p1363' }, signature);
    if (alg === 'EdDSA') return verify(null, data, key, signature);
  } catch { /* a key or signature that can't be read is simply wrong */ }
  return false;
}

export type Claims = { sub: string; [k: string]: unknown };

/**
 * Checks an ID token as OpenID Connect says to: a signature from the provider's own keys (or, for HS256, the client
 * secret), from this issuer, for this client, not ended, and carrying the nonce this sign-in was started with.
 */
export async function checkIdToken(token: string, expect: { issuer: string; clientId: string; secret: string | null; nonce: string; jwksUri: string },
  cache: ProviderCache, clock: auth.Clock): Promise<Claims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Refusal(401, 'checks');
  let header: { alg?: unknown; kid?: unknown };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8'));
  } catch { throw new Refusal(401, 'checks'); }
  const alg = typeof header.alg === 'string' ? header.alg : '';
  if (!/^(RS|PS|ES|HS)(256|384|512)$|^EdDSA$/.test(alg)) throw new Refusal(401, 'checks');
  const data = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const signature = Buffer.from(parts[2]!, 'base64url');

  let good = false;
  if (alg.startsWith('HS')) {
    good = Boolean(expect.secret) && signedRight(alg, data, signature, Buffer.from(expect.secret!, 'utf8'));
  } else {
    const kid = typeof header.kid === 'string' ? header.kid : null;
    const fits = (k: Jwk) => (kid === null || k.kid === kid) && (k.use === undefined || k.use === 'sig') && (k.alg === undefined || k.alg === alg)
      && (alg.startsWith('ES') ? k.kty === 'EC' : alg === 'EdDSA' ? k.kty === 'OKP' : k.kty === 'RSA');
    let candidates = (await cache.keys(expect.jwksUri)).filter(fits);
    // A provider that has just changed its keys: ask once more.
    if (candidates.length === 0) candidates = (await cache.keys(expect.jwksUri, true)).filter(fits);
    for (const jwk of candidates) {
      let key: KeyObject;
      try { key = createPublicKey({ key: jwk as never, format: 'jwk' }); } catch { continue; }
      if (signedRight(alg, data, signature, key)) { good = true; break; }
    }
  }
  if (!good) throw new Refusal(401, 'checks');

  const at = clock().getTime() / 1000;
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (typeof claims.iss !== 'string' || noSlash(claims.iss) !== noSlash(expect.issuer)) throw new Refusal(401, 'checks');
  if (!audience.includes(expect.clientId)) throw new Refusal(401, 'checks');
  if (claims.azp !== undefined && claims.azp !== expect.clientId) throw new Refusal(401, 'checks');
  // With more than one audience, the token must say which one it was handed to (OpenID Connect Core, 2).
  if (audience.length > 1 && claims.azp !== expect.clientId) throw new Refusal(401, 'checks');
  if (typeof claims.nbf === 'number' && claims.nbf - SKEW > at) throw new Refusal(401, 'checks');
  if (typeof claims.exp !== 'number' || claims.exp + SKEW < at) throw new Refusal(401, 'checks');
  if (typeof claims.iat === 'number' && claims.iat - SKEW > at) throw new Refusal(401, 'checks');
  if (typeof claims.nonce !== 'string' || !same(claims.nonce, expect.nonce)) throw new Refusal(401, 'checks');
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw new Refusal(401, 'checks');
  return claims as Claims;
}

// ---------- the addresses ----------

type Pending = { nonce: string; verifier: string; link: number | null; redirect: string; issuer: string; client_id: string };

export function singleSignOnRoutes(db: Db, options: { tools?: SsoTools; demo: boolean; clock: auth.Clock;
  signIn: (c: Context, userId: number, method: string) => Promise<Record<string, string>>; }) {
  const { tools, clock } = options;
  const available = Boolean(tools) && !options.demo;
  const cache = tools ? providerCache(tools.fetcher, clock) : null;

  /** The config when single sign-on can be used now, or null. */
  async function live(): Promise<Config | null> {
    if (!available) return null;
    const config = await configOf(db);
    return config?.on ? config : null;
  }

  const bindingCookie = (c: Context, value: string, seconds: number) =>
    `${BINDING_COOKIE}=${value}; Max-Age=${seconds}; Path=/api/auth/sso; HttpOnly; SameSite=Lax${c.https ? '; Secure' : ''}`;

  /** Back to the pages, with a word for what happened. The page shows the sentence for that word, nothing else. */
  const back = (c: Context, where: '/' | '/settings/account', word?: string, headers: Record<string, string | string[]> = {}): Reply => ({
    status: 303,
    headers: { ...headers, Location: word ? `${where}?sso=${word}${where === '/settings/account' ? '#single-sign-on' : ''}` : where,
      'Set-Cookie': [...([] as string[]).concat(headers['Set-Cookie'] ?? []), bindingCookie(c, '', 0)] },
  });

  async function trade(config: Config, doc: Discovery, code: string, pending: Pending): Promise<{ claims: Claims; accessToken: string | null }> {
    const secret = config.secret ? tools!.sealer.unseal(config.secret) : null;
    if (config.secret && secret === null) throw new Refusal(500, 'checks');
    const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: pending.redirect, code_verifier: pending.verifier });
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
    const methods = doc.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
    if (secret && methods.includes('client_secret_basic')) {
      headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(config.client_id)}:${encodeURIComponent(secret)}`, 'utf8').toString('base64')}`;
    } else {
      form.set('client_id', config.client_id);
      if (secret) form.set('client_secret', secret);
    }
    let answer;
    try { answer = await tools!.fetcher(doc.token_endpoint, headers, { method: 'POST', body: form.toString(), noRedirect: true }); } catch { throw new Refusal(502, 'unreachable'); }
    if (answer.status !== 200) throw new Refusal(401, 'provider');
    let said: { id_token?: unknown; access_token?: unknown };
    try { said = await answer.json() as typeof said; } catch { throw new Refusal(401, 'checks'); }
    if (typeof said?.id_token !== 'string') throw new Refusal(401, 'checks');
    const claims = await checkIdToken(said.id_token, { issuer: doc.issuer, clientId: config.client_id, secret, nonce: pending.nonce, jwksUri: doc.jwks_uri }, cache!, clock);
    return { claims, accessToken: typeof said.access_token === 'string' ? said.access_token : null };
  }

  /** The person's name and username, from the userinfo address when the ID token doesn't carry them. Only for the same person. */
  async function moreAbout(doc: Discovery, claims: Claims, accessToken: string | null): Promise<Record<string, unknown>> {
    if (!doc.userinfo_endpoint || !accessToken) return claims;
    try {
      const answer = await tools!.fetcher(doc.userinfo_endpoint, { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' });
      if (answer.status !== 200) return claims;
      const info = await answer.json() as Record<string, unknown> | null;
      if (!info || info.sub !== claims.sub) return claims;
      return { ...info, ...claims };
    } catch { return claims; }
  }

  const routes: Route[] = [
    // What a person sees in Settings: whether it is on, the button's words, and whether their own account is linked.
    // The admin also gets the settings (never the secret: only whether one is kept), and the address to give the provider.
    ['GET', /^\/api\/auth\/sso$/, async (c) => {
      const config = available ? await configOf(db) : null;
      const linked = Boolean(await db.get('SELECT 1 AS one FROM user_settings WHERE user_id = ? AND key = ?', [c.user.id, LINK]));
      const address = config?.address ?? (c.origin ?? '');
      return { json: {
        available, on: Boolean(available && config?.on), label: config?.label ?? null, linked, has_password: !(await noPassword(db, c.user.id)),
        sends: sendsFor(config?.issuer ?? null),
        ...(c.user.is_admin && available ? { settings: {
          issuer: config?.issuer ?? '', client_id: config?.client_id ?? '', has_secret: Boolean(config?.secret), address,
          callback: address ? `${noSlash(address)}${CALLBACK_PATH}` : '', newcomers: config?.newcomers ?? 'added', label: config?.label ?? '', trust_usernames: config?.trust_usernames === true,
        } } : {}),
      } };
    }],

    // The admin sets it up, turns it on or off. Turning it on asks the provider about itself first, so a typo shows now.
    ['PUT', /^\/api\/auth\/sso$/, async (c) => {
      if (!available) throw new Refusal(403, "Single sign-on isn't offered here.");
      if (!c.user.is_admin) throw new Refusal(403, 'Only the admin can change single sign-on.');
      const was = await configOf(db);
      const on = read.yesNo(c.body, 'on', false);
      const issuerGiven = (read.maybeText(c.body, 'issuer') ?? was?.issuer ?? '').trim();
      const clientId = (read.maybeText(c.body, 'client_id') ?? was?.client_id ?? '').trim();
      const addressGiven = (read.maybeText(c.body, 'address') ?? was?.address ?? c.origin ?? '').trim();
      const newcomers = read.maybeText(c.body, 'newcomers') ?? was?.newcomers ?? 'added';
      const label = (read.maybeText(c.body, 'label') ?? was?.label ?? '').trim().slice(0, 30);
      const trustUsernames = Object.hasOwn(c.body, 'trust_usernames') ? read.yesNo(c.body, 'trust_usernames') : was?.trust_usernames === true;
      const secretGiven = read.maybeText(c.body, 'client_secret');
      const forgetSecret = read.yesNo(c.body, 'no_secret', false);
      if (newcomers !== 'added' && newcomers !== 'make') throw new Refusal(400, 'Choose who can get in the first time.');
      const issuer = issuerGiven ? plainUrl(issuerGiven) : '';
      if (issuer === null) throw new Refusal(400, "The provider's address should start with https:// (or http://), like https://auth.example.com");
      const address = addressGiven ? plainUrl(addressGiven) : '';
      if (address === null) throw new Refusal(400, "This Life Is's address should start with https:// (or http://), like https://lifeis.example.com");
      if (clientId.length > 300) throw new Refusal(400, 'That client ID is too long.');
      let secret = forgetSecret ? null : (was?.secret ?? null);
      if (secretGiven) secret = tools!.sealer.seal(secretGiven.trim());
      let canonical = issuer ? noSlash(issuer) : '';
      if (on) {
        if (!issuer || !clientId || !address) throw new Refusal(400, "Fill in the provider's address, the client ID and this Life Is's address first.");
        let doc: Discovery;
        try { doc = await cache!.discover(issuer, true); } catch (problem) {
          if (problem instanceof Refusal && problem.message === 'checks') throw new Refusal(400, `The provider at ${issuer} answered, but not like an OpenID Connect provider. Check the address: it is often the one your provider calls the issuer.`);
          throw new Refusal(400, `Life Is couldn't reach ${issuer}. Check the address, and that this computer can reach it.`);
        }
        canonical = doc.issuer;
      }
      await saveConfig(db, { on, issuer: canonical, client_id: clientId, secret, address: address ? noSlash(address) : '', newcomers, label: label || 'your sign-in provider', trust_usernames: trustUsernames });
      return { status: 204 };
    }],

    // A person unlinks their own account. Their password still works.
    ['DELETE', /^\/api\/auth\/sso\/link$/, async (c) => {
      // An account the provider made has no password, so unlinking it would leave no way in.
      if (await noPassword(db, c.user.id)) throw new Refusal(409, 'Your account was made through your sign-in provider and has no password, so it stays linked.');
      await db.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [c.user.id, LINK]);
      return { status: 204 };
    }],

    // Starts a sign-in (or, signed in, a link): the provider's address to go to. Asked by the page, so another
    // website can't start one (changes from another site are refused before this).
    ['POST', /^\/api\/auth\/sso\/begin$/, async (c) => {
      const config = await live();
      if (!config) throw new Refusal(403, PROBLEMS.off!);
      const linking = read.yesNo(c.body, 'link', false);
      let link: number | null = null;
      if (linking) {
        const who = await auth.userForToken(db, c.token, clock, 0);
        if (!who) throw new Refusal(401, 'You are signed out. Sign in again.');
        link = who.id;
      }
      let doc: Discovery;
      try { doc = await cache!.discover(config.issuer); } catch { throw new Refusal(502, PROBLEMS.unreachable!); }
      const state = b64url(randomBytes(32));
      const verifier = b64url(randomBytes(32));
      const nonce = b64url(randomBytes(24));
      const redirect = `${config.address}${CALLBACK_PATH}`;
      await makeChallenge(db, 'sso', link, { nonce, verifier, link, redirect, issuer: config.issuer, client_id: config.client_id } satisfies Pending, MINUTES, clock, state);
      const url = new URL(doc.authorization_endpoint);
      for (const [k, v] of Object.entries({ response_type: 'code', client_id: config.client_id, redirect_uri: redirect, scope: 'openid profile email',
        state, nonce, code_challenge: b64url(sha256(verifier)), code_challenge_method: 'S256' })) url.searchParams.set(k, v);
      return { json: { url: url.toString() }, headers: { 'Set-Cookie': bindingCookie(c, state, MINUTES * 60) } };
    }],

    // The provider sends the browser back here. Every way out goes back to a page, with a word for what happened.
    ['GET', /^\/api\/auth\/sso\/callback$/, async (c) => {
      const state = c.query.get('state') ?? '';
      const code = c.query.get('code') ?? '';
      const kept = c.cookie?.(BINDING_COOKIE) ?? '';
      // Only the browser that started this sign-in can finish it.
      if (!state || !kept || !same(state, kept)) return back(c, '/', 'stale');
      const found = await takeChallenge(db, state, 'sso', clock);
      if (!found) return back(c, '/', 'stale');
      const pending = found.data as unknown as Pending;
      const where = pending.link ? '/settings/account' as const : '/' as const;
      const config = await live();
      if (!config || config.issuer !== pending.issuer || config.client_id !== pending.client_id) return back(c, where, 'off');
      if (c.query.get('error') || !code) return back(c, where, 'provider');

      let claims: Record<string, unknown>;
      try {
        const doc = await cache!.discover(config.issuer);
        const traded = await trade(config, doc, code, pending);
        claims = await moreAbout(doc, traded.claims, traded.accessToken);
      } catch (problem) {
        if (problem instanceof Refusal && PROBLEMS[problem.message]) return back(c, where, problem.message);
        throw problem;
      }
      const link = `${config.issuer}|${claims.sub as string}`;

      // Linking: the person who started it, still signed in, takes this provider account as theirs.
      if (pending.link) {
        const who = await auth.userForToken(db, c.token, clock, 0, false);
        if (!who || who.id !== pending.link) return back(c, where, 'stale');
        const result = await atomic(db, async (tx) => {
          const owner = (await tx.get<{ user_id: number }>('SELECT user_id FROM user_settings WHERE key = ? AND value = ?', [LINK, link]))?.user_id;
          if (owner && owner !== who.id) return 'taken';
          await tx.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value', [who.id, LINK, link]);
          return 'linked';
        });
        return back(c, where, result);
      }

      // Signing in: the linked account, else a match by username, else (when the admin chose so) a new account.
      const username = typeof claims.preferred_username === 'string' ? claims.preferred_username.trim().toLowerCase() : '';
      const userId = await atomic(db, async (tx) => {
        const linked = (await tx.get<{ user_id: number }>('SELECT user_id FROM user_settings WHERE key = ? AND value = ? ORDER BY user_id LIMIT 1', [LINK, link]))?.user_id;
        if (linked) return linked;
        // Only when the admin said their provider controls usernames. Otherwise a provider account that picked the same name
        // as an unlinked adult, kid or helper would sign in as them. Signed-in people link themselves from Settings.
        if (username && config.trust_usernames === true) {
          const match = await tx.get<{ id: number; is_admin: number }>('SELECT id, is_admin FROM users WHERE username = ?', [username]);
          if (match && !match.is_admin && !(await tx.get('SELECT 1 AS one FROM user_settings WHERE user_id = ? AND key = ?', [match.id, LINK]))
            // Not one with two-step sign-in or a passkey: those link themselves, from Settings.
            && !(await tx.get("SELECT 1 AS one FROM user_security WHERE user_id = ? AND totp_secret IS NOT NULL", [match.id]))
            && !(await tx.get('SELECT 1 AS one FROM passkeys WHERE user_id = ?', [match.id]))) {
            await tx.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)', [match.id, LINK, link]);
            return match.id;
          }
        }
        if (config.newcomers !== 'make') return null;
        const wanted = [username, typeof claims.email === 'string' ? claims.email.split('@')[0]! : '', typeof claims.name === 'string' ? claims.name : ''];
        const name = await freeUsername(tx, wanted.filter(Boolean));
        const made = (await tx.run('INSERT INTO users (username, password_hash, is_admin, created_at) VALUES (?, ?, 0, ?)',
          // No password: this account signs in through the provider. A random one nobody knows keeps the column filled.
          [name, `sso$${b64url(randomBytes(32))}`, now(clock)])).lastId;
        const shown = typeof claims.name === 'string' ? claims.name.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
        if (shown) await tx.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)', [made, NAME_SETTING, shown]);
        await tx.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)', [made, LINK, link]);
        return made;
      });
      if (!userId) return back(c, '/', 'not_added');
      let headers: Record<string, string>;
      try { headers = await options.signIn(c, userId, 'sso'); } catch { return back(c, '/', 'ended'); }
      return back(c, '/', undefined, headers);
    }],
  ];

  return {
    routes,
    /** For the sign-in page: the button's words when single sign-on is on, else nothing. */
    async status(): Promise<{ label: string } | null> {
      const config = await live();
      return config ? { label: config.label } : null;
    },
  };
}

/** Who a person is, for the admin's list: whether their account is linked to the provider. */
export async function isLinked(db: Db, userId: number): Promise<boolean> {
  return Boolean(await db.get('SELECT 1 AS one FROM user_settings WHERE user_id = ? AND key = ?', [userId, LINK]));
}
