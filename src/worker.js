// Strength tracker Worker: serves the app shell, the /api endpoints and the Claude connector.
import oauth, { json, fromB64u, now } from './oauth.js';
import { handleMcp } from './mcp.js';
import { TABLES, BUMP, SEQ, ensureSeed, nowIso, ours } from './store.js';
import { handleCalendarApi, handleHook, calendarSync } from './gcal.js';
import { handleCount, usagePage } from './usage.js';
import { handleAlerts, planAlerts } from './alerts.js';
import { saveUse, purgeUse } from './uselog.js';
import { handleRead } from './read.js';
import { handleChat, purgeChats } from './chat.js';
import APP_HTML from './app.html';
import APP_JS from './app.js.txt';
import RULES_JS from './rules.js.txt';
import SW_JS from './sw.js.txt';
import MAP_JS from './map.js.txt';
import SHOT_JS from './shot.js.txt';
import TALK_JS from './talk.js.txt';
import DEMO_JS from './demo.js.txt';
import SCREEN_JS from './screen.js.txt';
import ICON from './icon.b64.txt';
const enc = new TextEncoder();
const dec = new TextDecoder();
const MANIFEST = {
  name: 'Strength tracker',
  short_name: 'Strength',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#0F1114',
  theme_color: '#0F1114',
  icons: [{ src: '/icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' }]
};
// The guest demo: the same page and the same app code, under /demo. Its own rules let the page reach nothing but the count.
const DEMO_HTML = APP_HTML.replace('src="/app.js"', 'src="/demo/app.js"')
  .replace(
    '<title>Strength tracker</title>',
    '<title>Strength tracker demo</title>\n<meta name="robots" content="noindex">\n<meta name="description" content="Try a strength training app with a made-up log.">'
  )
  .replace('<link rel="manifest" href="/manifest.webmanifest">\n', '');
const demoHeaders = (origin) => ({
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src " +
    origin +
    "/demo/count; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
});
let certs = null;
let certsAt = 0;
async function accessKey(env, kid) {
  if (!certs || Date.now() - certsAt > 3600000 || !certs.some((k) => k.kid === kid)) {
    certs = (await (await fetch(env.TEAM_DOMAIN + '/cdn-cgi/access/certs')).json()).keys || [];
    certsAt = Date.now();
  }
  return certs.find((k) => k.kid === kid) || null;
}
// Returns the signed-in email when the request carries a valid Access token for this app, else null.
async function accessEmail(request, env) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion') || '';
  const p = token.split('.');
  if (p.length !== 3) return null;
  try {
    const header = JSON.parse(dec.decode(fromB64u(p[0])));
    const claims = JSON.parse(dec.decode(fromB64u(p[1])));
    if (header.alg !== 'RS256') return null;
    const jwk = await accessKey(env, header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64u(p[2]), enc.encode(p[0] + '.' + p[1]));
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!ok || !aud.includes(env.API_AUD) || !claims.exp || claims.exp < now()) return null;
    const email = String(claims.email || '').toLowerCase();
    return email && email === String(env.ALLOWED_EMAIL).toLowerCase() ? email : null;
  } catch (e) {
    return null;
  }
}
function upsert(env, t, row) {
  const cfg = TABLES[t];
  if (cfg.noteOnly)
    return env.DB.prepare(
      'UPDATE lift SET setup_note = ?1, updated_at = ?2, server_seq = ' + SEQ + ' WHERE id = ?3 AND ?2 > updated_at'
    ).bind(row.setup_note === undefined ? null : row.setup_note, row.updated_at, row.id);
  const cols = cfg.cols;
  const sets = cols
    .filter((c) => !cfg.pk.includes(c))
    .map((c) => c + ' = excluded.' + c)
    .join(', ');
  const sql =
    'INSERT INTO ' +
    t +
    ' (' +
    cols.join(', ') +
    ', server_seq) VALUES (' +
    cols.map((c, i) => '?' + (i + 1)).join(', ') +
    ', ' +
    SEQ +
    ') ON CONFLICT(' +
    cfg.pk.join(', ') +
    ') DO UPDATE SET ' +
    sets +
    ', server_seq = excluded.server_seq WHERE excluded.updated_at > ' +
    t +
    '.updated_at';
  return env.DB.prepare(sql).bind(...cols.map((c) => (row[c] === undefined ? null : row[c])));
}
const PAGE = 2000;
async function sync(env, body) {
  await ensureSeed(env);
  const sent = Array.isArray(body.changes) ? body.changes.slice(0, 500) : [];
  const valid = sent.filter(
    (c) =>
      c &&
      TABLES[c.table] &&
      !TABLES[c.table].readOnly &&
      c.row &&
      typeof c.row.updated_at === 'string' &&
      TABLES[c.table].pk.every((k) => c.row[k] !== undefined && c.row[k] !== null) &&
      (c.table !== 'entry' ||
        (typeof c.row.data === 'string' && c.row.data.length <= 4000 && /^[a-z]{2,12}$/.test(String(c.row.kind))))
  );
  if (valid.length) {
    const stmts = [];
    for (const c of valid) {
      stmts.push(env.DB.prepare(BUMP));
      stmts.push(upsert(env, c.table, c.row));
    }
    await env.DB.batch(stmts);
  }
  const cursor = Number(body.cursor) || 0;
  const changes = [];
  let max = cursor;
  let cap = Infinity; // a full page: the phone asks again from here, so no row is skipped
  for (const t of Object.keys(TABLES)) {
    const rows = (
      await env.DB.prepare('SELECT * FROM ' + t + ' WHERE server_seq > ?1 ORDER BY server_seq LIMIT ' + PAGE)
        .bind(cursor)
        .all()
    ).results;
    if (rows.length === PAGE) cap = Math.min(cap, rows[PAGE - 1].server_seq - 1);
    for (const r of rows) {
      if (r.server_seq > max) max = r.server_seq;
      if (t === 'entry' && !ours(r)) continue;
      const row = {};
      for (const c of TABLES[t].cols) row[c] = r[c];
      changes.push({ table: t, row: row });
    }
  }
  return { cursor: Math.min(max, cap), more: cap < max, accepted: valid.length, changes: changes };
}
async function decide(env, version, decision) {
  const p = await env.DB.prepare('SELECT version, status FROM program WHERE version = ?1').bind(version).first();
  if (!p || p.status !== 'pending') return json({ error: 'not_pending' }, 409);
  const t = nowIso();
  const stmts = [];
  if (decision === 'approve') {
    stmts.push(env.DB.prepare(BUMP));
    stmts.push(
      env.DB.prepare('UPDATE program SET status = ?1, updated_at = ?2, server_seq = ' + SEQ + ' WHERE status = ?3').bind(
        'retired',
        t,
        'active'
      )
    );
    stmts.push(env.DB.prepare(BUMP));
    stmts.push(
      env.DB.prepare(
        'UPDATE program SET status = ?1, decided_at = ?2, updated_at = ?2, server_seq = ' + SEQ + ' WHERE version = ?3'
      ).bind('active', t, version)
    );
  } else if (decision === 'reject') {
    stmts.push(env.DB.prepare(BUMP));
    stmts.push(
      env.DB.prepare(
        'UPDATE program SET status = ?1, decided_at = ?2, updated_at = ?2, server_seq = ' + SEQ + ' WHERE version = ?3'
      ).bind('rejected', t, version)
    );
  } else {
    return json({ error: 'bad_decision' }, 400);
  }
  await env.DB.batch(stmts);
  return json({ ok: true, version: version, status: decision === 'approve' ? 'active' : 'rejected' });
}
// The calendar first, then the reminders, which go by the calendar's times. A reminder that is no longer wanted goes at once.
async function follow(env) {
  await planAlerts(env).catch(() => {});
  await calendarSync(env).catch(() => {});
  await planAlerts(env).catch(() => {});
}
// Changes that can move a planned session, so the calendar should be brought in step.
function touchesPlan(body) {
  return (
    Array.isArray(body.changes) &&
    body.changes.some(
      (c) =>
        c &&
        c.row &&
        (c.table === 'session' ||
          (c.table === 'entry' && /^(week:|setting:(low_mode|week_target|gym_time|gym_time_weekend)$)/.test(String(c.row.id))))
    )
  );
}
// The browser is signed in with a cookie, and a page on another site could make it send that along. So a write has to be JSON, which
// another site can't send without being allowed to, and when the browser names the page it came from, that has to be this app.
function fromApp(request, url) {
  const origin = request.headers.get('Origin');
  return /^application\/json\b/i.test(request.headers.get('Content-Type') || '') && (!origin || origin === url.origin);
}
async function api(request, env, url, ctx) {
  const email = await accessEmail(request, env);
  if (!email) return json({ error: 'signed_out' }, 401);
  const path = url.pathname;
  const m = request.method;
  if (m !== 'GET' && m !== 'HEAD' && !fromApp(request, url)) return json({ error: 'wrong_origin' }, 403);
  if (path === '/api/login') return Response.redirect(url.origin + '/', 302);
  if (path === '/api/me') return json({ email: email });
  if (path === '/api/usage' && m === 'GET') return usagePage(env, url.origin, request.cf && request.cf.timezone);
  if (path === '/api/read') {
    try {
      return await handleRead(request, env);
    } catch (e) {
      return json({ error: 'failed' }, 503);
    }
  }
  let body = {};
  if (m === 'POST') {
    try {
      body = await request.json();
    } catch (e) {
      return json({ error: 'bad_json' }, 400);
    }
  }
  if (path.startsWith('/api/calendar/')) {
    const res = await handleCalendarApi(request, env, url, body, ctx);
    if (res) return res;
  }
  if (path.startsWith('/api/alerts/') && m === 'POST') {
    try {
      return await handleAlerts(env, path, body);
    } catch (e) {
      return json({ error: 'alerts_failed' }, 503);
    }
  }
  if (path === '/api/use' && m === 'POST') {
    try {
      return json(await saveUse(env, body, Date.now()));
    } catch (e) {
      return json({ error: 'use_failed' }, 503);
    }
  }
  if (path === '/api/chat' || path === '/api/chat/delete') return handleChat(request, env, ctx, url, body);
  if (path === '/api/sync' && m === 'POST') {
    try {
      const out = await sync(env, body);
      if (touchesPlan(body)) ctx.waitUntil(follow(env));
      return json(out);
    } catch (e) {
      return json({ error: 'sync_failed', detail: String(e.message || e).slice(0, 200) }, 400);
    }
  }
  const dm = path.match(/^\/api\/program\/(\d+)\/decision$/);
  if (dm && m === 'POST') {
    const res = await decide(env, Number(dm[1]), body.decision);
    ctx.waitUntil(follow(env));
    return res;
  }
  return json({ error: 'not_found' }, 404);
}
function file(body, type, extra) {
  return new Response(body, { headers: Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-cache' }, extra || {}) });
}
export default {
  // Every 15 minutes: keeps the calendar in step even when no notification arrived, and rolls the plan forward.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(follow(env));
    ctx.waitUntil(purgeUse(env, event.scheduledTime).catch(() => {}));
    ctx.waitUntil(purgeChats(env, event.scheduledTime).catch(() => {}));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === '/' || path === '/index.html')
      return file(APP_HTML, 'text/html; charset=utf-8', { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    if (path === '/app.js') return file(APP_JS, 'text/javascript; charset=utf-8');
    if (path === '/rules.js') return file(RULES_JS, 'text/javascript; charset=utf-8');
    if (path === '/map.js' || path === '/demo/map.js') return file(MAP_JS, 'text/javascript; charset=utf-8');
    if (path === '/shot.js') return file(SHOT_JS, 'text/javascript; charset=utf-8');
    if (path === '/talk.js') return file(TALK_JS, 'text/javascript; charset=utf-8');
    if (path === '/sw.js') return file(SW_JS, 'text/javascript; charset=utf-8');
    if (path === '/manifest.webmanifest') return file(JSON.stringify(MANIFEST), 'application/manifest+json');
    if (path === '/icon.png') return file(fromB64u(ICON.trim()), 'image/png', { 'Cache-Control': 'public, max-age=86400' });
    if (path === '/demo' || path === '/demo/') return file(DEMO_HTML, 'text/html; charset=utf-8', demoHeaders(url.origin));
    if (path === '/demo/app.js') return file(APP_JS, 'text/javascript; charset=utf-8');
    if (path === '/demo/rules.js') return file(RULES_JS, 'text/javascript; charset=utf-8');
    if (path === '/demo/demo.js') return file(DEMO_JS, 'text/javascript; charset=utf-8');
    if (path === '/demo/screen.js') return file(SCREEN_JS, 'text/javascript; charset=utf-8');
    if (path === '/demo/count') return handleCount(request, env, url.origin);
    if (path === '/api' || path.startsWith('/api/')) return api(request, env, url, ctx);
    if (path === '/gcal/hook') return handleHook(request, env, ctx, () => planAlerts(env).catch(() => {}));
    if (path === '/mcp') return handleMcp(request, env, url.origin);
    return oauth.fetch(request, env);
  }
};
