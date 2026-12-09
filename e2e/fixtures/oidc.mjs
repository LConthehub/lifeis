// A stand-in sign-in provider (OpenID Connect), for the single sign-on walk-through. Its sign-in page has no password:
// it asks for a username and a press of Continue, then sends the browser back to Life Is with a code. Everything else is
// as a real provider does it: discovery, signing keys, the token address (client secret and PKCE checked) and userinfo.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = 8111;
const issuer = `http://127.0.0.1:${PORT}`;
const CLIENT = 'lifeis';
const SECRET = 'stand-in-secret';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'stand-in', use: 'sig', alg: 'RS256' };
const codes = new Map();
const tokens = new Map();
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const person = (username) => ({ sub: `sub-${username}`, preferred_username: username, name: username[0].toUpperCase() + username.slice(1), email: `${username}@example.test` });

createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const url = new URL(req.url, issuer);
    const body = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    if (url.pathname === '/.well-known/openid-configuration') {
      return json(res, 200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`,
        userinfo_endpoint: `${issuer}/userinfo`, response_types_supported: ['code'], id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'], code_challenge_methods_supported: ['S256'] });
    }
    if (url.pathname === '/jwks') return json(res, 200, { keys: [jwk] });
    if (url.pathname === '/authorize' && req.method === 'GET') {
      const p = url.searchParams;
      if (p.get('client_id') !== CLIENT) { res.writeHead(400).end('Unknown client'); return; }
      const keep = ['redirect_uri', 'state', 'nonce', 'code_challenge'].map((k) => `<input type="hidden" name="${k}" value="${escape(p.get(k) ?? '')}">`).join('');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Stand-in provider</title>
<body style="font-family:sans-serif;max-width:22rem;margin:3rem auto;padding:0 1rem">
<h1>Stand-in provider</h1><form method="post" action="/authorize">${keep}
<label>Username <input name="username" autocomplete="off" style="display:block;width:100%;min-height:44px"></label>
<p><button name="go" value="yes" style="min-height:44px">Continue</button> <button name="go" value="no" style="min-height:44px">Cancel</button></p></form></body>`);
      return;
    }
    if (url.pathname === '/authorize' && req.method === 'POST') {
      const back = new URL(body.get('redirect_uri'));
      back.searchParams.set('state', body.get('state'));
      if (body.get('go') !== 'yes') back.searchParams.set('error', 'access_denied');
      else {
        const code = randomBytes(16).toString('hex');
        codes.set(code, { who: person((body.get('username') || 'nobody').trim().toLowerCase()), nonce: body.get('nonce'), challenge: body.get('code_challenge'), redirect: body.get('redirect_uri') });
        back.searchParams.set('code', code);
      }
      res.writeHead(302, { Location: back.toString() }).end();
      return;
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      const basic = Buffer.from(`${CLIENT}:${SECRET}`).toString('base64');
      if (req.headers.authorization !== `Basic ${basic}`) return json(res, 401, { error: 'invalid_client' });
      const found = codes.get(body.get('code'));
      codes.delete(body.get('code'));
      if (!found || found.redirect !== body.get('redirect_uri')) return json(res, 400, { error: 'invalid_grant' });
      if (createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url') !== found.challenge) return json(res, 400, { error: 'invalid_grant' });
      const at = Math.floor(Date.now() / 1000);
      const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'stand-in', typ: 'JWT' })).toString('base64url');
      const claims = Buffer.from(JSON.stringify({ iss: issuer, aud: CLIENT, iat: at, exp: at + 300, nonce: found.nonce, ...found.who })).toString('base64url');
      const signature = sign('sha256', Buffer.from(`${head}.${claims}`), privateKey).toString('base64url');
      const access = randomBytes(16).toString('hex');
      tokens.set(access, found.who);
      return json(res, 200, { id_token: `${head}.${claims}.${signature}`, access_token: access, token_type: 'Bearer', expires_in: 300 });
    }
    if (url.pathname === '/userinfo') {
      const who = tokens.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
      return who ? json(res, 200, who) : json(res, 401, { error: 'invalid_token' });
    }
    res.writeHead(404).end();
  });
}).listen(PORT, '127.0.0.1', () => console.log(`stand-in sign-in provider on ${PORT}`));
