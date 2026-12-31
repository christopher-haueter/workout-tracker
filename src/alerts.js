// Notifications. Only the Worker reads this file; it is never served. The sending, the push keys and the switches live in a
// separate small Worker (gym-alerts); this file works out what to remind of and passes on what the phone asks.
import { json } from './oauth.js';
import { activeProgram } from './store.js';
import { bodyOf, daysOf, lowDay, LOW, weekPlan, gymTimeOn } from './rules.js';
import { zoneOf, localDay, savedTimes } from './gcal.js';
const store = (env) => env.ALERTS.get(env.ALERTS.idFromName('owner'));
// The moment a wall clock shows date and time in a zone.
export function wallTime(date, time, tz) {
  const want = Date.parse(date + 'T' + time + ':00Z');
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const shows = (ms) => {
    const p = {};
    for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
    return Date.parse(p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':00Z');
  };
  let t = want;
  for (let i = 0; i < 3; i++) t += want - shows(t);
  return t;
}
// When a planned session starts: the time of its calendar event, which may have been moved there, else the usual gym time.
function startOf(date, saved, times, tz) {
  const s = String(saved || '');
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d.*(Z|[+-]\d\d:\d\d)$/.test(s)) return Date.parse(s);
  return wallTime(date, /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(s) ? s.slice(11, 16) : gymTimeOn(date, times), tz);
}
export async function sessionsAhead(env, now) {
  const rows = (sql) =>
    env.DB.prepare(sql)
      .all()
      .then((r) => r.results);
  const [sessions, programs, entries, lifts, events] = await Promise.all([
    rows('SELECT id, program_version, day_id, status, started_at, finished_at FROM session'),
    rows("SELECT * FROM program WHERE status = 'active'"),
    rows("SELECT id, kind, date, data, deleted_at FROM entry WHERE kind IN ('week', 'setting')"),
    rows('SELECT id, name FROM lift'),
    rows('SELECT date, start FROM cal_event').catch(() => []) // no table before the calendar is linked
  ]);
  const program = activeProgram(programs);
  const tz = zoneOf(entries);
  if (!program) return { tz: tz, list: [] };
  const local = localDay(tz);
  const today = local(now);
  const times = savedTimes(entries);
  const body = bodyOf(program);
  const begun = sessions.some((s) => s.status === 'in_progress' && s.started_at && local(s.started_at) === today);
  const list = [];
  for (const c of weekPlan(program, { sessions: sessions, sets: [], results: [] }, entries, today, local).all) {
    if (!c.workout || (c.date === today && begun)) continue;
    const ev = events.find((e) => e.date === c.date);
    const start = startOf(c.date, ev && ev.start, times, tz);
    if (!(start > now)) continue;
    const day = c.workout.id === LOW.id ? lowDay(body) : daysOf(body).find((d) => d.id === c.workout.id);
    const first = day.lifts[0] && lifts.find((l) => l.id === day.lifts[0].id);
    const at = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
      new Date(start)
    );
    list.push({
      start: start,
      title: c.workout.name + ' at ' + at,
      body: day.lifts.length + ' exercises' + (first ? ', starting with ' + first.name : '') + '.'
    });
  }
  return { tz: tz, list: list };
}
// Brings the reminders in step with the plan. Safe to call at any time and as often as needed.
export async function planAlerts(env) {
  if (!env.ALERTS) return;
  const p = await sessionsAhead(env, Date.now());
  await store(env).plan(p.tz, p.list);
}
// The /api/alerts endpoints. They sit behind the same sign-in as the rest of /api.
export async function handleAlerts(env, path, body) {
  if (!env.ALERTS) return json({ off: true });
  const s = store(env);
  const what = path.slice('/api/alerts/'.length);
  const here = typeof body.endpoint === 'string' ? body.endpoint : null;
  if (what === 'status') return json(await s.status(here));
  if (what === 'on') {
    const r = await s.subscribe(body.sub || {});
    if (!r) return json({ error: 'bad_device' }, 400);
    await planAlerts(env);
    return json(r);
  }
  if (what === 'off') return json(await s.unsubscribe(here));
  if (what === 'prefs') return json(await s.prefs({ gym: body.gym, rest: body.rest, lead: body.lead }, here));
  if (what === 'test') return json(await s.test(here));
  if (what === 'rest') return json({ ok: await s.rest(Number(body.n), Number(body.ms), body.title, body.body, body.more) });
  if (what === 'rest-off') return json({ ok: await s.restOff(Number(body.n)) });
  return json({ error: 'not_found' }, 404);
}
