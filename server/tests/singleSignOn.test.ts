/**
 * Single sign-on, asked the way the pages ask: over HTTP. The sign-in provider is written here from scratch, with
 * Node's crypto (its discovery document, keys, token and userinfo addresses), and handed in as the fetcher, so the
 * checks don't just agree with the code they check. The provider's own sign-in page is the one step a browser would
 * do: here the test reads the address Life Is sends the browser to, and answers it the way the provider would.
 */
import { createHash, createHmac, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Answer, Fetcher } from '../../core/src/index.ts';
import { createApp } from '../src/app.ts';
import { PROBLEMS } from '../src/singleSignOn.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { vault } from '../src/vault.ts';

const PASSWORD = 'correct-horse-battery';
const ISSUER = 'https://auth.example.test';
const CLIENT = 'lifeis';
const SECRET = 'a-very-secret-client-secret';
const START = new Date('2046-03-05T10:00:30Z');

let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let time: Date;
const errors: unknown[] = [];

// ---------- a sign-in provider, written from scratch ----------

type Person = { sub: string; preferred_username?: string; name?: string; email?: string };
type Provider = {
  fetcher: Fetcher;
  /** Sign `who` in at the provider's own page: the code it sends back, for the address Life Is sent the browser to. */
  approve: (authorizeUrl: string, who: Person) => string;
  /** Changes to what the next ID token says, or how it is signed. */
  tamper: { claims?: Record<string, unknown>; alg?: string; key?: KeyObject; header?: Record<string, unknown>; onlyInUserinfo?: boolean };
  asked: string[];
};

const reply = (status: number, body: unknown): Answer => ({
  status, type: 'application/json', json: async () => body, bytes: async () => new TextEncoder().encode(JSON.stringify(body)), header: () => null,
});

function provider(issuer = ISSUER): Provider {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };
  const codes = new Map<string, { who: Person; nonce: string; challenge: string; redirect: string }>();
  const tokens = new Map<string, Person>();
  const self: Provider = {
    tamper: {},
    asked: [],
    approve(authorizeUrl, who) {
      const url = new URL(authorizeUrl);
      expect(url.origin + url.pathname).toBe(`${issuer}/authorize`);
      expect(url.searchParams.get('client_id')).toBe(CLIENT);
      expect(url.searchParams.get('response_type')).toBe('code');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('scope')).toContain('openid');
      const code = randomBytes(12).toString('hex');
      codes.set(code, { who, nonce: url.searchParams.get('nonce')!, challenge: url.searchParams.get('code_challenge')!, redirect: url.searchParams.get('redirect_uri')! });
      return code;
    },
    fetcher: async (url, headers, send) => {
      self.asked.push(url);
      if (url === `${issuer}/.well-known/openid-configuration`) {
        return reply(200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`,
          userinfo_endpoint: `${issuer}/userinfo`, token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'] });
      }
      if (url === `${issuer}/jwks`) return reply(200, { keys: [jwk] });
      if (url === `${issuer}/token`) {
        expect(send?.method).toBe('POST');
        expect(headers.Authorization).toBe(`Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`);
        const form = new URLSearchParams(send!.body);
        const found = codes.get(form.get('code') ?? '');
        if (!found) return reply(400, { error: 'invalid_grant' });
        codes.delete(form.get('code')!);
        // PKCE: the verifier Life Is kept must be the one behind the challenge it sent.
        if (createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== found.challenge) return reply(400, { error: 'invalid_grant' });
        if (form.get('redirect_uri') !== found.redirect) return reply(400, { error: 'invalid_grant' });
        const at = Math.floor(time.getTime() / 1000);
        const { onlyInUserinfo, ...rest } = { onlyInUserinfo: false, ...self.tamper };
        const about = onlyInUserinfo ? { sub: found.who.sub } : found.who;
        const claims = { iss: issuer, aud: CLIENT, iat: at, exp: at + 300, nonce: found.nonce, ...about, ...rest.claims };
        const alg = rest.alg ?? 'RS256';
        const head = Buffer.from(JSON.stringify({ alg, kid: 'k1', typ: 'JWT', ...rest.header })).toString('base64url');
        const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
        const data = Buffer.from(`${head}.${body}`);
        const signature = alg === 'HS256' ? createHmac('sha256', SECRET).update(data).digest()
          : alg === 'none' ? Buffer.alloc(0) : sign('sha256', data, rest.key ?? privateKey);
        const access = randomBytes(12).toString('hex');
        tokens.set(access, found.who);
        return reply(200, { id_token: `${head}.${body}.${signature.toString('base64url')}`, access_token: access, token_type: 'Bearer' });
      }
      if (url === `${issuer}/userinfo`) {
        const who = tokens.get((headers.Authorization ?? '').replace(/^Bearer /, ''));
        return who ? reply(200, who) : reply(401, {});
      }
      return reply(404, {});
    },
  };
  return self;
}

let idp: Provider;

// ---------- someone using Life Is, with a browser's cookies ----------

function visitor() {
  const jar = new Map<string, string>();
  async function ask(method: string, url: string, body?: unknown) {
    const response = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const set of response.headers.getSetCookie()) {
      const [pair] = set.split(';');
      const at = pair!.indexOf('=');
      const name = pair!.slice(0, at);
      const value = pair!.slice(at + 1);
      if (/Max-Age=0/.test(set) || !value) jar.delete(name); else jar.set(name, value);
    }
    const text = await response.text();
    const json = (response.headers.get('content-type') ?? '').startsWith('application/json') ? JSON.parse(text) : undefined;
    return { status: response.status, json, location: response.headers.get('location') };
  }
  return {
    get: (url: string) => ask('GET', url),
    post: (url: string, body?: unknown) => ask('POST', url, body),
    put: (url: string, body?: unknown) => ask('PUT', url, body),
    delete: (url: string) => ask('DELETE', url),
    jar,
    /** The whole trip: start at Life Is, sign in at the provider as `who`, come back. Answers where the browser ends up. */
    async through(who: Person, link = false) {
      const begun = await ask('POST', '/api/auth/sso/begin', link ? { link: true } : {});
      expect(begun.status).toBe(200);
      const code = idp.approve(begun.json.url, who);
      const state = new URL(begun.json.url).searchParams.get('state')!;
      return ask('GET', `/api/auth/sso/callback?code=${code}&state=${encodeURIComponent(state)}`);
    },
  };
}
type Visitor = ReturnType<typeof visitor>;

async function start(options: Record<string, unknown> = {}) {
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, clock: () => time, onError: (problem) => errors.push(problem),
    sso: { fetcher: idp.fetcher, sealer: vault(path.join(folder, 'keys'), 'single_sign_on') }, ...options }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-sso-'));
  time = START;
  errors.length = 0;
  idp = provider();
  await start();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

async function owner() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'owner', password: PASSWORD })).status).toBe(201);
  return admin;
}

async function turnOn(admin: Visitor, extra: Record<string, unknown> = {}) {
  const set = await admin.put('/api/auth/sso', { on: true, issuer: ISSUER, client_id: CLIENT, client_secret: SECRET, address: base, label: 'Pocket ID', ...extra });
  expect(set.status).toBe(204);
}

const whoAmI = async (v: Visitor) => (await v.get('/api/auth/status')).json.user;

// ---------- the tests ----------

it('is off until the admin turns it on, and the sign-in page offers it only then', async () => {
  const admin = await owner();
  const stranger = visitor();
  expect((await stranger.get('/api/auth/status')).json.sso).toBeUndefined();
  expect((await stranger.post('/api/auth/sso/begin', {})).status).toBe(403);
  const seen = (await admin.get('/api/auth/sso')).json;
  expect(seen).toMatchObject({ available: true, on: false, linked: false });
  expect(seen.settings.callback).toBe(`${base}/api/auth/sso/callback`);
  expect(seen.sends).toMatch(/one-time code/);
  // Nothing has been asked of the provider yet.
  expect(idp.asked).toEqual([]);
  await turnOn(admin);
  expect((await stranger.get('/api/auth/status')).json.sso).toEqual({ label: 'Pocket ID' });
});

it('keeps the client secret sealed and never gives it back', async () => {
  const admin = await owner();
  await turnOn(admin);
  const seen = (await admin.get('/api/auth/sso')).json;
  expect(seen.settings.has_secret).toBe(true);
  expect(JSON.stringify(seen)).not.toContain(SECRET);
  const kept = await database.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'single_sign_on'");
  expect(kept!.value).not.toContain(SECRET);
  // Saving again without a secret keeps the one there is.
  expect((await admin.put('/api/auth/sso', { on: true, label: 'Home' })).status).toBe(204);
  expect((await admin.get('/api/auth/sso')).json.settings).toMatchObject({ has_secret: true, label: 'Home' });
});

it('only the admin can change it, and a wrong address is caught when it is turned on', async () => {
  const admin = await owner();
  expect((await admin.post('/api/users', { username: 'sam', password: PASSWORD })).status).toBe(201);
  const sam = visitor();
  expect((await sam.post('/api/auth/login', { username: 'sam', password: PASSWORD })).status).toBe(200);
  expect((await sam.put('/api/auth/sso', { on: true, issuer: ISSUER, client_id: CLIENT })).status).toBe(403);
  expect((await sam.get('/api/auth/sso')).json.settings).toBeUndefined();
  const wrong = await admin.put('/api/auth/sso', { on: true, issuer: 'https://elsewhere.example.test', client_id: CLIENT, address: base });
  expect(wrong.status).toBe(400);
  expect(wrong.json.detail).toMatch(/couldn't reach|answered, but/);
  expect((await admin.put('/api/auth/sso', { on: true, issuer: 'ftp://auth', client_id: CLIENT })).status).toBe(400);
  expect((await admin.put('/api/auth/sso', { on: true, issuer: ISSUER, client_id: CLIENT, address: base, newcomers: 'everyone' })).status).toBe(400);
});

it('lets in only people already added, matched once by username when the admin trusts usernames, and never an admin by username', async () => {
  const admin = await owner();
  await turnOn(admin, { trust_usernames: true });
  expect((await admin.post('/api/users', { username: 'sam', password: PASSWORD })).status).toBe(201);

  const stranger = visitor();
  const refused = await stranger.through({ sub: 'u-9', preferred_username: 'nobody' });
  expect(refused.status).toBe(303);
  expect(refused.location).toBe('/?sso=not_added');
  expect(await whoAmI(stranger)).toBeNull();
  expect((await database.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users'))!.n).toBe(2);

  // A provider account calling itself "owner" doesn't get the admin's account.
  const pretender = visitor();
  expect((await pretender.through({ sub: 'u-6', preferred_username: 'Owner' })).location).toBe('/?sso=not_added');

  const sam = visitor();
  const came = await sam.through({ sub: 'u-1', preferred_username: 'Sam' });
  expect(came.location).toBe('/');
  expect(await whoAmI(sam)).toMatchObject({ username: 'sam', is_admin: false });
  // The binding cookie is gone once it is used.
  expect(sam.jar.has('lifeis_sso')).toBe(false);

  // From now on the provider's id finds Sam, even if their username there changes.
  const again = visitor();
  expect((await again.through({ sub: 'u-1', preferred_username: 'samuel' })).location).toBe('/');
  expect((await whoAmI(again)).username).toBe('sam');
  // And another provider account can't take Sam's by username now that it is linked.
  const other = visitor();
  expect((await other.through({ sub: 'u-2', preferred_username: 'sam' })).location).toBe('/?sso=not_added');
  // The password still works.
  expect((await visitor().post('/api/auth/login', { username: 'sam', password: PASSWORD })).status).toBe(200);
});

it("doesn't match by username an account with two-step sign-in or a passkey", async () => {
  const admin = await owner();
  await turnOn(admin, { trust_usernames: true });
  expect((await admin.post('/api/users', { username: 'kim', password: PASSWORD })).status).toBe(201);
  const kimId = (await database.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'kim'"))!.id;
  await database.db.run("INSERT INTO user_security (user_id, totp_secret, totp_last_step, updated_at) VALUES (?, 'sealed', 0, '2046-01-01')", [kimId]);
  expect((await visitor().through({ sub: 'u-3', preferred_username: 'kim' })).location).toBe('/?sso=not_added');
});

it('does not sign a provider account in as an unlinked adult, kid or helper just because the username matches, unless the admin says the provider controls usernames', async () => {
  const admin = await owner();
  await turnOn(admin);
  expect((await admin.get('/api/auth/sso')).json.settings.trust_usernames).toBe(false);
  expect((await admin.post('/api/users', { username: 'sam', password: PASSWORD })).status).toBe(201);
  const taker = visitor();
  expect((await taker.through({ sub: 'u-evil', preferred_username: 'sam' })).location).toBe('/?sso=not_added');
  expect(await whoAmI(taker)).toBeNull();
  // Signed in as themselves, Sam can still link from Settings.
  const sam = visitor();
  expect((await sam.post('/api/auth/login', { username: 'sam', password: PASSWORD })).status).toBe(200);
  expect((await sam.through({ sub: 'u-sam' }, true)).location).toBe('/settings/account?sso=linked#single-sign-on');
  // An account linked before still works, whatever the setting says.
  expect((await visitor().through({ sub: 'u-sam', preferred_username: 'someone-else' })).location).toBe('/');
  // The admin can check the box, and saving the other settings does not turn it back off.
  await turnOn(admin, { trust_usernames: true });
  expect((await admin.get('/api/auth/sso')).json.settings.trust_usernames).toBe(true);
  await turnOn(admin, { label: 'Other' });
  expect((await admin.get('/api/auth/sso')).json.settings.trust_usernames).toBe(true);
});

it('lets each person link their own account from Settings, the admin included', async () => {
  const admin = await owner();
  await turnOn(admin);
  const linked = await admin.through({ sub: 'u-owner', preferred_username: 'whatever' }, true);
  expect(linked.location).toBe('/settings/account?sso=linked#single-sign-on');
  expect((await admin.get('/api/auth/sso')).json.linked).toBe(true);

  const later = visitor();
  expect((await later.through({ sub: 'u-owner' })).location).toBe('/');
  expect(await whoAmI(later)).toMatchObject({ username: 'owner', is_admin: true });

  // Someone else can't link the same provider account.
  expect((await admin.post('/api/users', { username: 'sam', password: PASSWORD })).status).toBe(201);
  const sam = visitor();
  expect((await sam.post('/api/auth/login', { username: 'sam', password: PASSWORD })).status).toBe(200);
  expect((await sam.through({ sub: 'u-owner' }, true)).location).toBe('/settings/account?sso=taken#single-sign-on');

  // Unlinking: the provider no longer opens the account.
  expect((await admin.delete('/api/auth/sso/link')).status).toBe(204);
  expect((await visitor().through({ sub: 'u-owner' })).location).toBe('/?sso=not_added');
  // Linking needs someone signed in.
  expect((await visitor().post('/api/auth/sso/begin', { link: true })).status).toBe(401);
});

it('makes an account for anyone the provider lets in, when the admin chose that', async () => {
  const admin = await owner();
  await turnOn(admin, { newcomers: 'make' });
  const jo = visitor();
  expect((await jo.through({ sub: 'u-5', preferred_username: 'Jo', name: 'Jo  March', email: 'jo@example.test' })).location).toBe('/');
  expect(await whoAmI(jo)).toMatchObject({ username: 'jo', name: 'Jo March', is_admin: false, kind: 'adult' });
  // Not the owner's name, even when the provider says so: a new one is chosen.
  const second = visitor();
  expect((await second.through({ sub: 'u-7', preferred_username: 'owner' })).location).toBe('/');
  expect(await whoAmI(second)).toMatchObject({ username: 'owner-2', is_admin: false });
  // It stays linked: without the provider there would be no way in.
  expect((await jo.get('/api/auth/sso')).json).toMatchObject({ linked: true, has_password: false });
  expect((await jo.delete('/api/auth/sso/link')).status).toBe(409);
  // An account made this way has no password that works.
  const row = await database.db.get<{ password_hash: string }>("SELECT password_hash FROM users WHERE username = 'jo'");
  expect(row!.password_hash.startsWith('sso$')).toBe(true);
  for (const guess of ['', row!.password_hash, row!.password_hash.slice(4)]) {
    expect((await visitor().post('/api/auth/login', { username: 'jo', password: guess || 'x' })).status).toBe(401);
  }
});

it('an adult who is turned off is refused at the provider too, no new account is made for them, and turning them back on drops the old link so they link again', async () => {
  const admin = await owner();
  await turnOn(admin, { newcomers: 'make' });
  const jo = visitor();
  expect((await jo.through({ sub: 'u-jo', preferred_username: 'jo' })).location).toBe('/');
  const joId = (await database.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'jo'"))!.id;
  const people = async () => (await database.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users'))!.n;
  const before = await people();
  expect((await admin.put(`/api/household/turned-off/${joId}`, { off: true })).status).toBe(200);
  // The link stays while they are off: the provider finds them, and sign-in is refused. Nothing new is made.
  expect(await database.db.get('SELECT 1 AS x FROM user_settings WHERE user_id = ? AND key = ?', [joId, 'sso_link'])).toBeDefined();
  expect((await visitor().through({ sub: 'u-jo', preferred_username: 'jo' })).location).toBe('/?sso=ended');
  expect(await people()).toBe(before);
  // Turned back on, the old link is dropped (the provider account is not trusted to still be theirs), so they link again with care.
  expect((await admin.put(`/api/household/turned-off/${joId}`, { off: false })).status).toBe(200);
  expect(await database.db.get('SELECT 1 AS x FROM user_settings WHERE user_id = ? AND key = ?', [joId, 'sso_link'])).toBeUndefined();
});

it('reads the name and username from the userinfo address when the ID token leaves them out', async () => {
  const admin = await owner();
  await turnOn(admin, { newcomers: 'make' });
  idp.tamper = { onlyInUserinfo: true };
  const lee = visitor();
  expect((await lee.through({ sub: 'u-8', preferred_username: 'lee', name: 'Lee' })).location).toBe('/');
  expect(await whoAmI(lee)).toMatchObject({ username: 'lee', name: 'Lee' });
});

it('refuses an ID token that fails any check', async () => {
  const admin = await owner();
  await turnOn(admin, { newcomers: 'make' });
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const bad: Provider['tamper'][] = [
    { claims: { nonce: 'not-the-one' } },
    { claims: { aud: 'someone-else' } },
    { claims: { iss: 'https://evil.example.test' } },
    { claims: { exp: Math.floor(START.getTime() / 1000) - 3600 } },
    { claims: { azp: 'someone-else', aud: [CLIENT, 'someone-else'] } },
    { claims: { aud: [CLIENT, 'someone-else'] } },
    { claims: { nbf: Math.floor(START.getTime() / 1000) + 3600 } },
    { key: other },
    { alg: 'none' },
    { header: { kid: 'unknown' } },
  ];
  for (const tamper of bad) {
    idp.tamper = tamper;
    const v = visitor();
    const came = await v.through({ sub: 'u-x', preferred_username: 'mallory' });
    expect(came.location, JSON.stringify(tamper)).toBe('/?sso=checks');
    expect(await whoAmI(v)).toBeNull();
  }
  expect(await database.db.get("SELECT 1 FROM users WHERE username = 'mallory'")).toBeUndefined();
  // A token signed with the client secret (HS256), as some providers do, is accepted.
  idp.tamper = { alg: 'HS256' };
  expect((await visitor().through({ sub: 'u-h', preferred_username: 'hana' })).location).toBe('/');
});

it('finishes only in the browser that started it, once, and while it is fresh', async () => {
  const admin = await owner();
  await turnOn(admin, { newcomers: 'make' });
  const started = visitor();
  const begun = await started.post('/api/auth/sso/begin', {});
  const state = new URL(begun.json.url).searchParams.get('state')!;
  const code = idp.approve(begun.json.url, { sub: 'u-1', preferred_username: 'pat' });
  // Another browser handed the same address: refused.
  const elsewhere = visitor();
  expect((await elsewhere.get(`/api/auth/sso/callback?code=${code}&state=${state}`)).location).toBe('/?sso=stale');
  expect(await whoAmI(elsewhere)).toBeNull();
  // The provider said no.
  const refusedHere = visitor();
  const b2 = await refusedHere.post('/api/auth/sso/begin', {});
  const s2 = new URL(b2.json.url).searchParams.get('state')!;
  expect((await refusedHere.get(`/api/auth/sso/callback?error=access_denied&state=${s2}`)).location).toBe('/?sso=provider');
  // Too slow: ten minutes is the most.
  time = new Date(time.getTime() + 11 * 60_000);
  expect((await started.get(`/api/auth/sso/callback?code=${code}&state=${state}`)).location).toBe('/?sso=stale');
});

it('says so when the provider is off or out of reach, and is not offered in the demo', async () => {
  const admin = await owner();
  await turnOn(admin);
  expect((await admin.put('/api/auth/sso', { on: false })).status).toBe(204);
  expect((await visitor().get('/api/auth/status')).json.sso).toBeUndefined();
  expect((await visitor().post('/api/auth/sso/begin', {})).status).toBe(403);

  await new Promise((resolve) => server.close(resolve));
  database.close();
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-sso-'));
  await start({ demo: { username: 'demo', password: 'demo-password-1' } });
  const demo = visitor();
  await database.db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('x', 'x', 1, 1, '2046-01-01')");
  expect((await demo.post('/api/auth/sso/begin', {})).status).toBe(403);
});

it('a kid or helper sign-in that has ended is not opened by the provider either', async () => {
  const admin = await owner();
  await turnOn(admin, { trust_usernames: true }); // the match by username is what reaches the ended sign-in
  await database.db.run("INSERT INTO household_members (name, shared, created_at, owner_id) SELECT 'Ava', 1, '2046-01-01', id FROM users WHERE username = 'owner'").catch(() => {});
  expect((await admin.post('/api/household/signins', { kind: 'helper', username: 'sitter', password: PASSWORD, name: 'Sitter', ends_on: '2046-03-01' })).status).toBe(201);
  expect((await visitor().through({ sub: 'u-s', preferred_username: 'sitter' })).location).toBe('/?sso=ended');
});

it('the pages have the same words for each code as the server', async () => {
  const pages: string = '../../frontend/src/ssoWords.js';
  const { SSO_WORDS } = await import(pages) as { SSO_WORDS: Record<string, string> };
  expect(SSO_WORDS).toEqual(PROBLEMS);
});
