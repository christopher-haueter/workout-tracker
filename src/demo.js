// The guest demo: a made-up person's log, the panel around the app, and the usage counts.
// Loaded only by /demo/app.js, never by the real app. Anyone can read this file, so nothing here may come from the real log.
import { targetFor, history, lastDone, nextDay, daysOf, mondayOf } from './rules.js';
import { figure, load } from './map.js';
import { photo } from './screen.js';

// ---- the made-up person ----
const ROWER = { id: 'rower', unit: 'min', sets: 1, reps: 12, max_reps: 12, rest: 60, start: 0, step: 0, alts: [] };
const PRESS = { id: 'overhead-press', sets: 3, reps: 8, max_reps: 8, rest: 120, start: 45, step: 5, alts: ['landmine-press'] };
const SQUAT = {
  id: 'back-squat',
  sets: 3,
  reps: 5,
  max_reps: 5,
  rest: 150,
  start: 95,
  step: 5,
  alts: ['front-squat', 'belt-squat']
};
const ROW = { id: 'chest-row', sets: 3, reps: 8, max_reps: 10, rest: 90, start: 60, step: 10, alts: ['landmine-row'] };
const RAISE = { id: 'knee-raise', sets: 2, reps: 6, max_reps: 15, rest: 60, start: 0, step: 0, alts: ['hollow-hold'] };
const A = [ROWER, SQUAT, PRESS, ROW, RAISE];
const B = [
  ROWER,
  { id: 'trap-deadlift', sets: 2, reps: 5, max_reps: 5, rest: 150, start: 135, step: 10, alts: ['good-morning'] },
  { id: 'bench-press', sets: 3, reps: 6, max_reps: 8, rest: 120, start: 80, step: 10, alts: ['floor-press', 'push-up'] },
  { id: 'wide-pulldown', sets: 3, reps: 8, max_reps: 10, rest: 90, start: 70, step: 10, alts: ['assisted-pull-up'] },
  { id: 'step-up', sets: 2, reps: 8, max_reps: 10, rest: 75, start: 10, step: 5, alts: ['leg-curl'] },
  { id: 'hammer-curl', sets: 2, reps: 9, max_reps: 12, rest: 60, start: 12.5, step: 2.5, alts: [] }
];
const LIBRARY = {
  'front-squat': { start: 65, step: 5 },
  'belt-squat': { start: 90, step: 10 },
  'floor-press': { start: 65, step: 5 },
  'push-up': { start: 0, step: 0 },
  'landmine-row': { start: 35, step: 5 },
  'hollow-hold': { start: 0, step: 0 },
  'good-morning': { start: 45, step: 5 },
  'landmine-press': { start: 25, step: 5 },
  'assisted-pull-up': { start: 40, step: 5 },
  'leg-curl': { start: 40, step: 5 }
};
const plan = (a) => ({
  name: 'Two-day strength',
  warmup: 'Row, then two light sets of the first lift',
  rules: { gap_days: 12, drop: 0.15, stall: 3, round: 2.5 },
  days: [
    { id: 'a', name: 'Workout A', lifts: a },
    { id: 'b', name: 'Workout B', lifts: B }
  ],
  low: { lifts: ['back-squat', 'bench-press', 'wide-pulldown'], sets: 2 },
  library: LIBRARY
});
const LIFTS = [
  ['back-squat', 'Back squat', 'barbell', 'Rack pins at chest height'],
  ['bench-press', 'Bench press', 'barbell'],
  ['chest-row', 'Chest-supported row', 'machine', 'Seat 4, handles close'],
  ['rope-pushdown', 'Rope pushdown', 'cable'],
  ['knee-raise', 'Hanging knee raise', 'bodyweight'],
  ['rower', 'Rowing machine', 'cardio'],
  ['trap-deadlift', 'Hex bar deadlift', 'barbell'],
  ['overhead-press', 'Overhead press', 'barbell'],
  ['wide-pulldown', 'Wide-grip pulldown', 'cable', 'Thigh pad on 3'],
  ['step-up', 'Step-up (each leg)', 'dumbbell'],
  ['hammer-curl', 'Hammer curl', 'dumbbell'],
  ['lateral-lift', 'Side raise', 'dumbbell'],
  ['front-squat', 'Front squat', 'barbell'],
  ['belt-squat', 'Belt squat', 'machine'],
  ['floor-press', 'Floor press', 'barbell'],
  ['push-up', 'Push-up', 'bodyweight'],
  ['landmine-row', 'Landmine row', 'barbell'],
  ['hollow-hold', 'Hollow hold', 'bodyweight'],
  ['good-morning', 'Good morning', 'barbell'],
  ['landmine-press', 'Landmine press', 'barbell'],
  ['assisted-pull-up', 'Assisted pull-up', 'machine'],
  ['leg-curl', 'Leg curl', 'machine']
];
// Where each lift starts to get hard, so the made-up history slows down the way real ones do. The press never gets past its number.
const HARD = {
  'back-squat': 140,
  'bench-press': 110,
  'chest-row': 90,
  'wide-pulldown': 100,
  'trap-deadlift': 225,
  'step-up': 25
};
const WALL = 75;
const MEALS = [
  { id: 'breakfast', n: 'Breakfast', f: 'Eggs on toast', g: 24, at: '08:00' },
  { id: 'lunch', n: 'Lunch', f: 'Chicken wrap', g: 36, at: '12:45' },
  { id: 'snack', n: 'Snack', f: 'Skyr with berries', g: 19, at: '15:45' },
  { id: 'dinner', n: 'Dinner', f: 'Salmon and rice', g: 42, at: '19:15' }
];
const FOODS = [
  { n: 'Eggs on toast', g: 24 },
  { n: 'Chicken wrap', g: 36 },
  { n: 'Skyr with berries', g: 19 },
  { n: 'Salmon and rice', g: 42 },
  { n: 'Lentil soup', g: 18 },
  { n: 'Tuna on crackers', g: 21 },
  { n: 'Yogurt cup', g: 14 },
  { n: 'Oat shake', g: 27 }
];
const WEEKS = 11;
const two = (n) => (n < 10 ? '0' : '') + n;
const ymd = (d) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
// The same numbers every time, so a reload on the same day shows the same log.
function dice(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Eleven weeks up to the moment given, as the tables the app keeps. Today is always a gym day with the workout still to do.
// The weights and reps come from the app's own rules, so every target on screen follows from the history.
export function sample(nowMs) {
  const now = new Date(nowMs);
  const day = (back, h, m) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, h || 0, m || 0);
  const roll = dice(41);
  const out = { session: {}, set_log: {}, lift_result: {}, lift: {}, program: {}, entry: {} };
  const old = day(WEEKS * 7, 9).toISOString();
  LIFTS.forEach((l) => {
    out.lift[l[0]] = { id: l[0], name: l[1], equipment: l[2], setup_note: l[3] || null, updated_at: old };
  });
  const row = (version, status, body, by, why, at) => {
    out.program[version] = {
      version: version,
      status: status,
      body: JSON.stringify(body),
      proposed_by: by,
      rationale: why,
      created_at: at,
      decided_at: status === 'active' ? at : null,
      updated_at: at
    };
  };
  row(1, 'active', plan(A), 'user', 'First plan', old);
  const put = (id, kind, date, data) => {
    out.entry[id] = { id: id, kind: kind, date: date, data: JSON.stringify(data), deleted_at: null, updated_at: old };
  };
  const dow = (d) => (d.getDay() + 6) % 7;
  const gym = [0, 2, 4].map((n) => (dow(now) + n) % 7).sort();
  // One week in low mode: two short sessions kept it on plan.
  const lowWeek = mondayOf(ymd(day(35)));
  put('week:' + lowWeek, 'week', lowWeek, { low: true, target: 3 });
  const data = { sessions: [], sets: [], results: [] };
  const active = out.program[1];
  const body = JSON.parse(active.body);
  let lowDone = 0;
  let slot = 0;
  for (let back = WEEKS * 7 - 1; back >= 1; back--) {
    const d = day(back, 17, 30 + Math.floor(roll() * 20));
    if (gym.indexOf(dow(d)) < 0) continue;
    if (++slot >= 10 && slot <= 12) continue; // a missed week
    const low = mondayOf(ymd(d)) === lowWeek;
    if (low && ++lowDone > 2) continue;
    const w = nextDay(active, data);
    const id = 'demo-' + back;
    let at = d.getTime();
    const s = {
      id: id,
      program_version: 1,
      day_id: low ? 'low' : w.id,
      status: 'done',
      planned_start: null,
      calendar_event_id: null,
      started_at: d.toISOString(),
      finished_at: null,
      updated_at: old
    };
    const lifts = low
      ? daysOf(body)[0]
          .lifts.concat(daysOf(body)[1].lifts)
          .filter((l) => body.low.lifts.indexOf(l.id) >= 0)
          .map((l) => Object.assign({}, l, { sets: 2, low: true }))
      : w.lifts;
    const sets = [];
    lifts.forEach((l) => {
      const t = targetFor(l, history(l.id, data), body.rules, lastDone(data), at);
      const chance = roll() < (HARD[l.id] && t.weight >= HARD[l.id] ? 0.4 : 0.05) && !low && l.id !== ROWER.id;
      const miss = l.id === PRESS.id ? t.weight >= WALL : chance;
      for (let j = 0; j < l.sets; j++) {
        at += (l.rest + 45) * 1000;
        const r = {
          id: id + ':' + l.id + ':' + j,
          session_id: id,
          lift_id: l.id,
          set_index: j,
          weight_lb: t.weight,
          target_reps: t.reps,
          reps: miss && j === l.sets - 1 ? Math.max(1, t.reps - 1 - Math.floor(roll() * 2)) : t.reps,
          logged_at: new Date(at).toISOString(),
          deleted_at: null,
          updated_at: old
        };
        sets.push(r);
        out.set_log[r.id] = r;
      }
      const e = {
        session_id: id,
        lift_id: l.id,
        planned_lift_id: l.id,
        effort: miss ? 'hard' : roll() < 0.25 ? 'easy' : l.id === ROWER.id && roll() < 0.5 ? 'hard' : 'right',
        updated_at: old
      };
      out.lift_result[id + '|' + l.id] = e;
      data.results.push(e);
    });
    // What the rower's screen said: a little faster as the weeks go by.
    if (!low) {
      const pace = 126 + (13 * back) / (WEEKS * 7) + roll() * 3;
      const t = 720 + Math.floor(roll() * 9);
      put('row:' + id, 'row', ymd(d), {
        m: Math.round((t / pace) * 500),
        t: t,
        w: Math.round(2.8 / Math.pow(pace / 500, 3)),
        spm: 24 + Math.floor(roll() * 4)
      });
    }
    s.finished_at = new Date(at).toISOString();
    out.session[id] = s;
    data.sessions.push(s);
    sets.forEach((x) => data.sets.push(x));
  }
  // Weekly check-ins, on Mondays.
  for (let back = WEEKS * 7 - 1; back >= 1; back--) {
    const d = day(back);
    if (dow(d) !== 0) continue;
    const n = WEEKS - back / 7;
    put('checkin:' + ymd(d), 'checkin', ymd(d), {
      weight_lb: Math.round((181 - 0.45 * n + (roll() - 0.5) * 0.8) * 2) / 2,
      waist_in: Math.round((35.75 - 0.12 * n) * 4) / 4,
      photos: roll() < 0.7
    });
  }
  // Two weeks of meals. Today holds the meals that would be eaten by now.
  const mins = now.getHours() * 60 + now.getMinutes();
  for (let back = 14; back >= 0; back--) {
    const date = ymd(day(back));
    MEALS.forEach((m) => {
      if (!back && mins < Number(m.at.slice(0, 2)) * 60 + Number(m.at.slice(3)) + 45) return;
      const other = back && roll() < 0.2 ? FOODS[Math.floor(roll() * FOODS.length)] : null;
      put('food:' + date + ':' + m.id, 'food', date, other ? { n: other.n, g: other.g } : { n: m.f, g: m.g });
    });
    put(
      'day:' + date,
      'day',
      date,
      back
        ? {
            sweets: roll() < 0.3 ? 2 : 1,
            produce: roll() < 0.6 ? 3 : 1,
            acts: roll() < 0.3 && gym.indexOf(dow(day(back))) < 0 ? ['walk'] : []
          }
        : { sweets: 0, produce: 1, acts: [] }
    );
  }
  const set = (k, v) => put('setting:' + k, 'setting', null, v);
  set('plan_days', { days: { 3: gym } });
  set('protein_target', { value: 130 });
  set('meals', { list: MEALS });
  set('foods', { list: FOODS });
  set('weight_goal', { target: 168 });
  set('daily', { list: [['stretch', 'Stretch']] });
  return out;
}

// ---- usage counts ----
// One small record for each visit: which screens, how many sets and workouts, how long, and where the visit came from.
// The id is a random number kept for this tab only. No name, no cookie, and the server keeps no IP address.
const VIEWS = ['today', 'workout', 'lift', 'food', 'progress', 'checkin'];
const COUNT = '/demo/count';
const MAX_SENDS = 50;
const kept = (store, k) => {
  try {
    return window[store].getItem(k);
  } catch (e) {
    return null;
  }
};
const mine = () => !!window.DEMO_PREVIEW || kept('localStorage', 'own-log') === '1';
function newVisit() {
  const b = crypto.getRandomValues(new Uint8Array(12));
  let ref = '';
  try {
    ref = document.referrer ? new URL(document.referrer).hostname : '';
  } catch (e) {
    ref = '';
  }
  const from = String(new URLSearchParams(location.search).get('from') || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const v = {
    id: Array.from(b, (x) => (x < 16 ? '0' : '') + x.toString(16)).join(''),
    from: from,
    ref: ref === location.hostname ? 'sign-in page' : ref.slice(0, 60),
    sec: 0,
    sets: 0,
    done: 0,
    meals: 0,
    plan: 0,
    sends: 0
  };
  VIEWS.forEach((k) => {
    v[k] = 0;
  });
  return v;
}
function counter(S) {
  const off = mine();
  let v = null;
  try {
    v = JSON.parse(kept('sessionStorage', 'demo-visit'));
  } catch (e) {
    v = null;
  }
  if (!v || !v.id) v = newVisit();
  let view = null;
  let active = Date.now();
  let dirty = true;
  let wait = 2; // seconds until the next send
  const tally = () => ({
    sets: Object.values(S.rows.set_log).filter((x) => !x.deleted_at).length,
    done: Object.values(S.rows.session).filter((x) => x.status === 'done').length,
    meals: Object.values(S.rows.entry).filter((x) => x.kind === 'food' && !x.deleted_at).length,
    plan: Object.values(S.rows.program).filter((x) => x.version > 1 && x.status !== 'pending').length
  });
  let last = tally();
  const send = () => {
    if (off || !dirty || v.sends >= MAX_SENDS) return;
    dirty = false;
    wait = 20;
    v.sends++;
    try {
      sessionStorage.setItem('demo-visit', JSON.stringify(v));
    } catch (e) {
      /* counting is optional */
    }
    try {
      if (!navigator.sendBeacon(COUNT, JSON.stringify(v))) dirty = true;
    } catch (e) {
      /* the demo goes on without it */
    }
  };
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - active < 60000) {
      v.sec++;
      dirty = true;
    }
    if (--wait <= 0) send();
  }, 1000);
  ['pointerdown', 'keydown', 'scroll'].forEach((e) =>
    document.addEventListener(
      e,
      () => {
        active = Date.now();
      },
      { passive: true, capture: true }
    )
  );
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') send();
  });
  window.addEventListener('pagehide', send);
  return {
    off: off,
    // Called after every redraw. A reset starts a new tally, so the sample's own rows are never counted.
    see(fresh, shown) {
      const t = tally();
      if (!fresh)
        ['sets', 'done', 'meals', 'plan'].forEach((k) => {
          if (t[k] > last[k]) {
            v[k] += t[k] - last[k];
            dirty = true;
          }
        });
      v.plan = Math.min(v.plan, 1); // changing one’s mind is still one decision
      last = t;
      if (S.view !== view && shown) {
        view = S.view;
        if (VIEWS.indexOf(view) >= 0) {
          v[view]++;
          dirty = true;
        }
      }
    }
  };
}

// ---- the opening ----
// On a phone it comes first and the app opens from it. On a computer it stands beside the app, so what a visitor does shows there at once.
const CSS = `
#demo{--shade:#14171B}
#demo *{min-width:0}
#demo h1{font-size:30px;line-height:1.12;letter-spacing:-.02em;text-wrap:balance}
#demo h1:focus{outline:0}
#demo .top{flex-direction:row;align-items:center;gap:10px;font-size:13px;color:var(--mut)}
#demo .top svg{width:46px;height:18px;flex-shrink:0;fill:none;stroke:var(--acc);stroke-width:5;stroke-linecap:round}
#demo .top svg path:first-child{stroke:var(--edge);stroke-width:3}
#demo .top b{color:var(--ink);font-weight:600}
#demo .front{max-width:480px;margin:0 auto;padding:16px 20px 110px;display:flex;flex-direction:column;gap:16px}
#demo .act{position:fixed;left:0;right:0;bottom:0;z-index:4;background:var(--shade);border-top:1px solid var(--line);padding:12px 20px calc(12px + env(safe-area-inset-bottom));display:flex;gap:10px;justify-content:center}
#demo .act button{height:52px;font-size:16px}
#demo .act .primary{flex:1;max-width:440px}
#demo .act .outline{padding:0 18px;white-space:nowrap}
#demo .foot{display:flex;flex-direction:column;gap:6px}
#demo .tomap{display:flex;align-items:center;gap:14px;width:100%;padding:10px 14px 10px 10px;border:0;border-radius:14px;background:var(--card);text-align:left}
#demo .tomap .map{display:block;width:86px;flex-shrink:0;pointer-events:none}
#demo .tomap .fig text{display:none}
#demo .tomap .grow{display:flex;flex-direction:column;gap:2px}
#demo summary{font-size:14px;font-weight:600;padding:12px 0;cursor:pointer;color:var(--ink)}
#demo ul{margin:0;padding:0 0 4px 18px;display:grid;gap:6px;font-size:14px;line-height:1.45;color:var(--mut)}
#demo .fine{margin:0;font-size:12px;line-height:1.5;color:var(--mut)}
#demo .fine a{color:inherit}
#demo .strip{position:sticky;top:0;display:none;background:var(--shade);border-bottom:1px solid var(--line)}
#demo .strip div{max-width:480px;margin:0 auto;padding:0 12px 0 20px;display:flex;align-items:center;min-height:46px}
#demo .strip .back{flex:1;color:var(--acc);text-align:left}

#demo .shot{position:relative;width:min(100%,46vh,330px);margin:0 auto;border-radius:16px;overflow:hidden;background:#24282E;transition:width .45s cubic-bezier(.3,.7,.2,1)}
#demo .shot canvas{display:block;width:100%;height:auto;aspect-ratio:3/4}
#demo .shot i{position:absolute;width:34px;height:34px;border:0 solid var(--acc);transition:inset .45s}
#demo .shot .a{left:6%;top:4.5%;border-width:4px 0 0 4px}
#demo .shot .b{right:1.5%;top:4.5%;border-width:4px 4px 0 0}
#demo .shot .c{left:6%;bottom:5.5%;border-width:0 0 4px 4px}
#demo .shot .d{right:1.5%;bottom:5.5%;border-width:0 4px 4px 0}
#demo .shot .beam{left:7%;right:3%;width:auto;height:3px;top:6%;border:0;background:var(--acc);opacity:0}
#demo .busy .shot .beam{animation:beam 1.9s linear both}
@keyframes beam{0%{top:6%;opacity:1}95%{top:93%;opacity:1}100%{top:93%;opacity:0}}
#demo .open .shot{width:min(58%,30vh,230px)}
#demo .reads{display:none;width:100%;border-collapse:collapse;font-size:16px;font-variant-numeric:tabular-nums}
#demo .open .reads{display:table}
#demo .reads th,#demo .reads td{height:38px;padding:0 0 0 8px;border-top:1px solid var(--line);text-align:right;font-weight:400;white-space:nowrap}
#demo .reads th{padding:0;text-align:left;color:var(--mut);font-size:14px}
#demo .reads thead th,#demo .reads thead td{height:26px;border:0;font-size:12px;color:var(--mut)}
#demo .reads .none{font-size:13px;color:var(--mut)}
#demo .reads td:last-child{font-weight:700;color:var(--good)}
#demo .reads thead td:last-child{color:var(--mut);font-weight:400}
#demo .reads .odd td{color:var(--acc)}
#demo .reads .odd .none{color:var(--mut)}
#demo .reads .odd td:last-child span{display:inline-block;padding:3px 9px;border:1.5px dashed var(--acc);border-radius:7px;color:var(--acc);font-weight:600;font-size:13px}
#demo .reads td>*{transition:opacity .25s}
#demo .reads td[data-on="0"]>*{opacity:0}

body.demo #app .warm,body.demo #app .rules{display:none}
body.front #app,body.front #nav,body.front #rest,body.front #stage{display:none}
body.inapp #demo .front,body.inapp #demo .act{display:none}
body.inapp #demo .strip{display:block}
body.inapp #demo{position:sticky;top:0;z-index:5}
@media (max-width:360px){#demo .top{font-size:12px;gap:8px}#demo .top svg{width:34px}#demo h1{font-size:26px}#demo .reads{font-size:14px}#demo .front{padding-left:16px;padding-right:16px}}
@media (min-width:1000px){
 body.demo{--w:min(100vw,1200px)}
 body.demo #app,body.demo #nav:not([hidden]){display:flex}
 body.demo #nav:not([hidden]){display:grid}
 body.demo #rest:not([hidden]),body.demo #stage:not([hidden]){display:block}
 body.demo #app{width:460px;margin:0 0 0 calc(50% + var(--w)/2 - 500px);min-height:100vh;border-left:1px solid var(--line);border-right:1px solid var(--line)}
 body.demo #nav,body.demo .rest,body.demo #stage{left:calc(50% + var(--w)/2 - 499px);right:auto;width:458px}
 body.demo #demo{position:fixed;top:0;bottom:0;left:calc(50% - var(--w)/2);width:calc(var(--w) - 500px);overflow:auto;display:flex;flex-direction:column}
 body.demo #demo .front{display:flex;max-width:600px;width:100%;margin:auto;padding:28px 32px}
 body.demo #demo h1{font-size:40px;line-height:1.06}
 body.demo #demo .act{display:flex;position:static;background:none;border:0;padding:0;justify-content:flex-start}
 body.demo #demo .act .primary{flex:none;width:auto;padding:0 28px}
 body.demo #demo .strip{display:none}
}
@media (prefers-reduced-motion:reduce){#demo *{animation:none!important;transition:none!important}}
`;
const BAR = '<svg viewBox="0 0 46 18" aria-hidden="true"><path d="M2 9H44"/><path d="M13 3V15M33 3V15"/></svg>';
const calm = () => window.matchMedia('(prefers-reduced-motion:reduce)').matches;

// What the three readers of read.js answered to this drawn picture on Dec 31, 2026, and what its rule makes of it:
// a number counts when two give it and none gives another one. The screen says 186 watts under the reflection.
// null: that reader wasn't sure enough.
export const READS = { metres: [2910, 2910, 2910], time: [722, 722, 722], watts: [125, 106, null], spm: [26, 26, 26] };
export const LOGGED = { m: 2910, t: 722, spm: 26 };
const ROWS = [
  ['metres', 'Metres'],
  ['time', 'Time'],
  ['watts', 'Watts'],
  ['spm', 'Strokes/min']
];
const said = (k, v) =>
  v === null
    ? '<span class="none">unsure</span>'
    : '<span>' + (k === 'time' ? Math.floor(v / 60) + ':' + two(v % 60) : v) + '</span>';

function rower(el, app) {
  let state = 'ask'; // ask, busy, read
  let pic = null;
  let timers = [];
  const later = (f, ms) => timers.push(setTimeout(f, calm() ? 0 : ms));
  const table = () =>
    '<table class="reads"><thead><tr><th></th><td>AI 1</td><td>AI 2</td><td>AI 3</td><td>Logged</td></tr></thead><tbody>' +
    ROWS.map((r) => {
      const v = READS[r[0]];
      const ok = v.filter((x) => x !== null).every((x) => x === v[0]);
      return (
        '<tr' +
        (ok ? '' : ' class="odd"') +
        '><th>' +
        r[1] +
        '</th>' +
        v.map((x, i) => '<td data-c="' + i + '" data-on="0">' + said(r[0], x) + '</td>').join('') +
        '<td data-c="3" data-on="0">' +
        (ok ? said(r[0], v[0]) : '<span>left blank</span>') +
        '</td></tr>'
      );
    }).join('') +
    '</tbody></table>';
  const show = (c) =>
    el.querySelectorAll('[data-c="' + c + '"]').forEach((x) => {
      x.dataset.on = 1;
    });
  const paint = () => {
    el.className = 'front' + (state === 'busy' ? ' busy open' : state === 'read' ? ' open' : '');
    el.querySelector('h1').textContent =
      state === 'read'
        ? 'Two AIs misread the watts, so the app left them blank.'
        : 'Three AIs read your rower’s screen. Two must agree.';
    el.querySelector('.act').innerHTML =
      state === 'read'
        ? '<button class="primary" data-d="open">See it in the workout</button><button class="outline" data-d="again">Again</button>'
        : '<button class="primary" data-d="read"' +
          (state === 'busy' ? ' disabled' : '') +
          '>' +
          (state === 'busy' ? 'Reading' : 'Read the screen') +
          '</button>';
  };
  return {
    how: [
      'Only the part inside the corners leaves the phone. The photo is never stored.',
      'In tests on 13 pictures made from 3 real photos, no number came out wrong. On 32 spoiled ones, 1 of 192 did.',
      'Without a signal, sets still save on the phone.',
      'Built with AI agents, on Cloudflare Workers and D1.'
    ],
    fine: 'Drawn screen, made-up log. These are the three models’ real answers to it, replayed.',
    html:
      '<div class="shot"><i class="a"></i><i class="b"></i><i class="c"></i><i class="d"></i><i class="beam"></i></div>' +
      table(),
    start() {
      if (!pic) {
        const p = photo();
        pic = document.createElement('canvas');
        pic.width = p.w;
        pic.height = p.h;
        pic.setAttribute('role', 'img');
        pic.setAttribute(
          'aria-label',
          'A rower’s screen: 2,910 metres, 12:02, 26 strokes a minute. A reflection covers the watts.'
        );
        const g = pic.getContext('2d');
        if (g) {
          const d = g.createImageData(p.w, p.h);
          d.data.set(p.data);
          g.putImageData(d, 0, 0);
        }
      }
      el.querySelector('.shot').prepend(pic);
      paint();
      if (state === 'read') [0, 1, 2, 3].forEach(show);
    },
    click(d) {
      if (d === 'again') {
        state = 'ask';
        paint();
        el.querySelectorAll('[data-c]').forEach((x) => {
          x.dataset.on = 0;
        });
        window.scrollTo(0, 0);
        return true;
      }
      if (d !== 'read') return false;
      state = 'busy';
      paint();
      [0, 1, 2].forEach((c) => later(() => show(c), 700 + c * 450));
      later(() => {
        state = 'read';
        show(3);
        paint();
        app.row(LOGGED);
        el.querySelector('h1').focus({ preventScroll: true });
      }, 2100);
      return true;
    },
    stop() {
      timers.forEach(clearTimeout);
      timers = [];
      if (state === 'busy') state = 'ask';
    },
    reset() {
      state = 'ask';
    }
  };
}

export function front(S, app) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  document.body.classList.add('demo', 'front');
  const el = document.createElement('aside');
  el.id = 'demo';
  document.body.insertBefore(el, document.body.firstChild);
  const c = counter(S);
  const wide = window.matchMedia('(min-width:1000px)');
  // The last seven days on the body, by the strength map's own count.
  const body = () => {
    const from = Date.now() - 7 * 864e5;
    const by = {};
    Object.values(S.rows.set_log).forEach((x) => {
      if (x.deleted_at || !(x.reps > 0) || Date.parse(x.logged_at) < from) return;
      const k = x.session_id + '|' + x.lift_id;
      (by[k] = by[k] || { id: x.lift_id, sets: [] }).sets.push(x);
    });
    return (
      '<span class="map" aria-hidden="true">' +
      figure(load({ c: {} }, [{ lifts: Object.values(by) }]), null)
        .replace(' role="img"', '')
        .replace(/ data-act="[^"]*"/g, '') +
      '</span>'
    );
  };
  el.innerHTML =
    '<div class="strip"><div><button class="back" data-d="front">‹ Rower photo</button><button class="mini" data-d="reset">Reset</button></div></div><div class="front"></div>';
  const box = el.querySelector('.front');
  const one = rower(box, app);
  const build = () => {
    one.stop();
    box.innerHTML =
      '<div class="top">' +
      BAR +
      '<span><b>Workout tracker</b> built by Chris Haueter</span></div><h1 tabindex="-1"></h1>' +
      one.html +
      '<div class="act"></div>' +
      '<div class="foot"><button class="tomap" data-d="map">' +
      body() +
      '<span class="grow"><span class="name">Strength map</span><span class="sub">Eleven weeks of sets, by muscle</span></span><span class="sub" aria-hidden="true">›</span></button>' +
      '<details><summary>How it works</summary><ul>' +
      one.how.map((x) => '<li>' + x + '</li>').join('') +
      '</ul></details>' +
      '<p class="fine">' +
      one.fine +
      ' ' +
      (c.off
        ? 'This browser isn’t counted, because it also holds the owner’s app.'
        : 'Visits are counted without names, cookies or IP addresses.') +
      ' <a href="/">Owner sign-in</a></p></div>';
    one.start();
  };
  const toApp = (view, push) => {
    if (wide.matches) {
      app.go(view);
      return;
    }
    document.body.classList.replace('front', 'inapp');
    if (push) {
      try {
        window.history.pushState({ app: 1 }, '');
      } catch (e) {
        /* Back then leaves the page */
      }
    }
    app.go(view);
  };
  const toFront = () => {
    document.body.classList.replace('inapp', 'front');
    window.scrollTo(0, 0);
  };
  window.addEventListener('popstate', (e) => {
    if (e.state && e.state.app) toApp('today', false);
    else toFront();
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-d]');
    const d = b ? b.dataset.d : '';
    if (one.click(d)) return;
    if (d === 'open') toApp('today', true);
    else if (d === 'map') toApp('progress', true);
    else if (d === 'front') toFront();
    else if (d === 'reset' && confirm('Start over with the sample log as it was?'))
      app.reset().then(() => {
        one.reset();
        build();
        toFront();
      });
  });
  build();
  return {
    drawn(fresh) {
      c.see(fresh, wide.matches || document.body.classList.contains('inapp'));
    }
  };
}
