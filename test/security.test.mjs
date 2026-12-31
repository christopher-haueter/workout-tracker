// Who gets in: the app's own sign-in, writes from other sites, the connector's sign-in, the calendar hook and the guest demo.
import { start, sign, access, JWT } from './support/app.mjs';
import assert from 'assert';
import crypto from 'crypto';
let n = 0;
const ok = (m) => console.log('ok', ++n, m);
const c = await start('2027-01-04T15:00:00Z');
const go = (path, o = {}) => c.mf.dispatchFetch('http://x' + path, { redirect: 'manual', ...o });
const json = { 'content-type': 'application/json' };

// 1 the app
const me = async (token) => (await go('/api/me', { headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {} })).status;
const good = { aud: ['aud'], email: 't@example.com', exp: 4e9 };
assert.equal(await me(JWT), 200);
const stranger = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const forged = JWT.split('.');
forged[1] = Buffer.from(JSON.stringify({ ...good, email: 'other@example.com' })).toString('base64url');
for (const [what, token] of Object.entries({
  none: '',
  'another key': sign(good, stranger),
  'an unknown key id': sign(good, stranger, { alg: 'RS256', kid: 'k2' }),
  'another app': sign({ ...good, aud: ['other'] }),
  expired: sign({ ...good, exp: 1 }),
  'no end': sign({ ...good, exp: undefined }),
  'another person': sign({ ...good, email: 'other@example.com' }),
  'changed after signing': forged.join('.'),
  unsigned: Buffer.from('{"alg":"none","kid":"k1"}').toString('base64url') + '.' + forged[1] + '.'
}))
  assert.equal(await me(token), 401, what);
for (const path of ['sync', 'program/2/decision', 'calendar/config', 'calendar/disconnect', 'alerts/on', 'use', 'chat', 'read'])
  assert.equal((await go('/api/' + path, { method: 'POST', headers: json, body: '{}' })).status, 401, path);
ok('only a valid, unexpired token for this app and this person opens /api');

// 2 a page on another site, in a browser that is signed in
const body = (await c.db.prepare('SELECT body FROM program WHERE version = 2').first()).body;
await c.db
  .prepare(
    "INSERT INTO program VALUES (3, 'pending', ?1, 'claude', 'Made up', '2027-01-04T00:00:00.000Z', NULL, '2027-01-04T00:00:00.000Z', 1)"
  )
  .bind(body)
  .run();
const status = async () => (await c.db.prepare('SELECT status FROM program WHERE version = 3').first()).status;
const approve = (headers) =>
  go('/api/program/3/decision', {
    method: 'POST',
    headers: { 'Cf-Access-Jwt-Assertion': JWT, ...headers },
    body: '{"decision":"approve"}'
  });
for (const headers of [
  { 'content-type': 'text/plain' },
  { 'content-type': 'application/x-www-form-urlencoded' },
  { 'content-type': 'text/plain; application/json' },
  { ...json, Origin: 'https://evil.example' },
  { ...json, Origin: 'null' }
]) {
  assert.equal((await approve(headers)).status, 403, JSON.stringify(headers));
  assert.equal(await status(), 'pending');
}
assert.equal((await approve({ ...json, Origin: 'http://x' })).status, 200);
assert.equal(await status(), 'active');
ok('another site cannot approve a plan or write anything in the name of a signed-in browser');

// 3 the connector's sign-in, from registration to a tool call
const claude = 'https://claude.ai/api/mcp/auth_callback';
const form = (o) => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(o)
});
const register = (uri) => go('/register', { method: 'POST', headers: json, body: JSON.stringify({ redirect_uris: [uri] }) });
for (const uri of ['https://evil.example/cb', claude + '/../x', claude + '?x=1', 'http://claude.ai/api/mcp/auth_callback'])
  assert.equal((await register(uri)).status, 400, uri);
const client = (await (await register(claude)).json()).client_id;
const verifier = crypto.randomBytes(32).toString('base64url');
const ask = (o = {}) =>
  go(
    '/authorize?' +
      new URLSearchParams({
        client_id: client,
        redirect_uri: claude,
        response_type: 'code',
        code_challenge_method: 'S256',
        code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
        state: 'made-up',
        ...o
      })
  );
assert.equal((await ask({ redirect_uri: 'https://evil.example/cb' })).status, 400);
assert.match((await ask({ code_challenge_method: 'plain' })).headers.get('location'), /error=invalid_request/);
const signIn = async () => {
  const to = new URL((await ask()).headers.get('location'));
  assert.equal(to.origin, 'https://team.example');
  return go('/callback?' + new URLSearchParams({ code: 'x', state: to.searchParams.get('state') }));
};
access.email = 'other@example.com';
assert.equal((await signIn()).status, 403);
access.email = 't@example.com';
const page = await (await signIn()).text();
const allow = page.match(/name=c value=([\w-]+)/)[1];
const back = new URL((await go('/consent', form({ c: allow }))).headers.get('location'));
assert.equal(back.origin + back.pathname, claude);
assert.equal(back.searchParams.get('state'), 'made-up');
assert.equal((await go('/consent', form({ c: allow }))).status, 400);
const code = back.searchParams.get('code');
const swap = (o) => go('/token', form({ grant_type: 'authorization_code', client_id: client, redirect_uri: claude, code, ...o }));
assert.equal((await swap({ code_verifier: 'wrong' })).status, 400);
assert.equal((await swap({ code_verifier: verifier })).status, 400);
ok('only Claude’s address can be registered, the other person is turned away, and a code tried with the wrong proof is spent');
const again = (await (await signIn()).text()).match(/name=c value=([\w-]+)/)[1];
const code2 = new URL((await go('/consent', form({ c: again }))).headers.get('location')).searchParams.get('code');
const tokens = await (await swap({ code: code2, code_verifier: verifier })).json();
const call = async (token) =>
  go('/mcp', {
    method: 'POST',
    headers: { ...json, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"whoami","arguments":{}}}'
  });
assert.match(await (await call(tokens.access_token)).text(), /t@example\.com/);
for (const token of ['', 'x', tokens.refresh_token]) assert.equal((await call(token)).status, 401);
const kept = JSON.stringify((await c.db.prepare('SELECT * FROM oauth_kv').all()).results);
for (const secret of [tokens.access_token, tokens.refresh_token, code2]) assert(!kept.includes(secret));
await c.at('2027-01-04T16:00:01Z');
assert.equal((await call(tokens.access_token)).status, 401);
const next = await (
  await go('/token', form({ grant_type: 'refresh_token', client_id: client, refresh_token: tokens.refresh_token }))
).json();
assert.equal((await call(next.access_token)).status, 200);
ok('a token works for an hour and can be renewed; the database holds only hashes of tokens');

// 4 the calendar hook
const channel = { id: 'made-up', token: 'made-up-secret', rid: 'r', exp: 4e12 };
await c.db.prepare("INSERT INTO server_state VALUES ('gcal_channel', ?1)").bind(JSON.stringify(channel)).run();
const hook = async (id, token) =>
  (
    await go('/gcal/hook', {
      method: 'POST',
      headers: { 'X-Goog-Channel-ID': id, 'X-Goog-Channel-Token': token, 'X-Goog-Resource-State': 'sync' }
    })
  ).status;
assert.deepEqual([await hook('', ''), await hook('made-up', 'x'), await hook('made-up', 'made-up-secret')], [404, 404, 200]);
ok('the calendar hook answers only to the channel’s own secret');

// 5 what a visitor gets
for (const path of [
  '/',
  '/app.js',
  '/rules.js',
  '/sw.js',
  '/map.js',
  '/talk.js',
  '/shot.js',
  '/demo',
  '/demo/app.js',
  '/demo/demo.js'
]) {
  const res = await go(path);
  assert.equal(res.status, 200, path);
  assert(!/t@example\.com|gcal_|Stand on one leg/.test(await res.text()), path);
}
const rules = (await go('/demo')).headers.get('content-security-policy');
assert.match(rules, /default-src 'none'/);
assert.match(rules, /connect-src http:\/\/x\/demo\/count;/);
ok('the public files hold no settings, and the demo’s page may reach nothing but the visit count');
await c.mf.dispose();
