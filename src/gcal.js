// Two-way link between the app's planned sessions and Google Calendar.
// The calendar decides when: an event dragged to another day moves the planned session, and a deleted event unplans it.
// The app decides what: it creates an event for each planned session, names the workout on it and removes events for unplanned days.
// Nothing here runs until a Google credential is saved and the user has connected.
import { json, now } from './oauth.js';
import { ensureSeed, loadData, activeProgram, BUMP, SEQ, nowIso } from './store.js';
import { weekPlan, weekStats, plannedDays, mondayOf, addDays, LOW, gymTimes, gymTimeOn } from './rules.js';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/calendar/v3';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
// New events last CAL_MINUTES (90 unless set), are held at CAL_PLACE when that is set, and carry two alerts. Their start time comes from GYM_TIMES in rules.js or the two gym time settings.
export const CAL_DEFAULTS = { minutes: 90, zone: 'UTC' };
const MAKE_TABLE =
  'CREATE TABLE IF NOT EXISTS cal_event (event_id TEXT PRIMARY KEY, date TEXT NOT NULL, start TEXT, summary TEXT)';
const PUT_ENTRY =
  'INSERT INTO entry (id, kind, date, data, deleted_at, updated_at, server_seq) VALUES (?1, ?2, ?3, ?4, NULL, ?5, ' +
  SEQ +
  ') ON CONFLICT(id) DO UPDATE SET data = excluded.data, deleted_at = NULL, updated_at = excluded.updated_at, server_seq = excluded.server_seq';

function parse(s) {
  try {
    return JSON.parse(s) || {};
  } catch (e) {
    return {};
  }
}
// Settings and tokens live in server_state under keys that start with gcal_. They are never sent to the phone.
async function getState(env) {
  const rows = (await env.DB.prepare("SELECT key, value FROM server_state WHERE key LIKE 'gcal\\_%' ESCAPE '\\'").all()).results;
  const out = {};
  for (const r of rows) out[r.key.slice(5)] = r.value;
  return out;
}
function setState(env, k, v) {
  if (v === null || v === undefined) return env.DB.prepare('DELETE FROM server_state WHERE key = ?1').bind('gcal_' + k);
  return env.DB.prepare(
    'INSERT INTO server_state (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).bind('gcal_' + k, String(v));
}
function statusOf(st) {
  return {
    configured: !!(st.client_id && st.client_secret),
    connected: !!st.refresh,
    status: st.status || null,
    last_sync: st.last_sync || null,
    live_updates: !!st.channel
  };
}
export async function calendarStatus(env) {
  return statusOf(await getState(env));
}

export function zoneOf(entries) {
  const weeks = entries
    .filter((e) => e.kind === 'week' && !e.deleted_at)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  for (const w of weeks) {
    const tz = parse(w.data).tz;
    if (tz) return tz;
  }
  return CAL_DEFAULTS.zone;
}
export function localDay(tz) {
  let f;
  try {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch (e) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: CAL_DEFAULTS.zone, year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  return (t) => f.format(new Date(t));
}
// The local day an event falls on. All-day events carry a date; timed ones a time with its offset.
function eventDay(ev, local) {
  if (!ev || !ev.start) return null;
  return ev.start.date || (ev.start.dateTime ? local(ev.start.dateTime) : null);
}
function addMinutes(time, minutes) {
  const p = String(time).split(':').map(Number);
  const total = Math.min(23 * 60 + 59, p[0] * 60 + p[1] + minutes);
  const two = (n) => (n < 10 ? '0' : '') + n;
  return two(Math.floor(total / 60)) + ':' + two(total % 60);
}
export function savedTimes(entries) {
  const val = (id) => {
    const e = entries.find((x) => x.id === id && !x.deleted_at);
    return e ? parse(e.data).value : null;
  };
  return gymTimes(val('setting:gym_time'), val('setting:gym_time_weekend'));
}
function eventBody(env, date, time, name, tz) {
  return {
    summary: 'Gym: ' + name,
    location: env.CAL_PLACE || undefined,
    start: { dateTime: date + 'T' + time + ':00', timeZone: tz },
    end: { dateTime: date + 'T' + addMinutes(time, Number(env.CAL_MINUTES) || CAL_DEFAULTS.minutes) + ':00', timeZone: tz },
    extendedProperties: { private: { gym: '1' } },
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 15 },
        { method: 'popup', minutes: 0 }
      ]
    }
  };
}

async function accessToken(env, st) {
  const cached = st.access ? parse(st.access) : null;
  if (cached && cached.t && cached.exp > now() + 60) return cached.t;
  const r = await fetch(TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: st.client_id,
      client_secret: st.client_secret,
      refresh_token: st.refresh,
      grant_type: 'refresh_token'
    }).toString()
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || !b.access_token) {
    const e = new Error('Google sign-in was not renewed (' + (b.error || r.status) + ')');
    e.reconnect = b.error === 'invalid_grant' || b.error === 'invalid_client' || r.status === 401;
    throw e;
  }
  await setState(env, 'access', JSON.stringify({ t: b.access_token, exp: now() + (Number(b.expires_in) || 3600) })).run();
  return b.access_token;
}
async function g(tok, method, path, body) {
  const r = await fetch(API + path, {
    method: method,
    headers: Object.assign({ Authorization: 'Bearer ' + tok }, body ? { 'Content-Type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined
  });
  if (r.status === 204) return {};
  const b = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error('Google Calendar answered ' + r.status + (b.error && b.error.message ? ': ' + b.error.message : ''));
    e.status = r.status;
    e.reconnect = r.status === 401;
    throw e;
  }
  return b;
}
const gone = (e) => {
  if (e.status === 404 || e.status === 410) return null;
  throw e;
};

// Plans or unplans one day. Changes the week's record in memory and returns the statements that store it, or null when nothing changes.
function setPlanned(env, data, st, date, on) {
  const key = mondayOf(date);
  const i = Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(key + 'T00:00:00Z')) / 86400000);
  const row = data.entries.find((e) => e.id === 'week:' + key && !e.deleted_at);
  const w = row ? parse(row.data) : {};
  const target = key === st.now.week ? st.now.target : st.low_mode ? LOW.week_target : st.normal_target;
  const usual = data.entries.find((e) => e.id === 'setting:plan_days' && !e.deleted_at);
  const list = plannedDays(w, target, usual ? parse(usual.data).days : null).slice();
  const at = list.indexOf(i);
  if (on === at >= 0) return null;
  if (on) list.push(i);
  else list.splice(at, 1);
  const text = JSON.stringify(Object.assign({}, w, { plan: list.sort() }));
  if (row) row.data = text;
  else data.entries.push({ id: 'week:' + key, kind: 'week', date: key, data: text, deleted_at: null });
  return [env.DB.prepare(BUMP), env.DB.prepare(PUT_ENTRY).bind('week:' + key, 'week', key, text, nowIso())];
}

// Google tells /gcal/hook when the calendar changes. A channel lasts about a week, so it is renewed before it runs out.
async function ensureWatch(env, st, tok, cal) {
  const ch = st.channel ? parse(st.channel) : null;
  if ((ch && ch.exp > Date.now() + 2 * 86400000) || !st.origin) return;
  const id = crypto.randomUUID();
  const secret = crypto.randomUUID();
  try {
    const r = await g(tok, 'POST', '/calendars/' + cal + '/events/watch', {
      id: id,
      type: 'web_hook',
      address: st.origin + '/gcal/hook',
      token: secret
    });
    await env.DB.batch([
      setState(
        env,
        'channel',
        JSON.stringify({ id: id, rid: r.resourceId, exp: Number(r.expiration) || Date.now() + 6 * 86400000, token: secret })
      ),
      setState(env, 'watch_error', null)
    ]);
    if (ch && ch.id) await g(tok, 'POST', '/channels/stop', { id: ch.id, resourceId: ch.rid }).catch(() => {});
  } catch (e) {
    // Without a channel the 15-minute check still keeps things in step.
    await setState(env, 'watch_error', String(e.message || e).slice(0, 200)).run();
  }
}

async function runSync(env, st) {
  await ensureSeed(env);
  await env.DB.prepare(MAKE_TABLE).run();
  const tok = await accessToken(env, st);
  const cal = encodeURIComponent(st.calendar || 'primary');
  await ensureWatch(env, st, tok, cal);
  const data = await loadData(env);
  const program = activeProgram(data.programs);
  if (!program) return { skipped: 'no_plan' };
  const tz = zoneOf(data.entries);
  const local = localDay(tz);
  const today = local(Date.now());
  const horizon = addDays(mondayOf(today), 13);
  const stats = weekStats(data, data.entries, today, local);
  const rows = (await env.DB.prepare('SELECT event_id, date, start FROM cal_event').all()).results;
  const query = new URLSearchParams({
    privateExtendedProperty: 'gym=1',
    singleEvents: 'true',
    showDeleted: 'false',
    maxResults: '250',
    timeMin: addDays(today, -1) + 'T12:00:00Z',
    timeMax: addDays(horizon, 2) + 'T12:00:00Z'
  });
  const listed = await g(tok, 'GET', '/calendars/' + cal + '/events?' + query.toString());
  const byId = {};
  for (const ev of listed.items || []) {
    if (ev.status !== 'cancelled') byId[ev.id] = ev;
  }
  const stmts = [];
  const out = { from_calendar: 0, created: 0, removed: 0, renamed: 0 };
  const drop = (id) => stmts.push(env.DB.prepare('DELETE FROM cal_event WHERE event_id = ?1').bind(id));
  const push = (list) => {
    if (list) for (const s of list) stmts.push(s);
    return !!list;
  };

  // 1. Calendar to app: what happened to each event the app put there.
  const live = [];
  for (const r of rows) {
    if (r.date < today) {
      drop(r.event_id);
      continue;
    }
    let ev = byId[r.event_id];
    if (!ev) {
      ev = await g(tok, 'GET', '/calendars/' + cal + '/events/' + encodeURIComponent(r.event_id)).catch(gone);
      if (ev && ev.status === 'cancelled') ev = null;
    }
    if (!ev) {
      // Deleted in the calendar: the day is no longer planned.
      if (push(setPlanned(env, data, stats, r.date, false))) out.from_calendar++;
      drop(r.event_id);
      continue;
    }
    const day = eventDay(ev, local);
    if (day && day !== r.date) {
      // Dragged to another day: the planned session moves with it.
      push(setPlanned(env, data, stats, r.date, false));
      out.from_calendar++;
      if (day >= today && day <= horizon) {
        push(setPlanned(env, data, stats, day, true));
        stmts.push(env.DB.prepare('UPDATE cal_event SET date = ?1 WHERE event_id = ?2').bind(day, r.event_id));
        live.push({ id: r.event_id, date: day, ev: ev, start: r.start });
      } else drop(r.event_id);
      continue;
    }
    live.push({ id: r.event_id, date: r.date, ev: ev, start: r.start });
  }

  // 2. App to calendar: one event for each planned session still ahead, this week and next.
  const plan = weekPlan(program, data, data.entries, today, local);
  const want = {};
  const doneOn = {};
  for (const c of plan.all) {
    if (c.workout) want[c.date] = c.workout.name;
    if (c.done) doneOn[c.date] = 1;
  }
  const seen = {};
  const path = (id) => '/calendars/' + cal + '/events/' + encodeURIComponent(id);
  for (const m of live) {
    if (seen[m.date] || (!want[m.date] && !doneOn[m.date])) {
      // A second event on one day, or a day the app no longer plans.
      await g(tok, 'DELETE', path(m.id)).catch(gone);
      drop(m.id);
      out.removed++;
      continue;
    }
    if (!want[m.date]) {
      drop(m.id);
      continue;
    } // The session was done: the event stays as a record.
    seen[m.date] = 1;
    // The event's own time, which may have been changed in the calendar: the reminder goes by it.
    const start = m.ev.start.dateTime || m.date;
    if (start !== m.start) stmts.push(env.DB.prepare('UPDATE cal_event SET start = ?1 WHERE event_id = ?2').bind(start, m.id));
    const title = 'Gym: ' + want[m.date];
    if (m.ev.summary !== title) {
      await g(tok, 'PATCH', path(m.id), { summary: title });
      out.renamed++;
    }
  }
  const times = savedTimes(data.entries);
  // Events the app made before a disconnect are still there: take one back instead of adding a second.
  const known = {};
  for (const r of rows) known[r.event_id] = 1;
  const spare = {};
  for (const ev of Object.values(byId)) {
    const d = eventDay(ev, local);
    if (d && !known[ev.id] && !spare[d]) spare[d] = ev;
  }
  for (const date of Object.keys(want).sort()) {
    if (seen[date]) continue;
    const title = 'Gym: ' + want[date];
    let ev = spare[date];
    if (ev) {
      if (ev.summary !== title) {
        await g(tok, 'PATCH', path(ev.id), { summary: title });
        out.renamed++;
      }
      stmts.push(
        env.DB.prepare('INSERT OR REPLACE INTO cal_event (event_id, date, start, summary) VALUES (?1, ?2, ?3, ?4)').bind(
          ev.id,
          date,
          ev.start.dateTime || date,
          title
        )
      );
      continue;
    }
    const time = gymTimeOn(date, times);
    ev = await g(tok, 'POST', '/calendars/' + cal + '/events', eventBody(env, date, time, want[date], tz));
    stmts.push(
      env.DB.prepare('INSERT OR REPLACE INTO cal_event (event_id, date, start, summary) VALUES (?1, ?2, ?3, ?4)').bind(
        ev.id,
        date,
        date + 'T' + time,
        title
      )
    );
    out.created++;
  }
  if (stmts.length) await env.DB.batch(stmts);
  return out;
}

// One sync at a time. A request that arrives while one is running asks for another pass when it ends.
export async function calendarSync(env, again) {
  const st = await getState(env);
  if (!st.refresh || !st.client_id || !st.client_secret) return { skipped: 'not_connected' };
  if (st.status === 'reconnect') return { skipped: 'reconnect' };
  const t = Date.now();
  const lock = await env.DB.prepare(
    "INSERT INTO server_state (key, value) VALUES ('gcal_lock', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE CAST(server_state.value AS INTEGER) < ?2 RETURNING value"
  )
    .bind(String(t), t - 60000)
    .first();
  if (!lock) {
    await setState(env, 'pending', '1').run();
    return { skipped: 'busy' };
  }
  let result;
  try {
    result = await runSync(env, st);
    await env.DB.batch([setState(env, 'status', 'ok'), setState(env, 'last_sync', nowIso())]);
  } catch (e) {
    result = { error: String(e.message || e).slice(0, 200) };
    await setState(env, 'status', e.reconnect ? 'reconnect' : 'error: ' + result.error).run();
  }
  await env.DB.prepare("DELETE FROM server_state WHERE key = 'gcal_lock'").run();
  const pending = await env.DB.prepare("DELETE FROM server_state WHERE key = 'gcal_pending' RETURNING value").first();
  if (pending && !again && !result.error) return calendarSync(env, true);
  return result;
}

// Google's notification that something on the calendar changed. It carries no detail, so it starts a sync.
// after runs once the sync has ended.
export async function handleHook(request, env, ctx, after) {
  const st = await getState(env);
  const ch = st.channel ? parse(st.channel) : null;
  const ok = ch && request.headers.get('X-Goog-Channel-ID') === ch.id && request.headers.get('X-Goog-Channel-Token') === ch.token;
  if (!ok) return new Response(null, { status: 404 });
  if (request.headers.get('X-Goog-Resource-State') !== 'sync')
    ctx.waitUntil(
      calendarSync(env)
        .catch(() => {})
        .then(after)
    );
  return new Response(null, { status: 200 });
}

// The /api/calendar endpoints. They sit behind the same sign-in as the rest of /api.
export async function handleCalendarApi(request, env, url, body, ctx) {
  const path = url.pathname;
  const post = request.method === 'POST';
  const st = await getState(env);
  if (path === '/api/calendar/status') return json(statusOf(st));
  if (path === '/api/calendar/config' && post) {
    const id = String(body.client_id || '').trim();
    const secret = String(body.client_secret || '').trim();
    if (id.length < 10 || id.length > 200 || secret.length < 10 || secret.length > 200)
      return json({ error: 'bad_credential' }, 400);
    await env.DB.batch([
      setState(env, 'client_id', id),
      setState(env, 'client_secret', secret),
      setState(env, 'refresh', null),
      setState(env, 'access', null),
      setState(env, 'status', null)
    ]);
    return json(statusOf(await getState(env)));
  }
  if (path === '/api/calendar/connect') {
    if (!st.client_id || !st.client_secret) return Response.redirect(url.origin + '/', 302);
    const state = crypto.randomUUID();
    await setState(env, 'oauth_state', state).run();
    const q = new URLSearchParams({
      client_id: st.client_id,
      redirect_uri: url.origin + '/api/calendar/callback',
      response_type: 'code',
      scope: SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      state: state
    });
    return Response.redirect(AUTH + '?' + q.toString(), 302);
  }
  if (path === '/api/calendar/callback') {
    const code = url.searchParams.get('code');
    if (!code || !st.oauth_state || url.searchParams.get('state') !== st.oauth_state)
      return Response.redirect(url.origin + '/?calendar=failed', 302);
    const r = await fetch(TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: code,
        client_id: st.client_id,
        client_secret: st.client_secret,
        redirect_uri: url.origin + '/api/calendar/callback',
        grant_type: 'authorization_code'
      }).toString()
    });
    const b = await r.json().catch(() => ({}));
    if (!r.ok || !b.refresh_token) {
      await env.DB.batch([
        setState(env, 'oauth_state', null),
        setState(env, 'status', 'error: Google did not complete the sign-in (' + (b.error || r.status) + ')')
      ]);
      return Response.redirect(url.origin + '/?calendar=failed', 302);
    }
    await env.DB.batch([
      setState(env, 'refresh', b.refresh_token),
      setState(env, 'access', JSON.stringify({ t: b.access_token, exp: now() + (Number(b.expires_in) || 3600) })),
      setState(env, 'origin', url.origin),
      setState(env, 'status', 'ok'),
      setState(env, 'oauth_state', null),
      setState(env, 'channel', null)
    ]);
    ctx.waitUntil(calendarSync(env).catch(() => {}));
    return Response.redirect(url.origin + '/?calendar=connected', 302);
  }
  if (path === '/api/calendar/disconnect' && post) {
    const ch = st.channel ? parse(st.channel) : null;
    if (ch && ch.id && st.refresh) {
      try {
        const tok = await accessToken(env, st);
        await g(tok, 'POST', '/channels/stop', { id: ch.id, resourceId: ch.rid });
      } catch (e) {
        /* the channel runs out by itself */
      }
    }
    await env.DB.prepare(MAKE_TABLE).run();
    await env.DB.batch([
      setState(env, 'refresh', null),
      setState(env, 'access', null),
      setState(env, 'channel', null),
      setState(env, 'status', null),
      setState(env, 'last_sync', null),
      env.DB.prepare('DELETE FROM cal_event')
    ]);
    return json(statusOf(await getState(env)));
  }
  if (path === '/api/calendar/sync' && post) {
    const result = await calendarSync(env);
    return json({ result: result, status: statusOf(await getState(env)) });
  }
  return null;
}
