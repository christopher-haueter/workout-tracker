const enc = new TextEncoder();
const dec = new TextDecoder();
const Q = String.fromCharCode(34);
const CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const TOOLS = [
  {
    name: 'ping',
    title: 'Ping',
    description: 'Connectivity check for the strength tracker. Returns pong.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true }
  },
  {
    name: 'whoami',
    title: 'Who am I',
    description: 'Returns the email that Cloudflare Access verified for this connection.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true }
  }
];
function fromB64u(s) {
  s = s.split('-').join('+').split('_').join('/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function toB64u(u) {
  let bin = '';
  for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
  return btoa(bin).split('+').join('-').split('/').join('_').split('=').join('');
}
function rand(n) {
  const u = new Uint8Array(n);
  crypto.getRandomValues(u);
  return toB64u(u);
}
async function sha(s) {
  return toB64u(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))));
}
function now() {
  return Math.floor(Date.now() / 1000);
}
function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, headers || {})
  });
}
function oerr(code, desc, status) {
  return json({ error: code, error_description: desc }, status || 400);
}
function esc(s) {
  return String(s).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;');
}
function page(title, body, status) {
  const css =
    'body{font-family:system-ui,sans-serif;background:#0F1114;color:#F2F4F7;margin:0 auto;padding:32px 20px;max-width:420px}h1{font-size:24px}p{color:#A3ACB8;line-height:1.5}button{height:52px;width:100%;border:0;border-radius:12px;background:#F5B544;color:#14110A;font-size:17px;font-weight:600}';
  const html =
    '<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content=' +
    Q +
    'width=device-width, initial-scale=1' +
    Q +
    '><title>' +
    esc(title) +
    '</title><style>' +
    css +
    '</style></head><body><h1>' +
    esc(title) +
    '</h1>' +
    body +
    '</body></html>';
  return new Response(html, {
    status: status || 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }
  });
}
async function put(env, k, v, ttl) {
  await env.DB.prepare('INSERT OR REPLACE INTO oauth_kv (k, v, exp) VALUES (?1, ?2, ?3)')
    .bind(k, JSON.stringify(v), now() + ttl)
    .run();
}
async function get(env, k) {
  const r = await env.DB.prepare('SELECT v FROM oauth_kv WHERE k = ?1 AND exp > ?2').bind(k, now()).first();
  return r ? JSON.parse(r.v) : null;
}
async function take(env, k) {
  const r = await env.DB.prepare('DELETE FROM oauth_kv WHERE k = ?1 AND exp > ?2 RETURNING v').bind(k, now()).first();
  return r ? JSON.parse(r.v) : null;
}
function accessBase(env) {
  return env.TEAM_DOMAIN + '/cdn-cgi/access/sso/oidc/' + env.ACCESS_CLIENT_ID;
}
async function verifyIdToken(token, env) {
  const p = String(token || '').split('.');
  if (p.length !== 3) throw new Error('malformed ID token');
  const header = JSON.parse(dec.decode(fromB64u(p[0])));
  const claims = JSON.parse(dec.decode(fromB64u(p[1])));
  if (header.alg !== 'RS256') throw new Error('unexpected algorithm');
  const jwks = await (await fetch(accessBase(env) + '/jwks')).json();
  const jwk = (jwks.keys || []).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('unknown signing key');
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64u(p[2]), enc.encode(p[0] + '.' + p[1]));
  if (!ok) throw new Error('bad signature');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(env.ACCESS_CLIENT_ID)) throw new Error('wrong audience');
  if (!claims.exp || claims.exp < now()) throw new Error('expired ID token');
  return claims;
}
function metadata(origin) {
  return {
    issuer: origin,
    authorization_endpoint: origin + '/authorize',
    token_endpoint: origin + '/token',
    registration_endpoint: origin + '/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['offline_access']
  };
}
async function register(request, env) {
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return oerr('invalid_client_metadata', 'Body must be JSON');
  }
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!uris.length || uris.some((u) => !CALLBACKS.includes(u)))
    return oerr('invalid_redirect_uri', 'Only the Claude callback address is accepted');
  const id = 'c_' + rand(16);
  const name = String(body.client_name || 'Claude').slice(0, 80);
  await put(env, 'client:' + id, { client_id: id, redirect_uris: uris, client_name: name }, 60 * 60 * 24 * 365);
  return json(
    {
      client_id: id,
      client_id_issued_at: now(),
      redirect_uris: uris,
      client_name: name,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code']
    },
    201
  );
}
async function authorize(url, env) {
  const p = url.searchParams;
  const client = await get(env, 'client:' + p.get('client_id'));
  if (!client) return page('Unknown client', '<p>This sign-in link is not valid. Start again from Claude.</p>', 400);
  const redirect = p.get('redirect_uri') || '';
  if (!client.redirect_uris.includes(redirect))
    return page('Redirect not allowed', '<p>This sign-in link is not valid. Start again from Claude.</p>', 400);
  const back = new URL(redirect);
  if (p.get('state')) back.searchParams.set('state', p.get('state'));
  if (p.get('response_type') !== 'code' || p.get('code_challenge_method') !== 'S256' || !p.get('code_challenge')) {
    back.searchParams.set('error', 'invalid_request');
    return Response.redirect(back.toString(), 302);
  }
  const rid = rand(24);
  await put(
    env,
    'req:' + rid,
    {
      client_id: client.client_id,
      client_name: client.client_name,
      redirect_uri: redirect,
      state: p.get('state') || '',
      code_challenge: p.get('code_challenge')
    },
    600
  );
  const to = new URL(accessBase(env) + '/authorization');
  to.searchParams.set('client_id', env.ACCESS_CLIENT_ID);
  to.searchParams.set('redirect_uri', url.origin + '/callback');
  to.searchParams.set('response_type', 'code');
  to.searchParams.set('scope', 'openid email profile');
  to.searchParams.set('state', rid);
  return Response.redirect(to.toString(), 302);
}
async function callback(url, env) {
  const p = url.searchParams;
  const req = await take(env, 'req:' + p.get('state'));
  if (!req) return page('Sign-in expired', '<p>Start again from Claude.</p>', 400);
  if (!p.get('code'))
    return page('Access did not sign you in', '<p>' + esc(p.get('error') || 'No code was returned.') + '</p>', 400);
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: p.get('code'),
    client_id: env.ACCESS_CLIENT_ID,
    client_secret: env.ACCESS_CLIENT_SECRET,
    redirect_uri: url.origin + '/callback'
  });
  const r = await fetch(accessBase(env) + '/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString()
  });
  if (!r.ok) return page('Access sign-in failed', '<p>The Access token request returned status ' + r.status + '.</p>', 502);
  let claims;
  try {
    claims = await verifyIdToken((await r.json()).id_token, env);
  } catch (e) {
    return page('Access sign-in failed', '<p>' + esc(e.message) + '</p>', 502);
  }
  const email = String(claims.email || '').toLowerCase();
  if (!email || email !== String(env.ALLOWED_EMAIL).toLowerCase())
    return page('Not allowed', '<p>This account cannot use the strength tracker.</p>', 403);
  const cid = rand(24);
  await put(env, 'consent:' + cid, Object.assign(req, { email: email }), 300);
  return page(
    'Connect Claude?',
    '<p>' +
      esc(req.client_name) +
      ' is asking to read your strength tracker as ' +
      esc(email) +
      '.</p><form method=post action=/consent><input type=hidden name=c value=' +
      cid +
      '><button type=submit>Allow</button></form><p>Close this page to refuse.</p>'
  );
}
async function consent(request, env) {
  const form = await request.formData();
  const c = await take(env, 'consent:' + String(form.get('c') || ''));
  if (!c) return page('Sign-in expired', '<p>Start again from Claude.</p>', 400);
  const code = rand(32);
  await put(
    env,
    'code:' + (await sha(code)),
    { client_id: c.client_id, redirect_uri: c.redirect_uri, code_challenge: c.code_challenge, email: c.email },
    120
  );
  const to = new URL(c.redirect_uri);
  to.searchParams.set('code', code);
  if (c.state) to.searchParams.set('state', c.state);
  return Response.redirect(to.toString(), 302);
}
async function issue(env, client_id, email) {
  const at = rand(32);
  const rt = rand(32);
  await put(env, 'at:' + (await sha(at)), { client_id: client_id, email: email }, 3600);
  await put(env, 'rt:' + (await sha(rt)), { client_id: client_id, email: email }, 60 * 60 * 24 * 30);
  return json({ access_token: at, token_type: 'Bearer', expires_in: 3600, refresh_token: rt });
}
async function token(request, env) {
  const form = await request.formData();
  const grant = form.get('grant_type');
  const cid = form.get('client_id');
  if (grant === 'authorization_code') {
    const rec = await take(env, 'code:' + (await sha(String(form.get('code') || ''))));
    if (!rec) return oerr('invalid_grant', 'Code is invalid or expired');
    if ((cid && cid !== rec.client_id) || form.get('redirect_uri') !== rec.redirect_uri)
      return oerr('invalid_grant', 'Client or redirect mismatch');
    if ((await sha(String(form.get('code_verifier') || ''))) !== rec.code_challenge)
      return oerr('invalid_grant', 'PKCE check failed');
    return issue(env, rec.client_id, rec.email);
  }
  if (grant === 'refresh_token') {
    const key = 'rt:' + (await sha(String(form.get('refresh_token') || '')));
    const rec = await get(env, key);
    if (!rec || (cid && cid !== rec.client_id)) return oerr('invalid_grant', 'Refresh token is invalid or expired');
    await put(env, key, rec, 60);
    return issue(env, rec.client_id, rec.email);
  }
  return oerr('unsupported_grant_type', 'Use authorization_code or refresh_token');
}
function rpc(msg, who) {
  const id = msg.id;
  const note = id === undefined || id === null;
  const ok = (result) => ({ jsonrpc: '2.0', id: id, result: result });
  if (msg.method === 'initialize') {
    const asked = msg.params && msg.params.protocolVersion;
    return ok({
      protocolVersion: VERSIONS.includes(asked) ? asked : '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'strength-tracker', version: '0.1.0' }
    });
  }
  if (msg.method === 'ping') return ok({});
  if (msg.method === 'tools/list') return ok({ tools: TOOLS });
  if (msg.method === 'tools/call') {
    const name = msg.params && msg.params.name;
    if (name === 'ping') return ok({ content: [{ type: 'text', text: 'pong' }] });
    if (name === 'whoami')
      return ok({ content: [{ type: 'text', text: 'Signed in through Cloudflare Access as ' + who.email }] });
    return { jsonrpc: '2.0', id: id, error: { code: -32602, message: 'Unknown tool' } };
  }
  return note ? null : { jsonrpc: '2.0', id: id, error: { code: -32601, message: 'Method not found' } };
}
async function mcp(request, env, origin) {
  const auth = request.headers.get('Authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const who = bearer ? await get(env, 'at:' + (await sha(bearer))) : null;
  if (!who)
    return json({ error: 'invalid_token' }, 401, {
      'WWW-Authenticate': 'Bearer resource_metadata=' + Q + origin + '/.well-known/oauth-protected-resource/mcp' + Q
    });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }
  if (Array.isArray(body)) {
    const res = body.map((m) => rpc(m, who)).filter(Boolean);
    return res.length ? json(res) : new Response(null, { status: 202 });
  }
  const res = rpc(body, who);
  return res ? json(res) : new Response(null, { status: 202 });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const origin = url.origin;
    const m = request.method;
    if (path === '/mcp') return mcp(request, env, origin);
    if (path === '/.well-known/oauth-protected-resource/mcp')
      return json({ resource: origin + '/mcp', authorization_servers: [origin], bearer_methods_supported: ['header'] });
    if (path === '/.well-known/oauth-protected-resource')
      return json({ resource: origin, authorization_servers: [origin], bearer_methods_supported: ['header'] });
    if (
      path === '/.well-known/oauth-authorization-server' ||
      path === '/.well-known/oauth-authorization-server/mcp' ||
      path === '/.well-known/openid-configuration'
    )
      return json(metadata(origin));
    if (path === '/register' && m === 'POST') return register(request, env);
    if (path === '/authorize' && m === 'GET') return authorize(url, env);
    if (path === '/callback' && m === 'GET') return callback(url, env);
    if (path === '/consent' && m === 'POST') return consent(request, env);
    if (path === '/token' && m === 'POST') return token(request, env);
    return json({ error: 'not_found' }, 404);
  }
};
export { get, put, take, sha, json, fromB64u, now };
