// How the app is used: a light log in this database, and the times between sets. Only the Worker reads this file; it is never served.
// Table use_log is on its own. It never syncs back to the phone, holds nothing that was typed, and keeps 90 days.
import { bodyOf, daysOf, lowDay, LOW, defFor, gaps } from './rules.js';
export const KEEP = 90 * 86400000;
const WHAT = ['screen', 'undo', 'lower', 'weight', 'swap', 'skip', 'timer', 'error', 'use', 'job'];
// Every screen and part that is counted, where it is, and the app version that first counted it. So one that was never used is still listed,
// and a new one is not taken for unused. A part with a fourth value is counted from another kind of row. Add a new part here and in app.js.
const VIEWS = {
  food: ['Food', 16],
  today: ['Workout, before Start', 16],
  workout: ['Workout', 16],
  lift: ['The page of one exercise', 16],
  progress: ['Progress', 16],
  checkin: ['Check-in', 16],
  goals: ['Goals and focus', 16]
};
export const PARTS = {
  meal_tick: ['Food: tick a usual meal', 16],
  food_shortcut: ['Food: tap a food', 16],
  food_grams: ['Food: type the grams', 16],
  food_yesterday: ['Food: finish yesterday, only shown when it has gaps', 16],
  food_counters: ['Food: sweets, fruit and vegetables', 16],
  extra_activity: ['Food: extra activity and daily habits', 16],
  usual_meals: ['Food: change the usual meals', 16],
  choose_workout: ['Workout: pick another workout before Start', 16],
  plan_days: ['Workout: change the days of this week', 16],
  low_mode: ['Workout: low mode on or off', 16],
  review_plan: ['Workout: read a plan that waits for approval, only shown when there is one', 16],
  effort: ['Workout: rate the effort', 16],
  hold_to_clear: ['Workout: hold a set to clear it', 16, 'undo', 'hold'],
  skip_rest: ['Workout: skip a rest', 16, 'skip', 'rest'],
  rest_large: ['Workout: large rest timer', 16],
  exercise_timer: ['Workout: timer of a set in seconds', 16, 'timer', 'start'],
  demo_video: ['Exercise page: demo video', 16],
  swap: ['Exercise page: swap the exercise', 16, 'swap'],
  change_weight: ['Exercise page: change the weight', 16, 'weight'],
  setup_note: ['Exercise page: setup note', 16],
  rower_numbers: ['Workout: metres rowed by hand, only after a rower set', 16],
  rower_photo: ['Workout: photo of the rower’s screen, only after a rower set', 16],
  map_muscles: ['Progress: back to Muscles, the view it opens on', 16],
  map_strength: ['Progress: Strength', 16],
  map_stamina: ['Progress: Stamina', 16],
  map_muscle: ['Progress: one muscle', 16],
  map_session: ['Progress: one session', 16],
  map_exercise: ['Progress: one exercise', 16],
  map_older: ['Progress: older sessions, only shown when there are some', 16],
  map_rules: ['Progress: how weight goes up', 16],
  goal_open: ['Goals and focus: open an entry', 16],
  goal_check: ['Goals and focus: confirm or refuse what Claude suggested', 16],
  goal_change: ['Goals and focus: change an entry by hand', 16],
  goal_add: ['Goals and focus: add by hand', 16],
  weigh_in: ['Check-in: waist or weight', 16],
  checkin_photos: ['Check-in: photos taken', 16],
  alerts: ['Check-in: alerts on, off or changed', 16],
  timer_sound: ['Check-in and timer: sound on or off', 16],
  sound_when_silent: ['Check-in: sound in silent mode', 16],
  calendar_sync: ['Check-in: calendar sync by hand', 16],
  demo_visits: ['Check-in: demo visits', 16],
  tell_claude: ['Tell Claude, opened', 16],
  note_sent: ['Tell Claude, saved as a note', 16],
  chat_sent: ['Tell Claude, a message to the live chat', 17],
  chat_review: ['Tell Claude: Review under a plan from the chat, only shown when there is one', 17],
  chat_goals: ['Tell Claude: check what the chat suggested for Goals and focus, only shown when there is something', 17],
  chat_old: ['Tell Claude: earlier chats', 17]
};
const JOBS = {
  first_set: 'From Start to the first logged set, warm-up included',
  meal: 'From the Food screen to the first food logged on it'
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const fits = (e) =>
  e.what === 'use'
    ? has(PARTS, e.detail) && !PARTS[e.detail][2]
    : e.what === 'job'
      ? has(JOBS, String(e.detail).replace(/_(seconds|taps)$/, ''))
      : true;
const word = (v, max) => (typeof v === 'string' && v.length <= max && /^[\w .:+-]+$/.test(v) ? v : null);
const whole = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
// One request from the phone: { events: [...] }. What does not fit is dropped, and a row that arrives twice is written once.
export async function saveUse(env, body, now) {
  const rows = (Array.isArray(body && body.events) ? body.events.slice(0, 200) : [])
    .filter(
      (e) =>
        e &&
        word(e.id, 40) &&
        WHAT.indexOf(e.what) >= 0 &&
        Number.isInteger(e.at) &&
        e.at > now - KEEP &&
        e.at < now + 86400000 &&
        fits(e)
    )
    .map((e) => ({
      id: e.id,
      at: e.at,
      what: e.what,
      screen: word(e.screen, 12),
      detail: word(e.detail, 60),
      lift: word(e.lift, 40),
      set_no: whole(e.set, 20),
      session: word(e.session, 40),
      n: whole(e.n, 86400),
      times: whole(e.times, 1000) || 1,
      app: whole(e.app, 9999)
    }));
  if (rows.length)
    await env.DB.prepare(
      "INSERT OR IGNORE INTO use_log (id, at, what, screen, detail, lift, set_no, session, n, times, app) SELECT value->>'id', value->>'at', value->>'what', value->>'screen', value->>'detail', value->>'lift', value->>'set_no', value->>'session', value->>'n', value->>'times', value->>'app' FROM json_each(?1)"
    )
      .bind(JSON.stringify(rows))
      .run();
  return { ok: true, saved: rows.length };
}
// Runs once a day from the 15-minute cron. It touches no other table.
export async function purgeUse(env, now) {
  const d = new Date(now);
  if (d.getUTCHours() !== 9 || d.getUTCMinutes() >= 15) return;
  await env.DB.prepare('DELETE FROM use_log WHERE at < ?1')
    .bind(now - KEEP)
    .run();
}
export async function readUse(env, days, now, nameOf) {
  const from = now - days * 86400000;
  const all = (sql) =>
    env.DB.prepare(sql)
      .bind(from)
      .all()
      .then((r) => r.results);
  const [screens, acts, first, taps, jobs] = await Promise.all([
    all(
      "SELECT screen, COUNT(*) AS views, SUM(detail = 'open') AS opened_on, MAX(at) AS last FROM use_log WHERE what = 'screen' AND at >= ?1 GROUP BY screen ORDER BY views DESC"
    ),
    all(
      "SELECT what, detail, lift, SUM(times) AS times, ROUND(AVG(n)) AS seconds, MAX(at) AS last FROM use_log WHERE what NOT IN ('screen', 'use', 'job') AND at >= ?1 GROUP BY what, detail, lift ORDER BY times DESC LIMIT 200"
    ),
    env.DB.prepare('SELECT app, MIN(at) AS at FROM use_log WHERE app IS NOT NULL GROUP BY app')
      .all()
      .then((r) => r.results),
    all(
      "SELECT what, detail, screen, SUM(times) AS times, MAX(at) AS last FROM use_log WHERE what NOT IN ('screen', 'error', 'job') AND at >= ?1 GROUP BY what, detail, screen"
    ),
    all("SELECT detail, n FROM use_log WHERE what = 'job' AND n IS NOT NULL AND at >= ?1")
  ]);
  const time = (t) => new Date(t).toISOString();
  // Counted since the first row of an app version that knows it. null: that version has not reported yet, so there is nothing to say about it.
  const since = (v) => {
    const t = first.filter((x) => x.app >= v).map((x) => x.at);
    return t.length ? time(Math.min(...t)) : null;
  };
  const seen = Object.keys(VIEWS).map((k) => {
    const x = screens.find((y) => y.screen === k);
    const s = since(VIEWS[k][1]);
    return Object.assign(
      { screen: k, what: VIEWS[k][0], views: x ? x.views : s ? 0 : null, opened_on: x ? x.opened_on : s ? 0 : null },
      x ? { last: time(x.last) } : {},
      { counted_since: s }
    );
  });
  const parts = Object.keys(PARTS).map((k) => {
    const [name, v, what, how] = PARTS[k];
    const mine = taps.filter((x) => (what ? x.what === what && (!how || x.detail === how) : x.what === 'use' && x.detail === k));
    const s = since(v);
    const on = {};
    mine.forEach((x) => {
      if (x.screen) on[x.screen] = (on[x.screen] || 0) + x.times;
    });
    return Object.assign(
      { part: k, what: name, times: mine.length || s ? mine.reduce((n, x) => n + x.times, 0) : null },
      mine.length ? { on: on, last: time(Math.max(...mine.map((x) => x.last))) } : {},
      { counted_since: s }
    );
  });
  const job = (k) => {
    const of = (u) => jobs.filter((x) => x.detail === k + '_' + u).map((x) => x.n);
    const s = of('seconds');
    const t = of('taps');
    return Object.assign(
      { job: JOBS[k], measured: s.length },
      s.length ? { typical_seconds: middle(s), fastest_seconds: Math.min(...s) } : {},
      t.length ? { typical_taps: middle(t), fewest_taps: Math.min(...t) } : {}
    );
  };
  const byUse = (key) => (a, b) => (b[key] || 0) - (a[key] || 0);
  const row = (x) =>
    Object.assign(
      { what: x.what, how: x.detail },
      x.lift ? { lift_id: x.lift, name: nameOf(x.lift) } : {},
      { times: x.times },
      x.seconds === null ? {} : { average_seconds: x.seconds },
      { last: time(x.last) }
    );
  return {
    days: days,
    app_opened: screens.reduce((n, x) => n + x.opened_on, 0),
    screens: seen.sort(byUse('views')),
    parts: parts.sort(byUse('times')),
    jobs: Object.keys(JOBS).map(job),
    actions: acts.filter((x) => x.what !== 'error').map(row),
    errors: acts.filter((x) => x.what === 'error').map((x) => ({ where: x.detail, times: x.times, last: time(x.last) }))
  };
}
// Sets that were cleared and maybe logged again: their time says when that was tapped, not when the set was done.
export async function undoneSets(env) {
  try {
    return new Set(
      (
        await env.DB.prepare(
          "SELECT DISTINCT session, lift, set_no FROM use_log WHERE what = 'undo' AND session IS NOT NULL"
        ).all()
      ).results.map((x) => x.session + ':' + x.lift + ':' + (x.set_no - 1))
    );
  } catch (e) {
    return new Set();
  }
}
// When the app's timer was started for a set in seconds: the moment the set began. The last start before the set was logged counts.
export async function timerStarts(env) {
  try {
    const m = {};
    (
      await env.DB.prepare(
        "SELECT session, lift, set_no, MAX(at) AS at FROM use_log WHERE what = 'timer' AND detail = 'start' AND session IS NOT NULL GROUP BY session, lift, set_no"
      ).all()
    ).results.forEach((x) => {
      m[x.session + ':' + x.lift + ':' + (x.set_no - 1)] = x.at;
    });
    return m;
  } catch (e) {
    return {};
  }
}
// The rules for the gaps between taps are in rules.js: the Progress screen uses the same ones.
const middle = (v) => {
  const s = v.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
export function setTimes(data, undone, starts, dateOf, nameOf, since, only) {
  const lifts = {};
  data.sessions
    .filter(
      (s) => (s.status === 'done' || s.status === 'in_progress') && s.started_at && (!since || dateOf(s.started_at) >= since)
    )
    .sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)))
    .forEach((s) => {
      const p = data.programs.find((x) => x.version === s.program_version);
      if (!p) return;
      const body = bodyOf(p);
      const day = s.day_id === LOW.id ? lowDay(body) : daysOf(body).find((d) => d.id === s.day_id) || daysOf(body)[0];
      // The plan as it was for this workout, with the swaps of that day.
      const defOf = (id) => {
        const res = data.results.find((r) => r.session_id === s.id && r.lift_id === id);
        const planned = res ? res.planned_lift_id : id;
        const base = day.lifts.find((l) => l.id === planned);
        return base
          ? Object.assign({}, id === planned ? base : defFor(body, planned, id) || base, {
              planned: planned,
              pair: base.pair,
              rest: base.rest
            })
          : null;
      };
      gaps(
        s,
        data.sets.filter((x) => x.session_id === s.id),
        defOf,
        undone
      ).forEach((g) => {
        if (only && g.lift !== only) return;
        const l = lifts[g.lift] || (lifts[g.lift] = { lift_id: g.lift, name: nameOf(g.lift), compared: [], left_out: {} });
        if (g.why) {
          l.left_out[g.why] = (l.left_out[g.why] || 0) + 1;
          return;
        }
        // Only a start between the two taps can belong to this set.
        const began = starts[g.next.id];
        const rest =
          began > Date.parse(g.next.logged_at) - g.seconds * 1000 && began < Date.parse(g.next.logged_at)
            ? { rest_s: Math.round((began - Date.parse(g.next.logged_at)) / 1000) + g.seconds }
            : {};
        l.compared.push(
          Object.assign(
            { date: dateOf(s.started_at), after_set: g.set },
            g.next.lift_id === g.lift ? {} : { then: nameOf(g.next.lift_id) },
            { planned_rest_s: g.planned, between_sets_s: g.seconds },
            rest,
            g.hold ? { of_which_next_set_s: g.hold } : {}
          )
        );
      });
    });
  return Object.values(lifts).map((l) =>
    Object.assign(
      { lift_id: l.lift_id, name: l.name },
      l.compared.length
        ? {
            latest_planned_rest_s: l.compared[l.compared.length - 1].planned_rest_s,
            typical_between_sets_s: middle(l.compared.map((x) => x.between_sets_s)),
            typical_over_plan_s: middle(l.compared.map((x) => x.between_sets_s - x.planned_rest_s))
          }
        : {},
      { compared: l.compared.slice(-30), left_out: l.left_out }
    )
  );
}
