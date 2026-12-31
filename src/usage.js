// Visits to the guest demo. Only the Worker reads this file; it is never served.
// The counts live in their own small Worker (gym-demo-usage), so nothing sent here can reach the app's database.
const esc = (s) =>
  String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const BOT = /bot|crawl|spider|slurp|preview|headless|facebookexternalhit|monitor/i;
const store = (env) => env.USAGE.get(env.USAGE.idFromName('demo'));
// Counts come from the demo's own page. Browsers say so in Origin, or in Referer when a beacon has no Origin.
function ownPage(request, origin) {
  const site = request.headers.get('Sec-Fetch-Site');
  const from = request.headers.get('Origin') || request.headers.get('Referer') || '';
  return (!site || site === 'same-origin') && (from === origin || from.startsWith(origin + '/'));
}
// Takes one visit's running totals. Whatever happens the answer is the same empty one, so it never disturbs the demo.
export async function handleCount(request, env, origin) {
  const done = new Response(null, { status: 204 });
  try {
    if (request.method !== 'POST' || !env.USAGE || !ownPage(request, origin) || BOT.test(request.headers.get('User-Agent') || ''))
      return done;
    if (Number(request.headers.get('Content-Length') || 0) > 600) return done;
    const text = await request.text();
    if (text.length > 600) return done;
    // The address only limits how often one sender can write. It is turned into a throwaway code and never stored.
    const mark = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(Math.floor(Date.now() / 60000) + '|' + (request.headers.get('CF-Connecting-IP') || ''))
    );
    // gym-demo-usage drops a visit that lacks one of its numbers. These two counted the Food screen the demo no longer has.
    const v = JSON.stringify(Object.assign({ meals: 0, food: 0 }, JSON.parse(text)));
    await store(env).count(Array.from(new Uint8Array(mark).slice(0, 8)).join('.'), v);
  } catch (e) {
    /* counting is optional */
  }
  return done;
}
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const SCREENS = [
  ['today', 'Workout plan'],
  ['workout', 'In a workout'],
  ['lift', 'Exercise page'],
  ['progress', 'Progress'],
  ['checkin', 'Check-in']
];
function visit(v, when) {
  const did = [];
  if (v.done) did.push('finished ' + (v.done === 1 ? 'a workout' : v.done + ' workouts'));
  if (v.sets) did.push(plural(v.sets, 'set'));
  if (v.plan) did.push('decided on Claude’s suggestion');
  const seen = SCREENS.filter((s) => v[s[0]] > 0).map((s) => s[1]);
  const time = v.sec < 60 ? v.sec + ' s' : Math.round(v.sec / 60) + ' min';
  const from = v.link || (v.ref === 'sign-in page' ? 'Your sign-in page' : v.ref) || 'Opened directly';
  return (
    '<li><div class="row"><b' +
    (v.link ? ' class="tag"' : '') +
    '>' +
    esc(from) +
    '</b><span>' +
    time +
    '</span></div><div class="sub">' +
    esc(when(v.first_at)) +
    (v.link && v.ref ? ' · from ' + esc(v.ref) : '') +
    '</div><div>' +
    esc(did.length ? did.join(', ').replace(/^./, (c) => c.toUpperCase()) : 'Looked around') +
    '</div><div class="sub">' +
    esc(seen.join(', ') || 'Claude’s suggestion only') +
    '</div></li>'
  );
}
// The owner's list, behind the same sign-in as the app's own data.
export async function usagePage(env, origin, tz) {
  let list = null;
  try {
    list = await store(env).list();
  } catch (e) {
    list = null;
  }
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: tz || 'UTC'
    });
  } catch (e) {
    fmt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  }
  const when = (ms) => fmt.format(new Date(ms));
  const body = !list
    ? '<p>The visits did not load. Open this page again in a minute.</p>'
    : list.length
      ? '<ol>' + list.map((v) => visit(v, when)).join('') + '</ol>'
      : '<p>No visits yet.</p>';
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0F1114"><title>Demo visits</title><style>' +
    ':root{--bg:#0F1114;--card:#1A1D22;--ink:#F2F4F7;--mut:#A3ACB8;--acc:#F5B544;--line:#262A31}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;padding:env(safe-area-inset-top) 0 40px}main{max-width:480px;margin:0 auto;padding:20px}a.back{display:inline-flex;align-items:center;min-height:44px;color:var(--mut);font-weight:600;text-decoration:none}h1{margin:0 0 4px;font-size:32px;line-height:1.1;letter-spacing:-.01em}p{color:var(--mut);margin:0 0 14px}ol{list-style:none;margin:20px 0;padding:0}li{padding:14px 0 14px 18px;border-left:3px solid var(--line);margin-left:6px;position:relative}li::before{content:"";position:absolute;left:-9px;top:17px;width:15px;height:15px;border-radius:50%;background:var(--bg);border:4px solid var(--acc)}.row{display:flex;justify-content:space-between;gap:12px;font-size:16px}.row b{overflow-wrap:anywhere}.row span{white-space:nowrap;font-weight:600}.tag{color:var(--acc)}.sub{font-size:13px;color:var(--mut)}section{background:var(--card);border-radius:14px;padding:14px}code{display:block;margin-top:8px;font:14px/1.4 ui-monospace,Menlo,monospace;overflow-wrap:anywhere;user-select:all}code i{font-style:normal;color:var(--acc)}' +
    '</style></head><body><main><a class="back" href="/">‹ App</a><h1>Demo visits</h1><p>' +
    (list && list.length
      ? plural(list.length, 'visit') + (list.length === 200 ? ', newest first. Older ones are left out.' : ', newest first.')
      : 'Each visit to the demo shows here.') +
    ' Your own don’t count in a browser where you’ve signed in to the app.</p><section><b>Name each link you send</b><div class="sub">After from=, put the place you share it, like resume or linkedin. For one application, use a short private code, like k7. Anyone with the link can read it.</div><code>' +
    esc(origin) +
    '/demo?from=<i>resume</i></code></section>' +
    body +
    '</main></body></html>';
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
      'X-Robots-Tag': 'noindex',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    }
  });
}
