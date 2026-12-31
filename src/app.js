// Strength tracker app. Every change is saved on this phone first, then synced to the server.
import {
  bodyOf,
  perHand,
  defFor,
  history,
  lastDone,
  targetFor,
  daysOf,
  allLifts,
  nextDay,
  LOW,
  WEEK_TARGET,
  lowDay,
  weekStats,
  mondayOf,
  WEIGHT_GOAL,
  weightPace,
  FOODS,
  EATING,
  eatingDay,
  weekPlan,
  plannedDays,
  gymTimes,
  gymTimeOn,
  addDays,
  mealList,
  foodDay,
  mealState,
  catchUp,
  nextUp
} from './rules.js';

// The guest demo is this same file, served as /demo/app.js. It keeps its own store, never syncs, and demo.js supplies a made-up log.
const DEMO = new URL(import.meta.url).pathname.startsWith('/demo/');
let demo = null;
// The Progress screen is a file of its own, map.js. The rest of the app works without it.
let map = null;
// The live chat in the Tell Claude panel is in talk.js. Without it the panel takes notes.
let talk = null;
const $ = (sel) => document.querySelector(sel);
const esc = (s) =>
  String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const iso = () => new Date().toISOString();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const two = (n) => (n < 10 ? '0' : '') + n;
const clock = (sec) => Math.floor(sec / 60) + ':' + two(sec % 60);
const ymd = (d) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
const fromYmd = (s) => {
  const p = String(s).split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
};
const dayLabel = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
// Extra activity that can be ticked off on any day.
const ACTS = [
  ['row', 'Row'],
  ['walk', 'Walk']
];
// Small daily habits, from setting:daily ({ list: [[id, name]] }), never from this file, which anyone can read.
// They are stored with the extra activity but do not mark a day as Extra.
const habits = () => entry('setting:daily').list || [];
const isDaily = (k) => habits().some((x) => x[0] === k);
// Short YouTube demos for the exercise page: address on youtube.com, length in seconds, and a label when an exercise has two parts.
// The list is setting:demos ({ list: { exercise id: [[address, seconds, label]] } }).
const demosOf = (id) => {
  const l = entry('setting:demos').list || {};
  return Object.prototype.hasOwnProperty.call(l, id) ? l[id] : [];
};
const demoLink = (v, label, extra) =>
  '<a class="outline linkbtn" href="https://www.youtube.com/' +
  v[0] +
  '" target="_blank" rel="noopener noreferrer" ' +
  extra +
  '>▶ ' +
  label +
  '</a>';
const demos = (info) =>
  demosOf(info.id)
    .map((v) => demoLink(v, esc(v[2] || 'Watch demo') + '<span class="sub">' + v[1] + ' s on YouTube</span>', 'style="gap:8px"'))
    .join('');
// The same demo on every row of the swap list, so each can be watched before swapping and after sets are logged.
const swapDemo = (id) =>
  demosOf(id)
    .slice(0, 1)
    .map((v) =>
      demoLink(
        v,
        'Demo',
        'style="height:48px" aria-label="' +
          esc('Watch a demo of ' + liftInfo(id).name + ', ' + v[1] + ' seconds, on YouTube') +
          '"'
      )
    )
    .join('');

const S = {
  rows: { session: {}, set_log: {}, lift_result: {}, lift: {}, program: {}, entry: {} },
  meta: {},
  view: 'food',
  liftId: null,
  sync: 'idle',
  review: false,
  cal: null,
  calError: '',
  calEdit: false,
  calBusy: '',
  calDone: '',
  calNote: '',
  al: null,
  alBusy: '',
  alNote: '',
  open: null,
  past: false,
  all: false,
  mealEdit: false,
  stamp: ''
};
const PK = {
  session: (r) => r.id,
  set_log: (r) => r.id,
  lift_result: (r) => r.session_id + '|' + r.lift_id,
  lift: (r) => r.id,
  program: (r) => String(r.version),
  entry: (r) => r.id
};

// ---- storage on the phone ----
let dbp = null;
function idb() {
  if (!dbp)
    dbp = new Promise((res, rej) => {
      const q = indexedDB.open(DEMO ? 'strength-demo' : 'strength', 1);
      q.onupgradeneeded = () => {
        q.result.createObjectStore('rows');
        q.result.createObjectStore('meta');
      };
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
  return dbp;
}
async function idbPut(store, key, val) {
  try {
    const d = await idb();
    await new Promise((res, rej) => {
      const tx = d.transaction(store, 'readwrite');
      tx.objectStore(store).put(val, key);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  } catch (e) {
    /* the app keeps working from memory */
  }
}
async function idbAll(store) {
  const d = await idb();
  return new Promise((res, rej) => {
    const tx = d.transaction(store);
    const os = tx.objectStore(store);
    const keys = os.getAllKeys();
    const vals = os.getAll();
    tx.oncomplete = () => res(keys.result.map((k, i) => [k, vals.result[i]]));
    tx.onerror = () => rej(tx.error);
  });
}
function setMeta(k, v) {
  S.meta[k] = v;
  idbPut('meta', k, v);
}
function save(table, row) {
  row.updated_at = iso();
  row._dirty = 1;
  S.rows[table][PK[table](row)] = row;
  idbPut('rows', table + '|' + PK[table](row), row);
  queueSync();
}

// ---- reading the data ----
const all = (t) => Object.values(S.rows[t]);
function program() {
  return (
    all('program')
      .filter((p) => p.status === 'active')
      .sort((a, b) => b.version - a.version)[0] || null
  );
}
function pending() {
  return (
    all('program')
      .filter((p) => p.status === 'pending')
      .sort((a, b) => b.version - a.version)[0] || null
  );
}
function liftInfo(id) {
  if (S.rows.lift[id]) return S.rows.lift[id];
  return { id: id, name: id, equipment: 'machine', setup_note: null };
}
function data() {
  return { sessions: all('session'), sets: all('set_log'), results: all('lift_result') };
}
function current() {
  return (
    all('session')
      .filter((s) => s.status === 'in_progress')
      .sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)))[0] || null
  );
}
// The workout on screen: the one in progress, else the one picked by hand, else the next in the rotation.
// In low mode the short session is the default; without it, the short session is one of the choices.
function dayFor(sess) {
  const p = program();
  const body = bodyOf(p);
  const days = daysOf(body);
  if (sess) return sess.day_id === LOW.id ? lowDay(body) : days.find((d) => d.id === sess.day_id) || days[0];
  // A workout picked by hand holds for that day only. After that the rotation, or low mode, decides again.
  const pick = S.meta.day;
  const id = pick && pick.date === ymd(new Date()) ? pick.id : lowOn() ? LOW.id : null;
  if (id === LOW.id) return lowDay(body);
  return days.find((d) => d.id === id) || nextDay(p, data());
}
// Entries are the small dated records: weekly check-ins, the daily log and settings.
function entry(id) {
  const r = S.rows.entry[id];
  if (!r || r.deleted_at) return {};
  try {
    return JSON.parse(r.data) || {};
  } catch (e) {
    return {};
  }
}
function putEntry(id, kind, date, obj) {
  save('entry', { id: id, kind: kind, date: date, data: JSON.stringify(obj), deleted_at: null });
}
const setting = (k) => entry('setting:' + k).value;
const lowOn = () => !!setting('low_mode');
const weekTarget = () => Number(setting('week_target')) || WEEK_TARGET;
const TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch (e) {
    return null;
  }
})();
function stats() {
  return weekStats(data(), all('entry'), ymd(new Date()), (t) => ymd(new Date(t)));
}
// Stamps this week's record, so a later change of mode or target leaves earlier weeks as they were.
// A week counts as a low-mode week when low mode is still on at its end: turning it off restores this week's normal target.
function stampWeek() {
  const key = mondayOf(ymd(new Date()));
  const w = entry('week:' + key);
  const next = Object.assign({}, w, { low: !!w.low || lowOn(), target: Number(w.target) || weekTarget(), tz: TZ });
  if (next.low !== w.low || next.target !== w.target || next.tz !== w.tz) putEntry('week:' + key, 'week', key, next);
}
const isCardio = (info) => info.equipment === 'cardio';
const weightless = (def) => !def.step && !def.start;
const unitOf = (def, info) => def.unit || (info.equipment === 'carry' ? 'm' : isCardio(info) ? 'min' : 'reps');
const qty = (n, u) => n + (u === 'reps' ? '' : ' ' + u);
const count = (n, u) => n + ' ' + (u === 'reps' ? (n === 1 ? 'rep' : 'reps') : u);
function rowFor(def, sess) {
  const body = bodyOf(program());
  const id = sess ? S.meta['swap|' + sess.id + '|' + def.id] || def.id : def.id;
  let d = id === def.id ? def : defFor(body, def.id, id) || def;
  // A swap inside a short session keeps the short session's set count.
  if (def.low && d !== def) d = Object.assign({}, d, { sets: def.sets, low: true, pair: undefined });
  const info = liftInfo(id);
  const dat = data();
  const target = targetFor(d, history(id, dat), body.rules, lastDone(dat), Date.now());
  const picked = sess ? S.meta['w|' + sess.id + '|' + id] : undefined;
  const sets = [];
  for (let j = 0; j < d.sets; j++) {
    const r = sess ? S.rows.set_log[sess.id + ':' + id + ':' + j] : null;
    sets.push(r && !r.deleted_at ? r : null);
  }
  return {
    planned: def.id,
    id: id,
    def: d,
    info: info,
    unit: unitOf(d, info),
    target: target,
    weight: picked === undefined || picked === null ? target.weight : picked,
    sets: sets,
    done: sets.every(Boolean),
    result: sess ? S.rows.lift_result[sess.id + '|' + id] : null
  };
}
const wtext = (w, info) => (w > 0 ? w + ' lb' + (perHand(info.equipment) ? ' each' : '') : 'Bodyweight');
const scheme = (r) => (isCardio(r.info) ? 'Easy pace' : r.def.sets + ' × ' + qty(r.target.reps, r.unit));
const amount = (r) => (isCardio(r.info) ? r.target.reps + ' min' : wtext(r.weight, r.info));

// ---- screens ----
function badge() {
  if (DEMO) return '<div class="badge"><span class="dot"></span>Saved in this browser</div>';
  const at = S.meta.syncedAt ? new Date(S.meta.syncedAt) : null;
  const time = at ? two(at.getHours()) + ':' + two(at.getMinutes()) : '';
  if (S.sync === 'signin') return '<div class="badge"><a href="/api/login">Sign in to sync</a></div>';
  if (S.sync === 'offline') return '<div class="badge">Offline · saved here</div>';
  if (S.sync === 'error') return '<div class="badge">Sync failed · saved here</div>';
  if (S.sync === 'ok') return '<div class="badge"><span class="dot"></span>Synced ' + time + '</div>';
  return '<div class="badge">' + (at ? 'Synced ' + time : 'Not synced yet') + '</div>';
}
function week() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const done = {};
  all('session').forEach((s) => {
    if (s.status === 'done') done[ymd(new Date(s.started_at))] = 1;
  });
  const st = stats();
  const left = Math.max(0, st.now.target - st.now.done);
  const more = left + (left === 1 ? ' more session' : ' more sessions') + ' this week';
  const run = st.streak + (st.streak === 1 ? ' week' : ' weeks') + ' on plan in a row';
  const plan = weekPlan(program(), data(), all('entry'), ymd(now), (t) => ymd(new Date(t)));
  const coming = plan.next
    ? (plan.next.date === ymd(now) ? 'Today: ' : 'Next: ' + dayLabel(fromYmd(plan.next.date)) + ', ') + plan.next.name + '. '
    : '';
  const line =
    coming +
    (st.now.on_plan
      ? 'This week is on plan.' + (st.streak > 1 ? ' That makes ' + run + '.' : '')
      : st.streak
        ? cap(run) + '. ' + cap(more) + ' keeps it going.'
        : cap(more) + ' puts you on plan.');
  let h =
    '<div class="row pad"><div class="eyebrow">This week</div><div class="sub">' +
    st.now.done +
    ' of ' +
    st.now.target +
    (st.now.target === 1 ? ' session' : ' sessions') +
    '</div></div><div class="week">';
  for (let i = 0; i < 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = ymd(d);
    const isToday = key === ymd(now);
    const extra = (entry('day:' + key).acts || []).some((k) => !isDaily(k));
    // A planned day shows the workout that falls on it. Today and later days can be tapped to plan or unplan them.
    const c = plan.days[i];
    const mark = done[key]
      ? 'Done'
      : c.workout
        ? c.workout.short
        : c.planned && c.past
          ? '–'
          : extra
            ? 'Extra'
            : isToday
              ? 'Today'
              : '';
    const cls =
      'day' + (done[key] || (extra && !c.workout) ? ' done' : '') + (isToday ? ' today' : '') + (c.workout ? ' plan' : '');
    const inner = '<div>' + 'MTWTFSS'.charAt(i) + '</div><div class="mark">' + mark + '</div>';
    const label =
      d.toLocaleDateString('en-GB', { weekday: 'long' }) +
      (done[key]
        ? ', done'
        : c.workout
          ? ', planned: ' + c.workout.name + '. Tap to take it off the plan'
          : ', not planned. Tap to plan a session');
    h +=
      c.past || done[key]
        ? '<div class="' + cls + '">' + inner + '</div>'
        : '<button class="' + cls + '" data-act="plan" data-i="' + i + '" aria-label="' + esc(label) + '">' + inner + '</button>';
  }
  h += '</div><div class="sub">' + esc(line) + ' Tap a day to move a session.</div>';
  if (st.low_mode)
    return (
      h +
      '<section class="card row lowon"><div class="grow"><div class="name">Low mode is on</div><div class="sub">Short sessions of about ' +
      LOW.minutes +
      ' minutes. Weights hold steady. ' +
      LOW.week_target +
      ' a week keeps you on plan.</div></div><button class="outline" data-act="low" data-on="0">Turn off</button></section>'
    );
  return (
    h +
    '<section class="card row"><div class="grow"><div class="name">Low mode</div><div class="sub">For a rough stretch: short sessions, and ' +
    LOW.week_target +
    ' a week keeps you on plan.</div></div><button class="outline" data-act="low" data-on="1">Turn on</button></section>'
  );
}
function liftLine(l) {
  const info = liftInfo(l.id);
  const u = unitOf(l, info);
  return (
    esc(info.name) +
    ' · ' +
    (isCardio(info)
      ? l.reps + ' min'
      : l.sets + ' × ' + l.reps + (l.max_reps > l.reps ? ' to ' + l.max_reps : '') + (u === 'reps' ? '' : ' ' + u))
  );
}
function pendingCard(p) {
  let h =
    '<section class="card pend"><div><div class="name">Plan v' +
    p.version +
    ' is ready</div><div class="sub">' +
    esc(p.rationale || 'Claude suggests a change to the plan.') +
    '</div></div>';
  if (!S.review) return h + '<button class="outline" data-act="review">Review</button></section>';
  const days = daysOf(bodyOf(p));
  h +=
    '<div class="sub">' +
    days
      .map((d) => (days.length > 1 ? '<b>' + esc(d.name) + '</b><br>' : '') + d.lifts.map(liftLine).join('<br>'))
      .join('<br><br>') +
    '</div>';
  return (
    h +
    '<div class="btns"><button class="outline" data-act="approve">Approve</button><button class="outline" data-act="reject">Reject</button></div></section>'
  );
}
// The quick choices for a swap or an extra: the saved list, or the built-in one.
function foods() {
  const l = entry('setting:foods').list;
  return Array.isArray(l) && l.length ? l : FOODS;
}
function counter(name, k, n, ok, aim) {
  return (
    '<div class="row"><div><div class="name">' +
    name +
    '</div><div class="sub"><span class="' +
    (ok ? 'good' : '') +
    '">' +
    n +
    ' today</span> · ' +
    aim +
    '</div></div><div class="btns"><button class="outline" data-act="count" data-k="' +
    k +
    '" data-d="-1" aria-label="One fewer, ' +
    name +
    '">−</button><button class="outline" data-act="count" data-k="' +
    k +
    '" data-d="1" aria-label="One more, ' +
    name +
    '">+</button></div></div>'
  );
}
// ---- the meal checklist ----
const usual = () => mealList(entry('setting:meals').list);
const eaten = (date) => foodDay(all('entry'), date, usual());
const hm = () => {
  const d = new Date();
  return two(d.getHours()) + ':' + two(d.getMinutes());
};
// Changes when the day turns or the next meal's time comes, so an open app never shows an old checklist.
const mealStamp = () => ymd(new Date()) + '|' + usual().filter((m) => m.at <= hm()).length;
function putFood(date, key, item) {
  const id = 'food:' + date + ':' + key;
  const old = S.rows.entry[id];
  if (item) save('entry', { id: id, kind: 'food', date: date, data: JSON.stringify(item), deleted_at: null });
  else if (old) save('entry', Object.assign({}, old, { deleted_at: iso() }));
}
const names = (list) => {
  const n = list.map((m, i) => (i ? m.n.toLowerCase() : m.n));
  return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0];
};
const other = (key) =>
  '<div class="other"><input id="other-g" type="number" inputmode="numeric" min="0" max="200" placeholder="Other" aria-label="Protein in grams"><span class="sub">g protein</span><button class="outline" data-act="other" data-m="' +
  esc(key) +
  '">Add</button></div>';
// The choices under a meal: the usual foods, a meal with little protein, nothing at all, or any amount.
function swapPanel(m, x) {
  const pick = (n, g, label) =>
    '<button class="chip" data-act="eat" data-m="' +
    esc(m.id) +
    '" data-n="' +
    esc(n) +
    '" data-g="' +
    esc(g) +
    '">' +
    esc(label || n + ' ' + g) +
    '</button>';
  const list = foods().filter((f) => f.n !== m.f);
  return (
    '<div class="swap"><div class="sub">What did you have instead?</div><div class="presets">' +
    (x && x.n !== m.f ? pick(m.f, m.g) : '') +
    list.map((f) => pick(f.n, f.g)).join('') +
    pick('Little protein', 10) +
    pick('Skipped', 0, 'Skipped it') +
    '</div>' +
    other(m.id) +
    '</div>'
  );
}
function meals() {
  const now = ymd(new Date());
  const last = addDays(now, -1);
  const list = usual();
  const date = S.past ? last : now;
  const d = eaten(date);
  const target = Number(setting('protein_target')) || 0;
  const ok = eatingDay(d, target).protein;
  const st = mealState(list, d, target, S.past ? '00:00' : hm());
  const g = d.protein_g;
  // Yesterday stays one tap away in case the last meal was never ticked.
  const y = S.past ? null : eaten(last);
  const back = S.past
    ? '<button class="mini" data-act="past" data-on="0">Back to today</button>'
    : y.any && list.some((m) => !y.slots[m.id])
      ? '<button class="mini" data-act="past" data-on="1">Finish yesterday</button>'
      : '';
  let h =
    '<section class="card meals" data-date="' +
    date +
    '"><div class="row"><div class="name">' +
    (S.past ? esc(dayLabel(fromYmd(date))) : 'Protein') +
    '</div>' +
    back +
    '<div class="sum"><b class="' +
    (ok ? 'good' : '') +
    '">' +
    g +
    '</b>' +
    (target ? ' of ' + target : '') +
    ' g</div></div>';
  if (target)
    h +=
      '<div class="track"><div class="fill' +
      (ok ? ' full' : '') +
      '" style="width:' +
      Math.min(100, Math.round((g / target) * 100)) +
      '%"></div></div>';
  // Once every meal is in and the day is on track, the card folds up.
  if (st.done && ok && !S.past && !S.all && !S.open)
    return (
      h +
      '<div class="row"><div class="sub good">Done for today.</div><button class="mini" data-act="all">Show meals</button></div></section>'
    );
  h += '<div class="rows">';
  list.forEach((m) => {
    const x = d.slots[m.id];
    const miss = !S.past && st.missed.indexOf(m) >= 0;
    const next = !S.past && st.next === m;
    const none = x && !(x.g > 0);
    const cls = 'meal' + (x ? (none ? ' none' : ' on') : next ? ' next' : miss ? ' miss' : '');
    const what = x ? x.n : m.f;
    h +=
      '<div class="' +
      cls +
      '"><button class="tick" data-act="meal" data-m="' +
      esc(m.id) +
      '" aria-pressed="' +
      (x ? 'true' : 'false') +
      '" aria-label="' +
      esc(
        m.n +
          ', ' +
          what +
          ', ' +
          (x ? x.g : m.g) +
          ' grams' +
          (x ? (none ? ', skipped' : ', eaten') : miss ? ', not ticked yet' : '')
      ) +
      '"><span class="box" aria-hidden="true">' +
      (x ? (none ? '–' : '✓') : '') +
      '</span><span class="grow"><span class="name">' +
      esc(m.n) +
      '</span><span class="sub">' +
      esc(what) +
      '</span></span><span class="g">' +
      (x ? x.g : m.g) +
      ' g</span></button><button class="mini" data-act="open" data-m="' +
      esc(m.id) +
      '" aria-expanded="' +
      (S.open === m.id ? 'true' : 'false') +
      '" aria-label="' +
      esc('Change ' + m.n.toLowerCase()) +
      '">' +
      (S.open === m.id ? 'Close' : 'Swap') +
      '</button></div>';
    if (S.open === m.id) h += swapPanel(m, x);
  });
  h += '</div>';
  // One line when a missed or low meal leaves the day short. Low mode leaves it out.
  if (st.short && !S.past && !lowOn()) {
    const c = catchUp(st.short, foods());
    const skipped = st.low.filter((m) => !(d.slots[m.id].g > 0));
    const light = st.low.filter((m) => d.slots[m.id].g > 0);
    const why = st.missed.length
      ? names(st.missed) +
        (st.missed.length > 1 ? ' aren’t ticked. Tap them if you had them' : ' isn’t ticked. Tap it if you had it') +
        (c.enough ? ', or catch up with:' : '. If not, this still helps:')
      : (light.length
          ? names(light) + (light.length > 1 ? ' were' : ' was') + ' light on protein. '
          : names(skipped) + (skipped.length > 1 ? ' were' : ' was') + ' skipped. ') +
        (c.enough ? 'To catch up, add:' : 'Today may end under, and that’s fine. This still helps:');
    h +=
      '<div class="catch"><div class="sub">' +
      esc(why) +
      '</div><div class="presets">' +
      c.picks
        .map(
          (f) =>
            '<button class="chip" data-act="eat" data-m="+" data-n="' +
            esc(f.n) +
            '" data-g="' +
            f.g +
            '">' +
            esc(f.n) +
            ' +' +
            f.g +
            '</button>'
        )
        .join('') +
      '</div></div>';
  }
  const gone = (label, act, key) =>
    '<button class="chip got" data-act="' +
    act +
    '" data-k="' +
    esc(key) +
    '" aria-label="Remove ' +
    esc(label) +
    '">' +
    esc(label) +
    ' <span aria-hidden="true">×</span></button>';
  const more =
    d.extras.map((x) => gone(x.n + ' ' + x.g, 'uneat', x.key)).join('') +
    (d.before_g ? gone('Added before ' + d.before_g, 'unbefore', '') : '');
  h +=
    '<div class="presets extras">' +
    more +
    '<button class="chip add" data-act="open" data-m="+" aria-expanded="' +
    (S.open === '+' ? 'true' : 'false') +
    '">' +
    (S.open === '+' ? 'Close' : '+ Extra') +
    '</button></div>';
  if (S.open === '+')
    h +=
      '<div class="swap"><div class="sub">Tap anything you had besides the meals above.</div><div class="presets">' +
      foods()
        .map(
          (f) =>
            '<button class="chip" data-act="eat" data-m="+" data-n="' +
            esc(f.n) +
            '" data-g="' +
            esc(f.g) +
            '">' +
            esc(f.n) +
            ' ' +
            esc(f.g) +
            '</button>'
        )
        .join('') +
      '</div>' +
      other('+') +
      '</div>';
  return h + '</section>';
}
// The usual plan and the protein target, behind a button at the end of the Food tab.
function mealSum(list) {
  const t = Number(setting('protein_target')) || 0;
  return (
    'Adds up to ' +
    list.reduce((n, m) => n + m.g, 0) +
    ' g a day.' +
    (t ? ' From ' + Math.ceil(EATING.protein_share * t) + ' g the day counts as on track.' : '')
  );
}
function planCard() {
  const list = usual();
  if (!S.mealEdit) return '<button class="outline" data-act="meal-edit">Change usual meals</button>';
  const goal = setting('protein_target');
  let h =
    '<div class="eyebrow pad">Usual meals</div><section class="card stack"><label class="field"><span>Protein target, grams a day</span><input id="protein-target" type="number" inputmode="numeric" step="5" min="0" value="' +
    esc(goal === undefined || goal === null ? '' : goal) +
    '"></label>';
  h += list
    .map((m) => {
      const f = (k, type, extra) =>
        '<input data-meal="' + esc(m.id) + '" data-f="' + k + '" type="' + type + '" value="' + esc(m[k]) + '" ' + extra + '>';
      return (
        '<div class="plan"><div class="row">' +
        f('n', 'text', 'maxlength="24" aria-label="Meal"') +
        f('at', 'time', 'aria-label="Usual time"') +
        '</div><div class="row">' +
        f('f', 'text', 'maxlength="40" aria-label="What you usually have"') +
        f('g', 'number', 'inputmode="numeric" min="0" max="200" aria-label="Protein in grams"') +
        '<span class="sub">g</span>' +
        (list.length > 1
          ? '<button class="mini" data-act="meal-del" data-m="' +
            esc(m.id) +
            '" aria-label="Remove ' +
            esc(m.n) +
            '">Remove</button>'
          : '') +
        '</div></div>'
      );
    })
    .join('');
  return (
    h +
    '<div class="sub" id="meal-sum">' +
    mealSum(list) +
    '</div><div class="sub">The time only decides which meal is highlighted next.</div><div class="btns">' +
    (list.length < 8 ? '<button class="outline" data-act="meal-add">Add a meal</button>' : '') +
    '<button class="outline" data-act="meal-edit">Done</button></div></section>'
  );
}
const saveMeals = (list) => putEntry('setting:meals', 'setting', null, { list: list });
// The Food tab: the meal checklist, then the counts. Low mode leaves the counts out.
function food() {
  const d = eaten(ymd(new Date()));
  const target = Number(setting('protein_target')) || 0;
  const low = lowOn();
  const e = eatingDay(d, target);
  const marks = (target ? [e.protein] : []).concat(low ? [] : [e.sweets, e.produce]);
  let h =
    '<header class="top"><div class="row"><div class="eyebrow">' +
    esc(dayLabel(new Date())) +
    '</div>' +
    badge() +
    '</div><h1>Food</h1><div class="sub">' +
    (low ? 'Low mode is on, so only protein counts.' : marks.filter(Boolean).length + ' of ' + marks.length + ' on track today') +
    '</div></header>' +
    meals();
  if (!low && !S.past)
    h +=
      '<section class="card daily">' +
      counter('Sweets', 'sweets', d.sweets || 0, e.sweets, EATING.sweets + ' or none') +
      counter('Fruit and veg', 'produce', d.produce || 0, e.produce, 'aim for ' + EATING.produce) +
      '</section>';
  return h + planCard();
}
// Extra activity and the small daily habits, on the workout screen.
function daily() {
  const acts = entry('day:' + ymd(new Date())).acts || [];
  let h =
    '<div class="eyebrow pad">Also today</div><section class="card daily"><div class="row effort"><div class="sub">Extra</div>' +
    ACTS.map(
      (x) =>
        '<button class="chip' +
        (acts.indexOf(x[0]) >= 0 ? ' on' : '') +
        '" data-act="extra" data-k="' +
        x[0] +
        '">' +
        x[1] +
        '</button>'
    ).join('') +
    '</div>';
  // A daily habit also counts as done when it was logged as an exercise in today's workout.
  const key = ymd(new Date());
  const inGym = (k) =>
    all('set_log').some((x) => x.lift_id === k && !x.deleted_at && x.reps > 0 && ymd(new Date(x.logged_at)) === key);
  if (habits().length)
    h +=
      '<div class="row effort"><div class="sub">Daily</div>' +
      habits()
        .map((x) => {
          const gym = inGym(x[0]);
          const on = gym || acts.indexOf(x[0]) >= 0;
          return (
            '<button class="chip' +
            (on ? ' on' : '') +
            '" data-act="extra" data-k="' +
            x[0] +
            '" aria-pressed="' +
            (on ? 'true' : 'false') +
            '"' +
            (gym ? ' disabled' : '') +
            '>' +
            esc(x[1]) +
            (gym ? ' · done in workout' : on ? ' · done' : '') +
            '</button>'
          );
        })
        .join('') +
      '</div>';
  h += '</section>';
  return h;
}
function today() {
  const p = program();
  const body = bodyOf(p);
  const days = daysOf(body);
  const sess = current();
  const day = dayFor(sess);
  const pend = pending();
  const many = days.length > 1;
  const short = !!day.low;
  let h =
    '<header class="top"><div class="row"><div class="eyebrow">' +
    esc(dayLabel(new Date())) +
    '</div>' +
    badge() +
    '</div><h1>' +
    esc(short || many ? day.name : body.name) +
    '</h1><div class="sub">' +
    day.lifts.length +
    ' exercises · ' +
    (short ? 'about ' + LOW.minutes + ' minutes · ' : many ? esc(body.name) + ' · ' : '') +
    'plan v' +
    p.version +
    '</div></header>';
  if (pend) h += pendingCard(pend);
  if (S.cal && S.cal.connected && S.cal.status === 'reconnect')
    h +=
      '<section class="card pend"><div><div class="name">Calendar needs reconnecting</div><div class="sub">Google asked for a new sign-in, so your calendar is not updating.</div></div>' +
      CONNECT +
      'Reconnect</a></section>';
  // The short session is always one tap away, in low mode or not.
  if (!sess)
    h +=
      '<div class="seg">' +
      days
        .map(
          (d) =>
            '<button class="chip' +
            (d.id === day.id ? ' on' : '') +
            '" data-act="day" data-to="' +
            esc(d.id) +
            '">' +
            esc(many ? d.name : 'Full workout') +
            '</button>'
        )
        .join('') +
      '<button class="chip' +
      (short ? ' on' : '') +
      '" data-act="day" data-to="' +
      LOW.id +
      '">Short</button></div>';
  // Says which workout the rotation has next, so there is nothing to keep track of.
  if (many && !sess && !DEMO) {
    const next = nextDay(p, data());
    const turn = next.name + ' is next in the rotation.';
    h +=
      '<div class="sub">' +
      esc(
        short
          ? (lowOn() ? 'Low mode is on, so the short session comes first. ' : 'Short session picked for today. ') + turn
          : day.id === next.id
            ? 'The app alternates ' + days.map((d) => d.name).join(' and ') + '. ' + day.name + ' is next.'
            : 'Picked for today. ' + turn
      ) +
      '</div>';
  }
  h += '<section class="card list">';
  day.lifts.forEach((def) => {
    const r = rowFor(def, sess);
    h +=
      '<div class="item"><div class="grow"><div class="name">' +
      esc(r.info.name) +
      '</div><div class="sub">' +
      esc(scheme(r)) +
      (r.info.setup_note ? ' · ' + esc(r.info.setup_note) : '') +
      '</div></div><div class="right"><div class="num">' +
      esc(amount(r)) +
      '</div><div class="why ' +
      r.target.kind +
      '">' +
      esc(r.target.why) +
      '</div></div></div>';
  });
  h += '</section><button class="primary" data-act="start">' + (sess ? 'Resume workout' : 'Start workout') + '</button>';
  if (body.warmup) h += '<div class="warm">Warm up first: ' + esc(body.warmup) + '.</div>';
  if (body.finisher) h += '<div class="warm">Finish with: ' + esc(body.finisher) + '.</div>';
  return h + week() + daily();
}
function workout() {
  const sess = current();
  if (!sess) {
    S.view = 'today';
    return today();
  }
  const body = bodyOf(program());
  const day = dayFor(sess);
  const rows = day.lifts.map((def) => rowFor(def, sess));
  const total = rows.reduce((n, r) => n + r.def.sets, 0);
  const logged = rows.reduce((n, r) => n + r.sets.filter(Boolean).length, 0);
  let h =
    '<header class="row"><div><h1 class="small">' +
    esc(day.low || daysOf(body).length > 1 ? day.name : body.name) +
    '</h1><div class="sub">' +
    logged +
    ' of ' +
    total +
    ' sets done</div></div><button class="mini" data-act="nav" data-to="food">Food</button></header><div class="stack">';
  rows.forEach((r) => {
    h +=
      '<section class="card lift"><div class="row"><button class="link grow" data-act="lift" data-id="' +
      esc(r.planned) +
      '"><span class="name">' +
      esc(r.info.name) +
      ' ›</span><span class="sub">' +
      esc(scheme(r) + ' · ' + amount(r)) +
      '</span>' +
      (r.def.pair ? '<span class="note">Superset with ' + esc(liftInfo(r.def.pair).name) + '</span>' : '') +
      (r.info.setup_note ? '<span class="note">' + esc(r.info.setup_note) + '</span>' : '') +
      '</button><div class="sets">';
    r.sets.forEach((s, j) => {
      const cls = s ? (s.reps >= s.target_reps ? ' full' : ' part') : r.unit === 's' ? ' dial' : '';
      h +=
        '<button class="set' +
        cls +
        '" data-act="set" data-id="' +
        esc(r.planned) +
        '" data-j="' +
        j +
        '" aria-label="' +
        esc(
          r.info.name +
            ' set ' +
            (j + 1) +
            (s ? ', logged ' + s.reps : r.unit === 's' ? ', start the ' + r.target.reps + ' second timer' : ', not logged')
        ) +
        '">' +
        (s ? s.reps : r.target.reps) +
        '</button>';
    });
    h += '</div></div>';
    if (r.done) {
      h +=
        '<div class="row effort"><div class="sub">Effort</div>' +
        ['easy', 'right', 'hard']
          .map(
            (e) =>
              '<button class="chip' +
              (r.result && r.result.effort === e ? ' on' : '') +
              '" data-act="effort" data-id="' +
              esc(r.planned) +
              '" data-e="' +
              e +
              '">' +
              cap(e) +
              '</button>'
          )
          .join('') +
        '</div>';
    }
    // Minutes alone can't show rowing getting better, so the distance on the machine's display can go with it.
    if (r.done && r.id === 'rower')
      h +=
        '<label class="field"><span class="grow">Metres <span class="sub">optional</span></span>' +
        (DEMO
          ? ''
          : '<button class="cam" data-act="shot" data-s="' +
            esc(sess.id) +
            '" aria-label="Read the machine’s screen from a photo">' +
            CAM +
            '</button>') +
        '<input id="row-m" data-s="' +
        esc(sess.id) +
        '" type="number" inputmode="numeric" min="0" max="30000" value="' +
        (metres(sess.id) || '') +
        '"></label>' +
        rowMore(sess.id);
    h += '</section>';
  });
  h += '</div>';
  if (body.finisher) h += '<div class="warm">After the last lift: ' + esc(body.finisher) + '.</div>';
  // Finish comes where the workout ends: quiet while sets remain, in the main color once all are logged.
  h += '<button class="' + (logged < total ? 'outline' : 'primary') + ' finish" data-act="finish">Finish workout</button>';
  h += DEMO
    ? '<div class="hint">Tap a set when it’s done.</div>'
    : '<div class="hint">Tap a set when you finish it' +
      (rows.some((r) => r.unit === 's') ? ', or a dial to start its timer' : '') +
      '. Tap again to lower the count, or hold to clear it. Tap an exercise’s name to change its weight, add a note or swap it. In a superset, do one set of each before you rest.</div>';
  return (
    h +
    dock() +
    '<div id="rest" class="rest" hidden><div class="in"><div class="row"><button class="grow restbig" data-act="t-big" aria-label="Show the rest timer large"><span class="eyebrow">Rest <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7 1h4v4M5 11H1V7M11 1 7.5 4.5M1 11l3.5-3.5"/></svg></span><span id="clock" class="clock">0:00</span></button><button class="skip" data-act="skip">Skip rest</button>' +
    sayMini() +
    '</div><div class="track"><div id="bar"></div></div></div></div>'
  );
}
function liftView() {
  const sess = current();
  const def = sess ? dayFor(sess).lifts.find((l) => l.id === S.liftId) : null;
  if (!sess || !def) {
    S.view = sess ? 'workout' : 'today';
    return sess ? workout() : today();
  }
  const r = rowFor(def, sess);
  const hist = history(r.id, data());
  const last = hist[hist.length - 1];
  const locked = r.sets.some(Boolean);
  const timed = r.unit === 'min' || r.unit === 's';
  let h =
    '<header class="top"><button class="back" data-act="back">‹ Workout</button><h1>' +
    esc(r.info.name) +
    '</h1><div class="sub">' +
    esc(scheme(r)) +
    (isCardio(r.info) ? ' · ' + r.target.reps + ' min' : ' · ' + (r.def.rest > 0 ? 'rest ' + clock(r.def.rest) : 'no rest')) +
    '</div></header>' +
    demos(r.info);
  if (weightless(r.def))
    h +=
      '<section class="card"><div class="eyebrow">' +
      (timed ? 'Target time' : 'Target reps') +
      '</div><div class="big">' +
      esc(count(r.target.reps, r.unit)) +
      '</div><div class="sub">' +
      (last
        ? 'Last session: ' +
          last.reps +
          ' of ' +
          esc(count(last.target, r.unit)) +
          (last.effort ? ', rated ' + cap(last.effort) : '') +
          '.'
        : 'No earlier session. ' + esc(r.target.why) + '.') +
      ' To log less, tap the circle again in the workout.</div></section>';
  else
    h +=
      '<section class="card"><div class="eyebrow">Working weight</div><div class="stepper"><button data-act="w" data-d="-1" aria-label="Lower the weight">−</button><div class="big">' +
      esc(wtext(r.weight, r.info)) +
      '</div><button data-act="w" data-d="1" aria-label="Raise the weight">+</button></div><div class="sub">' +
      (last
        ? 'Last session: ' +
          esc(wtext(last.weight, r.info)) +
          ', ' +
          (last.short ? 'missed reps' : 'every rep') +
          (last.effort ? ', rated ' + cap(last.effort) : '')
        : 'No earlier session for this lift. ' + esc(r.target.why) + '.') +
      '</div></section>';
  h +=
    '<label class="eyebrow pad" for="note">Setup note</label><textarea id="note" rows="3" data-id="' +
    esc(r.id) +
    '" placeholder="Seat position, pin setting, grip">' +
    esc(r.info.setup_note || '') +
    '</textarea>';
  h += '<div class="eyebrow pad">Machine taken? Swap for today</div><div class="stack">';
  [def.id].concat(def.alts || []).forEach((id) => {
    h +=
      '<div class="row" style="gap:8px"><button class="opt grow' +
      (id === r.id ? ' on' : '') +
      '" data-act="swap" data-to="' +
      esc(id) +
      '"' +
      (locked && id !== r.id ? ' disabled' : '') +
      '>' +
      esc(liftInfo(id).name) +
      (id === def.id ? ' (planned)' : '') +
      '</button>' +
      ((def.alts || []).length ? swapDemo(id) : '') +
      '</div>';
  });
  h +=
    '</div><div class="hint">' +
    (locked
      ? 'Sets are already logged for this lift, so it can no longer be swapped today.'
      : 'A swap covers this session only and is logged under its own name.') +
    '</div>';
  return h + '<button class="primary" data-act="back">Done</button>' + dock();
}
function trend(name, vals, sub, label) {
  const lo = Math.min.apply(null, vals);
  const hi = Math.max.apply(null, vals);
  const gain = Math.round((vals[vals.length - 1] - vals[0]) * 100) / 100;
  return (
    '<section class="card row"><div class="grow"><div class="name">' +
    esc(name) +
    '</div><div class="sub">' +
    esc(sub) +
    '</div></div><div class="bars" role="img" aria-label="' +
    esc(label + ': ' + vals.join(', ')) +
    '">' +
    vals.map((w) => '<i style="height:' + Math.round(10 + 22 * (hi > lo ? (w - lo) / (hi - lo) : 1)) + 'px"></i>').join('') +
    '</div><div class="delta">' +
    (gain > 0 ? '+' : '') +
    gain +
    '</div></section>'
  );
}
function checkins() {
  return all('entry')
    .filter((r) => r.kind === 'checkin' && !r.deleted_at)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
// Where body weight is heading, from the weekly check-ins, against the goal: slow loss, never fast.
function goal() {
  return Object.assign({}, WEIGHT_GOAL, entry('setting:weight_goal'));
}
function paceCard() {
  const g = goal();
  const p = weightPace(
    checkins().map((r) => ({ date: r.date, weight_lb: entry(r.id).weight_lb })),
    g,
    ymd(new Date())
  );
  const lb = (n) => Math.abs(n) + ' lb a week';
  const to = g.target ? ', down to ' + g.target + ' lb.' : '.';
  let head = 'Weight pace';
  let text = 'Log your body weight on two Mondays to see your pace. The aim is about ' + g.pace + ' lb a week' + to;
  let cls = '';
  if (p.state === 'one')
    text =
      'First weigh-in logged: ' +
      p.latest.weight_lb +
      ' lb. Your pace shows after the next one. The aim is about ' +
      g.pace +
      ' lb a week' +
      to;
  else if (p.state === 'at_goal') {
    head = 'At your goal weight';
    text = p.latest.weight_lb + ' lb. Stop losing here: eat a little more and keep lifting.';
    cls = ' up';
  } else if (p.state === 'fast') {
    head = 'Losing ' + lb(p.rate) + ': too fast';
    text =
      (p.early ? 'One week can be water, so check again next Monday. If it holds, ' : 'Over ' + p.weeks + ' weeks. ') +
      (p.early ? 'add' : 'Add') +
      ' a protein snack or a bigger meal each day. Faster than ' +
      g.max +
      ' lb a week costs muscle.';
    cls = ' down';
  } else if (p.state === 'on_pace') {
    head = 'Losing ' + lb(p.rate) + ': on pace';
    text =
      (p.early ? 'An early read from one week. ' : 'Over ' + p.weeks + ' weeks. ') +
      'Keep eating the way you are. ' +
      (g.target ? Math.round((p.latest.weight_lb - g.target) * 10) / 10 + ' lb to go.' : '');
    cls = ' up';
  } else if (p.state === 'flat') {
    head = 'Holding steady';
    text =
      (p.early ? 'An early read from one week. ' : 'Over ' + p.weeks + ' weeks. ') +
      'To get moving, swap one more snack a day for a protein one.';
  } else if (p.state === 'gaining') {
    head = 'Up ' + lb(p.rate);
    text =
      (p.early ? 'One week can be water, so check again next Monday. ' : 'Over ' + p.weeks + ' weeks. ') +
      'Some of this is muscle. If your waist is also up, swap one snack a day for a protein one.';
    cls = ' down';
  }
  if (p.stale && p.latest) text += ' Last weigh-in was ' + dayLabel(fromYmd(p.latest.date)) + '.';
  return (
    '<section class="card pace"><div class="name why' +
    cls +
    '">' +
    esc(head) +
    '</div><div class="sub">' +
    esc(text) +
    '</div></section>'
  );
}
// What the map needs from this phone's log. Metres are an optional note on a rowing set: entry row:<session id>, { m }.
const metres = (sid) => Number(entry('row:' + sid).m) || 0;
function progress() {
  if (!map)
    return (
      '<header class="top"><h1>Progress</h1><div class="sub">' +
      (navigator.onLine === false ? 'This screen needs a connection the first time.' : 'Loading') +
      '</div></header>' +
      aimCard()
    );
  const checks = checkins().map((r) => entry(r.id));
  let b = '';
  [
    ['waist_in', 'Waist', 'in'],
    ['weight_lb', 'Body weight', 'lb']
  ].forEach((k) => {
    const vals = checks
      .map((c) => Number(c[k[0]]))
      .filter((v) => v > 0)
      .slice(-8);
    if (vals.length) b += trend(k[1], vals, vals[0] + ' → ' + vals[vals.length - 1] + ' ' + k[2], k[1] + ' by check-in');
  });
  const r = bodyOf(program()).rules || {};
  return map.screen(
    Object.assign(data(), {
      programs: all('program'),
      info: liftInfo,
      dateOf: (t) => ymd(new Date(t)),
      today: ymd(new Date()),
      metres: metres,
      rowed: (sid) => Number(entry('row:' + sid).t) || 0,
      muscles: entry('setting:muscles').list,
      width: Math.min(480, window.innerWidth) - 40,
      top: aimCard(),
      trends: b,
      rules:
        '<section class="rules"><div class="eyebrow">How weight goes up</div><div>Machines, cables and carries: hit every rep, rated Easy or Right, and the weight goes up one step.</div><div>Dumbbells: add a rep each session up to the top of the range, then add weight and go back to the bottom.</div><div>Bodyweight and timed exercises: reps or seconds go up each session to the cap in the plan.</div><div>Rowing and other cardio: finish the full time, rated Easy or Right, and it goes up a minute, to the cap in the plan.</div>' +
        (r.easy_steps > 1 ? '<div>Rated Easy: the jump is ' + r.easy_steps + ' steps instead of one.</div>' : '') +
        '<div>Short sessions: two sets at the weight you already lift. Nothing goes up, and the next full workout repeats that weight.</div><div>Missed reps or rated Hard: repeat the same target.</div><div>More than ' +
        (r.gap_days || 10) +
        ' days off: every target drops ' +
        Math.round((r.drop === undefined ? 0.1 : r.drop) * 100) +
        '%.</div></section>'
    })
  );
}
// ---- goals and focus ----
// What the training is for and what needs care, opened from the top of Progress: a plain list and one button to Claude.
// Everything else about an entry shows once it is tapped. rules.js says how the rows are kept.
import { aims, painLevel, AIM_MAX } from './rules.js';
const AIM_NAMES = { goal: ['Goals', 'Goal'], focus: ['Focus', 'Focus'], problem: ['Problems', 'Problem'] };
const AIM_WORDS = { active: 'Active', easing: 'Easing', done: 'Done' };
const AIM_CARE = [
  '',
  'Go lighter or swap what brings it on. If it lasts or gets worse, see a doctor or physio.',
  'Stop training and get medical help now.'
];
const G = { open: null, edit: false, add: null, done: false, seen: [] }; // add: the entry being typed, kept here so that a redraw can't wipe it. seen: what is on screen to check
const aimList = () => aims(all('entry')).filter((x) => x.status !== 'no');
const aimWaits = (list) =>
  list.reduce(
    (n, x) =>
      n.concat(
        x.status === 'ask' ? [[x.key, 'base']] : [],
        x.asks.map((r) => [x.key, r.row])
      ),
    []
  );
const aimDay = (d) => {
  const x = fromYmd(d);
  return x.toLocaleDateString(
    'en-GB',
    Object.assign({ day: 'numeric', month: 'short' }, x.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' })
  );
};
const aimRow = (key, row, d) =>
  putEntry('aimlog:' + key + ':' + row, 'aimlog', ymd(new Date()), Object.assign({ by: 'me', at: iso() }, d));
const aimLog = (key, d) => aimRow(key, uid().slice(0, 8), d);
// The way in, on Progress.
function aimCard() {
  if (DEMO) return '';
  const wait = aimWaits(aimList()).length;
  return (
    '<button class="card aimgo" data-act="aim-go"><span class="name grow">Goals and focus</span>' +
    (wait ? '<span class="aimtag">' + wait + ' to check</span>' : '') +
    '<span class="sub" aria-hidden="true">›</span></button>'
  );
}
const aimCare = (p) =>
  '<div class="aimcare' + (p === 2 ? ' now' : '') + '" role="status"' + (p ? '' : ' hidden') + '>' + AIM_CARE[p] + '</div>';
const aimHurts = (on, act) =>
  '<button class="chip aimhurt' +
  (on ? ' on' : '') +
  '" data-act="' +
  act +
  '" aria-pressed="' +
  (on ? 'true' : 'false') +
  '">It hurts</button>';
// What Claude suggests for an entry, in a few words.
function aimAsk(r) {
  const p = [];
  if (r.s) p.push(AIM_WORDS[r.s]);
  if (r.x) p.push('“' + r.x + '”');
  if (r.from !== undefined) p.push(r.from ? 'since ' + aimDay(r.from) : 'no start date');
  if (typeof r.h === 'boolean') p.push(r.h ? 'it hurts' : 'it no longer hurts');
  return p.join(', ') + (r.n ? (p.length ? '. ' : '') + r.n : '');
}
const aimSay = (key, row, yes, word) =>
  '<button class="outline' +
  (yes ? ' aimsave' : '') +
  '" data-act="aim-say" data-k="' +
  esc(key) +
  '" data-r="' +
  esc(row) +
  '" data-yes="' +
  (yes ? 1 : 0) +
  '">' +
  word +
  '</button>';
function aimItem(it) {
  const k = esc(it.key);
  const open = G.open === it.key;
  const ask = it.status === 'ask';
  const quiet = open
    ? ''
    : it.state === 'easing'
      ? 'Easing'
      : it.state === 'done'
        ? aimDay((it.steps.filter((x) => x.s).pop() || { date: it.added }).date)
        : '';
  let h =
    '<div class="aim' +
    (open ? ' open' : '') +
    '" data-k="' +
    k +
    '"><button class="aimtop" data-act="aim-open" data-k="' +
    k +
    '" aria-expanded="' +
    (open ? 'true' : 'false') +
    '"><span class="aimtext">' +
    (ask || it.asks.length ? '<i class="aimdot" role="img" aria-label="To check:"></i>' : '') +
    esc(it.text) +
    '</span>' +
    (quiet ? '<span class="sub">' + quiet + '</span>' : '') +
    '</button>';
  if (it.pain && (open || it.pain === 2)) h += aimCare(it.pain); // help at once is never left behind a tap
  it.asks.forEach((r) => {
    h +=
      '<div class="aimask"><div class="sub"><b>Claude:</b> ' +
      esc(aimAsk(r)) +
      '</div>' +
      (open && !ask
        ? '<div class="btns">' + aimSay(it.key, r.row, true, 'That’s right') + aimSay(it.key, r.row, false, 'No') + '</div>'
        : '') +
      '</div>';
  });
  if (!open) return h + '</div>';
  h += '<div class="aimedit">';
  if (!ask)
    h +=
      '<div class="seg" role="group" aria-label="State">' +
      Object.keys(AIM_WORDS)
        .map(
          (s) =>
            '<button class="chip' +
            (it.state === s ? ' on' : '') +
            '" data-act="aim-state" data-k="' +
            k +
            '" data-s="' +
            s +
            '" aria-pressed="' +
            (it.state === s ? 'true' : 'false') +
            '">' +
            AIM_WORDS[s] +
            '</button>'
        )
        .join('') +
      '</div>';
  if (G.edit)
    h +=
      '<textarea class="aimin" data-aim="x" data-k="' +
      k +
      '" rows="2" maxlength="' +
      AIM_MAX +
      '" aria-label="Text">' +
      esc(it.text) +
      '</textarea><div class="row"><label class="field grow"><span>Since</span><input data-aim="from" data-k="' +
      k +
      '" type="date" max="' +
      ymd(new Date()) +
      '" value="' +
      esc(it.from || '') +
      '"></label>' +
      (it.type === 'problem' ? aimHurts(it.pain > 0 || it.hurts === true, 'aim-hurt') : '') +
      '</div><input class="aimin" data-aim="n" data-k="' +
      k +
      '" type="text" maxlength="' +
      AIM_MAX +
      '" aria-label="Note" placeholder="Add a note">';
  const step = (d, t, by) =>
    '<li><span class="note">' +
    esc(aimDay(d)) +
    '</span><span>' +
    t +
    (by === 'claude' ? ' <span class="note">from Claude</span>' : '') +
    '</span></li>';
  const past = it.steps
    .map((x) =>
      step(x.date, x.s ? (x.s === 'active' ? 'Active again' : AIM_WORDS[x.s]) : x.n ? esc(x.n) : 'Was “' + esc(x.was) + '”', x.by)
    )
    .reverse();
  if (it.from) past.push(step(it.from, 'Started'));
  if (past.length) h += '<ol class="aimpast">' + past.join('') + '</ol>';
  return (
    h +
    '<div class="btns">' +
    (ask ? aimSay(it.key, 'base', true, 'That’s right') : '') +
    '<button class="outline" data-act="aim-edit" data-k="' +
    k +
    '" aria-expanded="' +
    (G.edit ? 'true' : 'false') +
    '">' +
    (G.edit ? 'Close' : 'Edit') +
    '</button><button class="outline" data-act="aim-del" data-k="' +
    k +
    '">Remove</button></div></div></div>'
  );
}
const aimPain = (f) =>
  f.t !== 'problem' ? 0 : Math.max(painLevel(f.x) === 2 ? 2 : 0, (f.h === undefined ? painLevel(f.x) > 0 : f.h) ? 1 : 0);
function aimForm() {
  const f = G.add;
  return (
    '<section class="aim open aimnew"><div class="aimedit"><div class="seg" role="group" aria-label="Kind">' +
    Object.keys(AIM_NAMES)
      .map(
        (t) =>
          '<button class="chip' +
          (f.t === t ? ' on' : '') +
          '" data-act="aim-add" data-t="' +
          t +
          '" aria-pressed="' +
          (f.t === t ? 'true' : 'false') +
          '">' +
          AIM_NAMES[t][1] +
          '</button>'
      )
      .join('') +
    '</div><textarea id="aim-new" class="aimin" rows="2" maxlength="' +
    AIM_MAX +
    '" aria-label="' +
    AIM_NAMES[f.t][1] +
    '" placeholder="' +
    (f.t === 'goal' ? 'What do you want?' : f.t === 'focus' ? 'What should get extra work?' : 'What’s bothering you, and when?') +
    '">' +
    esc(f.x) +
    '</textarea>' +
    aimCare(aimPain(f)) +
    '<div class="row"><label class="field grow"><span>Since</span><input id="aim-from" type="date" max="' +
    ymd(new Date()) +
    '" value="' +
    esc(f.from) +
    '"></label>' +
    (f.t === 'problem' ? aimHurts(aimPain(f) > 0, 'aim-newhurt') : '') +
    '</div><div class="btns"><button class="outline" data-act="aim-add" data-t="">Cancel</button><button class="outline aimsave" data-act="aim-save">Save</button></div></div></section>'
  );
}
function goals() {
  const list = aimList();
  const live = list.filter((x) => x.state !== 'done');
  const done = list.filter((x) => x.state === 'done');
  const n = (G.seen = aimWaits(G.done ? list : live)).length;
  let h = '<header class="top"><button class="back" data-act="aim-back">‹ Progress</button><h1>Goals and focus</h1></header>';
  if (n)
    h +=
      '<div class="row aimcheck"><span><i class="aimdot" aria-hidden="true"></i>' +
      n +
      ' to check</span><button class="mini" data-act="aim-all">' +
      (n > 1 ? 'All are right' : 'That’s right') +
      '</button></div>';
  Object.keys(AIM_NAMES).forEach((t) => {
    const mine = live.filter((x) => x.type === t);
    if (mine.length)
      h += '<section class="aims"><h2 class="eyebrow">' + AIM_NAMES[t][0] + '</h2>' + mine.map(aimItem).join('') + '</section>';
  });
  if (G.done && done.length)
    h += '<section class="aims"><h2 class="eyebrow">Done</h2>' + done.map(aimItem).join('') + '</section>';
  if (G.add) return h + aimForm();
  return (
    h +
    '<button class="primary aimsend' +
    (G.open ? '' : ' stay') +
    '" data-act="say">' +
    (talk && talk.on() ? 'Discuss with Claude' : 'Leave Claude a note') +
    '</button><div class="row aimlinks"><button class="mini" data-act="aim-add" data-t="goal">Add by hand</button>' +
    (done.length
      ? '<button class="mini" data-act="aim-done" aria-expanded="' +
        (G.done ? 'true' : 'false') +
        '">' +
        (G.done ? 'Hide done' : done.length + ' done') +
        '</button>'
      : '') +
    '</div>'
  );
}
// Changing an entry that still waits for a check also confirms it: the words are then the user's own.
function aimMine(it) {
  if (it.status === 'ask') aimRow(it.key, 'v-base', { yes: true });
}
function aimAct(a, el) {
  const k = el.dataset.k || (el.closest('.aim') || { dataset: {} }).dataset.k;
  const it = k && aimList().find((x) => x.key === k);
  if (a === 'aim-go') {
    S.view = 'goals';
    G.open = G.add = null;
    G.edit = G.done = false;
    window.scrollTo(0, 0);
  } else if (a === 'aim-back') {
    S.view = 'progress';
    window.scrollTo(0, 0);
  } else if (a === 'aim-open') {
    G.open = G.open === k ? null : k;
    G.edit = false;
    G.add = G.add && G.add.x.trim() ? G.add : null;
  } else if (a === 'aim-all')
    G.seen.forEach((x) => aimRow(x[0], 'v-' + x[1], { yes: true })); // only what was on screen, never what a sync brought in since
  else if (a === 'aim-edit') G.edit = !G.edit;
  else if (a === 'aim-done') {
    G.done = !G.done;
    G.open = null;
  } else if (a === 'aim-add') {
    G.add = el.dataset.t ? Object.assign(G.add || { x: '', from: ymd(new Date()) }, { t: el.dataset.t }) : null;
    G.open = null;
  } else if (a === 'aim-newhurt') G.add.h = el.getAttribute('aria-pressed') !== 'true';
  else if (a === 'aim-save') {
    const x = G.add.x.trim();
    if (!x) {
      $('#aim-new').focus();
      return;
    }
    const d = { t: G.add.t, x: x.slice(0, AIM_MAX), from: G.add.from || null, by: 'me', at: iso() };
    if (G.add.h !== undefined && d.t === 'problem') d.h = G.add.h;
    putEntry('aim:' + uid().slice(0, 13), 'aim', ymd(new Date()), d);
    G.add = null;
  } else if (!it) return;
  else if (a === 'aim-say') aimRow(k, 'v-' + el.dataset.r, { yes: el.dataset.yes === '1' });
  else if (a === 'aim-state') {
    if (it.state !== el.dataset.s) aimLog(k, { s: el.dataset.s });
  } else if (a === 'aim-hurt') {
    aimLog(k, { h: el.getAttribute('aria-pressed') !== 'true' });
    aimMine(it);
  } else if (a === 'aim-del') {
    if (it.status === 'ask') aimRow(k, 'v-base', { yes: false });
    else {
      if (!confirm('Remove “' + it.text + '” and its history?')) return;
      save('entry', Object.assign({}, S.rows.entry['aim:' + k], { deleted_at: iso() }));
    }
    G.open = null;
  }
  render();
  if (a === 'aim-add' && G.add) {
    const t = $('#aim-new');
    t.focus();
    t.scrollIntoView({ block: 'center' });
  }
}
document.addEventListener('input', (e) => {
  if (!G.add || e.target.id !== 'aim-new') return;
  G.add.x = e.target.value;
  const p = aimPain(G.add);
  const c = $('.aimnew .aimcare');
  c.textContent = AIM_CARE[p];
  c.hidden = !p;
  c.classList.toggle('now', p === 2);
  const b = $('.aimnew .aimhurt');
  if (b) {
    b.classList.toggle('on', p > 0);
    b.setAttribute('aria-pressed', p ? 'true' : 'false');
  }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (G.add && t.id === 'aim-from') {
    G.add.from = t.value;
    return;
  }
  const f = t.dataset && t.dataset.aim;
  const it = f && aimList().find((x) => x.key === t.dataset.k);
  if (!it) return;
  const v = t.value.trim();
  if (f === 'n' ? !v : f === 'x' ? !v || v === it.text : v === (it.from || '')) {
    if (f === 'x') t.value = it.text;
    return;
  }
  aimLog(it.key, { [f]: f === 'from' ? v || null : v.slice(0, AIM_MAX) });
  aimMine(it);
  // The redraw waits a moment, so that a tap on a button that ended the typing still lands on that button.
  setTimeout(() => {
    if (S.view === 'goals' && !typing()) render();
  }, 250);
});

// ---- Google Calendar link ----
const typing = () => {
  const el = document.activeElement;
  return !!(el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT'));
};
async function calLoad() {
  if (DEMO) return;
  try {
    const r = await fetch('/api/calendar/status', { redirect: 'manual', credentials: 'same-origin' });
    if (r.ok) {
      S.cal = await r.json();
      if (!typing()) render();
    }
  } catch (e) {
    /* offline: the card keeps its last state */
  }
}
// What the sync did, in words.
function calResult(r) {
  if (!r || r.skipped) return 'Up to date.';
  const n = (k, one, many) => (r[k] ? [r[k] + ' ' + (r[k] === 1 ? one : many)] : []);
  const parts = [].concat(
    n('from_calendar', 'change taken from your calendar', 'changes taken from your calendar'),
    n('created', 'event added', 'events added'),
    n('removed', 'event removed', 'events removed'),
    n('renamed', 'event renamed', 'events renamed')
  );
  return parts.length ? parts.join(', ') + '.' : 'Nothing needed changing.';
}
let calTimer = null;
async function calPost(path, body, btn) {
  if (DEMO || S.calBusy) return;
  clearTimeout(calTimer);
  S.calError = S.calDone = S.calNote = '';
  S.calBusy = path;
  // Saving keeps the page as it is, so a pasted credential is not wiped. The others redraw the card.
  if (path === 'config') {
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Saving…';
    }
  } else render();
  const shown = new Promise((done) => setTimeout(done, 600)); // long enough to be seen when the answer is instant
  try {
    if (path === 'sync') await sync(); // the plan on this phone goes up first
    const r = await fetch('/api/calendar/' + path, {
      method: 'POST',
      redirect: 'manual',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    });
    if (r.ok) {
      const j = await r.json();
      S.cal = j.status && typeof j.status === 'object' ? j.status : j;
      S.calEdit = false;
      if (j.result && j.result.error) S.calError = j.result.error;
      else if (path === 'sync') {
        S.calDone = 'sync';
        S.calNote = calResult(j.result);
        if (j.result && j.result.from_calendar) await sync();
      }
    } else
      S.calError =
        r.type === 'opaqueredirect' || r.status === 401
          ? 'Sign in to sync first.'
          : r.status === 400
            ? 'That credential does not look right. Check both values.'
            : 'That did not work. Try again.';
  } catch (e) {
    S.calError = 'No connection. Try again when you are online.';
  }
  await shown;
  S.calBusy = '';
  if (S.calDone)
    calTimer = setTimeout(() => {
      S.calDone = '';
      if (S.view === 'checkin' && !typing()) render();
    }, 3000);
  render();
}
const CONNECT = '<a class="outline linkbtn" href="/api/calendar/connect">';
function calCard() {
  if (DEMO) return '';
  const c = S.cal;
  let h = '<div class="eyebrow pad">Google Calendar</div><section class="card stack">';
  if (!c) return h + '<div class="sub">Sign in to sync to set up the calendar link.</div></section>';
  if (!c.configured || S.calEdit) {
    h +=
      '<div class="sub">Links your planned sessions with your calendar, both ways. Paste the client ID and client secret of your Google credential here.</div><label class="field"><span>Client ID</span><input id="gc-id" class="wide" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"></label><label class="field"><span>Client secret</span><input id="gc-secret" class="wide" type="password" autocomplete="off"></label><button class="outline" data-act="cal-save">Save</button>';
  } else if (!c.connected) {
    h +=
      '<div class="sub">The credential is saved. Connect to start syncing.</div>' +
      CONNECT +
      'Connect Google Calendar</a><button class="outline" data-act="cal-edit">Change the credential</button>';
  } else {
    const at = c.last_sync ? new Date(c.last_sync) : null;
    const state =
      c.status === 'reconnect'
        ? 'Google asked for a new sign-in, so the calendar is not updating.'
        : c.status && c.status !== 'ok'
          ? 'The last sync failed. It will try again within 15 minutes.'
          : at
            ? 'Last synced ' + two(at.getHours()) + ':' + two(at.getMinutes()) + '.'
            : 'The first sync is running.';
    const busy = S.calBusy === 'sync';
    h +=
      '<div class="name">Connected</div><div class="sub" role="status">' +
      (busy
        ? 'Syncing with Google Calendar…'
        : S.calError
          ? '<span class="bad">Sync failed: ' + esc(S.calError) + '</span>'
          : esc(state) + (S.calNote ? ' <span class="good">' + esc(S.calNote) + '</span>' : '')) +
      '</div><div class="sub">Move or delete a gym event in your calendar and the plan follows. Plan a day here and the event appears.</div>';
    if (c.status === 'reconnect') h += CONNECT + 'Reconnect</a>';
    const times = gymTimes(setting('gym_time'), setting('gym_time_weekend'));
    h +=
      '<label class="field"><span>Gym time, Mon to Fri<br><span class="sub">For new events</span></span><input id="gym-time" type="time" value="' +
      esc(times.weekday) +
      '"></label><label class="field"><span>Gym time, Sat and Sun<br><span class="sub">For new events</span></span><input id="gym-time-weekend" type="time" value="' +
      esc(times.weekend) +
      '"></label><div class="btns"><button class="outline' +
      (S.calDone ? ' done' : '') +
      '" data-act="cal-sync"' +
      (S.calBusy ? ' disabled' : '') +
      '>' +
      (busy ? '<span class="spin" aria-hidden="true"></span>Syncing…' : S.calDone ? 'Synced ✓' : 'Sync now') +
      '</button><button class="outline" data-act="cal-off"' +
      (S.calBusy ? ' disabled' : '') +
      '>' +
      (S.calBusy === 'disconnect' ? 'Disconnecting…' : 'Disconnect') +
      '</button></div>';
  }
  if (S.calError && !c.connected) h += '<div class="sub why down">' + esc(S.calError) + '</div>';
  return h + '</section>';
}
// ---- alerts: a gym reminder and the end of a rest, also on the lock screen and a paired Apple Watch ----
// The server keeps the switches and sends the alerts. This phone only signs itself up and says when a rest starts or ends.
const PUSH = !DEMO && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const LEADS = [
  [30, '30 min before'],
  [60, '1 hour before'],
  [120, '2 hours before']
];
async function alSub() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? await reg.pushManager.getSubscription() : null;
  } catch (e) {
    return null;
  }
}
async function alPost(path, body) {
  const r = await fetch('/api/alerts/' + path, {
    method: 'POST',
    redirect: 'manual',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  if (!r.ok) throw new Error(r.type === 'opaqueredirect' || r.status === 401 ? 'signin' : 'failed');
  return r.json();
}
function alSet(st) {
  S.al = st;
  setMeta('restAlert', !!(st && st.here && st.rest));
}
// Reads the switches. A phone that was signed up but is no longer on the server's list signs up again by itself.
async function alLoad() {
  if (!PUSH) return;
  try {
    const sub = await alSub();
    let st = await alPost('status', { endpoint: sub ? sub.endpoint : null });
    if (S.meta.alerts && !st.off && !st.here && Notification.permission === 'granted') st = await alJoin(st.key);
    alSet(st);
    if (S.view === 'checkin' && !typing()) render();
  } catch (e) {
    /* offline or signed out: the card keeps its last state */
  }
}
async function alJoin(key) {
  const reg = await navigator.serviceWorker.ready;
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  let sub = await reg.pushManager.getSubscription();
  // A subscription made for another key can't be used, so it is replaced.
  const old = sub && sub.options && sub.options.applicationServerKey;
  if (sub && (!S.al || !S.al.here || !old || String(new Uint8Array(old)) !== String(bytes))) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
  const st = await alPost('on', { sub: sub.toJSON() });
  setMeta('alerts', 1);
  return st;
}
// One request at a time, with the reason in plain words when it fails.
async function alRun(name, job) {
  if (S.alBusy) return;
  S.alBusy = name;
  S.alNote = '';
  render();
  try {
    await job();
  } catch (e) {
    S.alNote =
      e.message === 'signin'
        ? 'Sign in to sync first.'
        : e.message === 'denied'
          ? 'Alerts are blocked for this app. Allow them in the phone’s notification settings.'
          : navigator.onLine === false
            ? 'No connection. Try again when you are online.'
            : 'That did not work. Try again.';
  }
  S.alBusy = '';
  render();
}
function alOn() {
  // The phone only shows its question straight after a tap, so this comes before anything else.
  const asked = Notification.requestPermission();
  alRun('on', async () => {
    if ((await asked) !== 'granted') throw new Error('denied');
    alSet(await alJoin(S.al.key));
  });
}
async function alPrefs(p) {
  const sub = await alSub();
  alSet(await alPost('prefs', Object.assign({ endpoint: sub && sub.endpoint }, p)));
}
async function alTest() {
  const sub = await alSub();
  const st = await alPost('test', { endpoint: sub && sub.endpoint });
  alSet(st);
  S.alNote = !st.here
    ? 'This phone’s sign-up had ended. Turn alerts on again.'
    : st.failed
      ? 'The alert was not accepted (' + st.failed.code + '). Try again later.'
      : 'Sent. Lock the phone to see the next one on your watch.';
}
// The rest alert goes out from the server, because a locked phone stops this page and its timer.
let restN = 0;
const restStamp = () => {
  restN = Math.max(Date.now(), restN + 1);
  return restN;
};
// The set to do after one of the lift named by planned. extra counts a set that is still running as done.
function comingUp(sess, planned, extra) {
  const rows = dayFor(sess).lifts.map((d) => rowFor(d, sess));
  const next = nextUp(
    rows.map((r) => ({
      id: r.planned,
      pair: r.def.pair,
      sets: r.sets.length,
      done: r.sets.filter(Boolean).length + (extra && r.planned === planned ? 1 : 0)
    })),
    planned
  );
  if (!next) return null;
  const r = rows.find((x) => x.planned === next.id);
  const load = isCardio(r.info)
    ? amount(r)
    : weightless(r.def)
      ? count(r.target.reps, r.unit)
      : wtext(r.weight, r.info) + ' × ' + qty(r.target.reps, r.unit);
  return { title: r.info.name + (next.sets > 1 ? ', set ' + (next.done + 1) + ' of ' + next.sets : ''), load: load };
}
const restText = (next) => ({ title: next.title, body: 'Rest is over. ' + next.load + '.' });
// What the server still has to send, soonest first: [{ ms, title, body }]. It replaces what was asked before.
function sendAlerts(list) {
  if (!S.meta.restAlert) return;
  const l = list.filter((x) => x.ms > 3500); // anything sooner is heard here, and the server takes none under 3 seconds
  if (!l.length) {
    restAlertOff();
    return;
  }
  alPost('rest', Object.assign({ n: restStamp(), more: l.slice(1) }, l[0])).catch(() => {});
}
function restAlert(sess, planned) {
  if (!S.meta.restAlert || !S.meta.rest) return;
  const next = comingUp(sess, planned);
  sendAlerts(next ? [Object.assign({ ms: S.meta.rest.end - Date.now() }, restText(next))] : []);
}
function restAlertOff() {
  if (S.meta.restAlert) alPost('rest-off', { n: restStamp() }).catch(() => {});
}
// Once the app is open again, its alerts on the lock screen have done their job.
async function clearAlerts() {
  if (!PUSH) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    (reg ? await reg.getNotifications() : []).forEach((n) => {
      if (n.tag !== 'test') n.close();
    });
  } catch (e) {
    /* they stay until swiped away */
  }
}
const toggle = (k, on, name) =>
  '<button class="switch" role="switch" data-act="al-set" data-k="' +
  k +
  '" aria-checked="' +
  (on ? 'true' : 'false') +
  '" aria-label="' +
  name +
  '"' +
  (S.alBusy ? ' disabled' : '') +
  '><i></i></button>';
function alertCard() {
  if (DEMO || (S.al && S.al.off)) return '';
  const a = S.al;
  let h = '<div class="eyebrow pad">Alerts</div><section class="card stack alerts">';
  if (!PUSH)
    return (
      h +
      '<div class="sub">Alerts work in the app on your Home Screen. In Safari, tap Share, then Add to Home Screen, and open it from there.</div></section>'
    );
  if (!a) return h + '<div class="sub">Sign in to sync to set up alerts.</div></section>';
  if (!a.here)
    h +=
      '<div class="sub">A reminder before the gym and a buzz when your rest is over. With the phone locked, they reach your watch.</div><button class="outline" data-act="al-on"' +
      (S.alBusy ? ' disabled' : '') +
      '>' +
      (S.alBusy === 'on' ? 'Turning on…' : 'Turn on alerts') +
      '</button>';
  else {
    h +=
      '<div class="row"><div class="grow"><div class="name">Gym reminder</div>' +
      (a.gym
        ? '<select id="al-lead" aria-label="When to remind">' +
          LEADS.map((x) => '<option value="' + x[0] + '"' + (x[0] === a.lead ? ' selected' : '') + '>' + x[1] + '</option>').join(
            ''
          ) +
          '</select>'
        : '<div class="sub">Off</div>') +
      '</div>' +
      toggle('gym', a.gym, 'Gym reminder') +
      '</div>';
    h +=
      '<div class="row"><div class="grow"><div class="name">Rest is over</div><div class="sub">' +
      (a.rest ? 'When the phone is locked' : 'Off') +
      '</div></div>' +
      toggle('rest', a.rest, 'Rest is over') +
      '</div>';
    h +=
      '<div class="row foot"><div class="sub">Quiet from 23:00 to 07:00</div><button class="mini" data-act="al-test"' +
      (S.alBusy ? ' disabled' : '') +
      '>' +
      (S.alBusy === 'test' ? 'Sending…' : 'Send a test') +
      '</button></div>';
  }
  return h + (S.alNote ? '<div class="sub" role="status">' + esc(S.alNote) + '</div>' : '') + '</section>';
}
// Sound is a choice for each phone, so it stays on the phone.
const knob = (what, on, name) =>
  '<button class="switch" role="switch" data-act="' +
  what +
  '" aria-checked="' +
  (on ? 'true' : 'false') +
  '" aria-label="' +
  name +
  '"><i></i></button>';
function soundCard() {
  if (DEMO) return '';
  let h =
    '<div class="eyebrow pad">Timers</div><section class="card stack sound"><div class="row"><div class="grow"><div class="name">Sound</div><div class="sub">' +
    (S.meta.mute ? 'Off' : 'Start, last 3 seconds and end') +
    '</div></div>' +
    knob('t-sound', !S.meta.mute, 'Timer sound') +
    '</div>';
  if (navigator.audioSession && !S.meta.mute)
    h +=
      '<div class="row"><div class="grow"><div class="name">Also in silent mode</div><div class="sub">May pause your music</div></div>' +
      knob('t-loud', S.meta.loud, 'Timer sound in silent mode') +
      '</div>';
  return h + '</section>';
}
function checkin() {
  const c = entry('checkin:' + ymd(new Date()));
  const val = (v) => (v === undefined || v === null ? '' : v);
  let h =
    '<header class="top"><h1>Check-in</h1><div class="sub">Once a week: waist, body weight and photos, at the same time of day.</div></header>';
  h +=
    '<section class="card stack"><div class="eyebrow">' +
    esc(dayLabel(new Date())) +
    '</div><label class="field"><span>Waist, inches</span><input id="ci-waist" type="number" inputmode="decimal" step="0.25" min="0" value="' +
    esc(val(c.waist_in)) +
    '"></label><label class="field"><span>Body weight, lb</span><input id="ci-weight" type="number" inputmode="decimal" step="0.5" min="0" value="' +
    esc(val(c.weight_lb)) +
    '"></label><button class="outline' +
    (c.photos ? ' on' : '') +
    '" data-act="photos" aria-pressed="' +
    (c.photos ? 'true' : 'false') +
    '">' +
    (c.photos ? 'Photos taken' : 'Mark photos taken') +
    '</button></section>';
  h += paceCard();
  h +=
    '<label class="eyebrow pad" for="photo-note">Photo setup</label><textarea id="photo-note" rows="3" placeholder="What to wear, distance, camera height, light">' +
    esc(setting('photo_note') || '') +
    '</textarea>';
  h +=
    '<label class="field card"><span>Goal weight, lb<br><span class="sub">About ' +
    goal().pace +
    ' lb a week, never more than ' +
    goal().max +
    '</span></span><input id="goal-weight" type="number" inputmode="decimal" step="1" min="0" value="' +
    (goal().target || '') +
    '"></label>';
  h +=
    '<label class="field card"><span>Sessions a week<br><span class="sub">Low mode uses ' +
    LOW.week_target +
    '</span></span><input id="week-target" type="number" inputmode="numeric" step="1" min="1" max="7" value="' +
    weekTarget() +
    '"></label>';
  h += soundCard() + alertCard() + calCard();
  const list = checkins().reverse().slice(0, 12);
  if (list.length) {
    h +=
      '<div class="eyebrow pad">History</div><section class="card list">' +
      list
        .map((r) => {
          const d = entry(r.id);
          return (
            '<div class="item"><div class="grow"><div class="name">' +
            esc(dayLabel(fromYmd(r.date))) +
            '</div><div class="sub">' +
            (d.photos ? 'Photos taken' : 'No photos') +
            '</div></div><div class="right"><div class="num">' +
            (d.waist_in ? esc(d.waist_in) + ' in' : '–') +
            '</div><div class="why">' +
            (d.weight_lb ? esc(d.weight_lb) + ' lb' : '') +
            '</div></div></div>'
          );
        })
        .join('') +
      '</section>';
  }
  return DEMO ? h : h + '<a class="outline linkbtn" href="/api/usage">Demo visits</a>';
}
// Which screen the app opens on: the workout while one is running or a planned session is about to start, else food.
const SOON = 30; // minutes before the usual gym time
const LATE = 120; // minutes after it
function home() {
  if (!ready()) return 'food';
  const s = current();
  if (s && Date.now() - Date.parse(s.started_at) < 4 * 3600000) return 'workout';
  if (DEMO) return 'today';
  const date = ymd(new Date());
  const next = weekPlan(program(), data(), all('entry'), date, (t) => ymd(new Date(t))).next;
  if (!next || next.date !== date) return 'food';
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const past = mins(hm()) - mins(gymTimeOn(date, gymTimes(setting('gym_time'), setting('gym_time_weekend'))));
  return past >= -SOON && past <= LATE ? 'today' : 'food';
}
// Nothing of the app shows until this phone holds a plan, which only arrives after a sign-in. Later it works offline too.
const ready = () => !!program() && !S.meta.partial; // partial: a long history is still arriving, settings maybe last
function gate() {
  const asks = S.sync === 'signin';
  const line = asks
    ? 'This is a private training log.'
    : S.sync === 'offline'
      ? 'You are offline. Connect once to load your log.'
      : S.sync === 'error'
        ? 'That did not load. Close the app and open it again.'
        : 'Loading';
  return (
    '<section class="gate"><svg viewBox="0 0 240 72" aria-hidden="true"><path d="M8 36H232"/><path class="p" d="M62 8V64M178 8V64"/><path class="q" d="M46 18V54M194 18V54"/></svg><h1>Strength tracker</h1><p>' +
    line +
    '</p>' +
    (asks ? '<a class="enter" href="/api/login">Sign in</a><a class="outline linkbtn" href="/demo">Try the demo</a>' : '') +
    '</section>'
  );
}
function render() {
  if (!ready()) {
    $('#app').innerHTML = gate();
    $('#nav').hidden = true;
    S.stamp = null;
    return;
  }
  const html =
    S.view === 'workout'
      ? workout()
      : S.view === 'lift'
        ? liftView()
        : S.view === 'progress'
          ? progress()
          : S.view === 'checkin'
            ? checkin()
            : S.view === 'food'
              ? food()
              : S.view === 'goals'
                ? goals()
                : today();
  $('#app').innerHTML = html;
  const tabs = S.view === 'goals' || S.view === 'food' || S.view === 'today' || S.view === 'progress' || S.view === 'checkin';
  $('#nav').hidden = !tabs;
  document
    .querySelectorAll('#nav button')
    .forEach((b) => b.classList.toggle('on', b.dataset.to === (S.view === 'goals' ? 'progress' : S.view)));
  S.stamp = mealStamp();
  tick();
  if (S.view === 'progress' && map) map.drawn();
  if (demo) demo.drawn();
  else useScreen();
}

// ---- how the app is used ----
// A light log for the owner's own database: which screen and which parts of it, and what was undone, lowered, swapped or skipped. Never anything typed, never in the demo.
// It is kept apart from the workout's own data and sent after a sync, so it cannot slow a tap or hold up a set.
let useView = null; // the screen last written down
let useOpened = true; // the next screen is the one the app opens on
let useBusy = false;
let useAt = 0;
let useTimer = null;
const useErrors = {};
const useKeep = () => {
  clearTimeout(useTimer);
  useTimer = null;
  idbPut('meta', 'use', S.meta.use || []);
};
function use(what, x) {
  if (DEMO) return;
  const q = S.meta.use || (S.meta.use = []);
  const e = Object.assign({ id: uid(), at: Date.now(), what: what, screen: S.view, app: VERSION, times: 1 }, x);
  const p = q[q.length - 1];
  // The same tap over and over is one row with a count.
  if (p && !useBusy && e.at - p.at < 10000 && ['what', 'screen', 'detail', 'lift', 'set', 'session'].every((k) => p[k] === e[k]))
    p.times += 1;
  else q.push(e);
  if (q.length > 1000) q.splice(0, q.length - 1000);
  if (!useTimer) useTimer = setTimeout(useKeep, 1000);
}
function useScreen() {
  if (S.view === useView) return;
  useView = S.view;
  use('screen', useOpened ? { detail: 'open' } : {});
  useOpened = false;
  if (S.view === 'food') useBegin('meal');
  else delete useJobs.meal;
}
// Only while there is rest left: after that the same button just moves on.
function useSkip() {
  const left = S.meta.rest ? Math.ceil((S.meta.rest.end - Date.now()) / 1000) : 0;
  if (left > 0) use('skip', { detail: 'rest', n: left });
}
// What happened to the timer of a set in seconds. start gives the real rest before it, because it is tapped when the set begins.
const useHold = (h, how, n) => use('timer', { detail: how, lift: h.lift, set: h.j + 1, session: h.s, n: n });
// Taps on the parts of the app that can go unused, each by a fixed name: never which muscle, food or goal it was. PARTS in uselog.js holds the same names.
const PART = {
  day: 'choose_workout',
  low: 'low_mode',
  plan: 'plan_days',
  review: 'review_plan',
  effort: 'effort',
  meal: 'meal_tick',
  eat: 'food_shortcut',
  other: 'food_grams',
  past: 'food_yesterday',
  count: 'food_counters',
  extra: 'extra_activity',
  photos: 'checkin_photos',
  'al-on': 'alerts',
  'al-set': 'alerts',
  'cal-sync': 'calendar_sync',
  't-big': 'rest_large',
  't-sound': 'timer_sound',
  't-loud': 'sound_when_silent',
  shot: 'rower_photo',
  'shot-edit': 'rower_numbers',
  say: 'tell_claude',
  'map-day': 'map_session',
  'map-lift': 'map_exercise',
  'map-go': 'map_exercise',
  'map-all': 'map_older',
  'map-how': 'map_rules',
  'aim-state': 'goal_change',
  'aim-hurt': 'goal_change',
  'aim-del': 'goal_change',
  'aim-say': 'goal_check',
  'aim-all': 'goal_check'
};
const TYPED = { note: 'setup_note', 'row-m': 'rower_numbers', 'ci-waist': 'weigh_in', 'ci-weight': 'weigh_in' };
const usePart = (k) => use('use', { detail: k });
function partOf(a, el) {
  const d = el.dataset;
  if (a === 'map-view') return ['muscles', 'strength', 'stamina'].indexOf(d.to) >= 0 ? 'map_' + d.to : '';
  if (a === 'map-muscle') return d.k ? 'map_muscle' : '';
  if (a === 'meal-edit') return S.mealEdit ? '' : 'usual_meals';
  if (a === 'aim-open') return G.open === d.k ? '' : 'goal_open';
  if (a === 'aim-save') return G.add && G.add.x.trim() ? 'goal_add' : '';
  return Object.prototype.hasOwnProperty.call(PART, a) ? PART[a] : '';
}
// How long two common jobs take, and in how many taps. Kept in memory: a job that a reload cuts in two is not counted.
const useJobs = {};
const useBegin = (k) => {
  useJobs[k] = { at: Date.now(), taps: 0 };
};
function useDone(k) {
  const j = useJobs[k];
  if (!j) return;
  delete useJobs[k];
  use('job', { detail: k + '_seconds', n: Math.round((Date.now() - j.at) / 1000) });
  use('job', { detail: k + '_taps', n: j.taps });
}
// Looks at a tap before it changes anything. Whatever goes wrong here, the tap goes on.
function useAct(a, el) {
  if (DEMO) return;
  try {
    const d = el.dataset;
    Object.keys(useJobs).forEach((k) => {
      useJobs[k].taps += 1;
    });
    const part = partOf(a, el);
    if (part) usePart(part);
    if (a === 'start' && !current()) useBegin('first_set');
    else if (a === 'finish') delete useJobs.first_set;
    else if (
      a === 'eat' ||
      (a === 'meal' && el.getAttribute('aria-pressed') !== 'true') ||
      (a === 'other' && $('#other-g').value !== '')
    )
      useDone('meal');
    if (a === 'set' || a === 'unset') {
      const s = logged(d);
      if (s)
        use(a === 'unset' || !(s.reps > 0) ? 'undo' : 'lower', {
          detail: a === 'unset' ? 'hold' : 'tap',
          lift: s.lift_id,
          set: s.set_index + 1,
          session: s.session_id
        });
    } else if (a === 'skip') useSkip();
    else if (a === 'swap' && !el.classList.contains('on')) use('swap', { lift: S.liftId, detail: d.to });
    else if (a === 'w') use('weight', { lift: S.liftId, detail: Number(d.d) > 0 ? 'up' : 'down' });
  } catch (e) {
    /* only the log misses it */
  }
}
// Where it broke, never the message, which could hold data. The same error counts once in ten minutes.
function useError(where) {
  const k = String(where)
    .replace(/[^\w .:+-]/g, '')
    .slice(0, 60);
  if (!k || Date.now() - (useErrors[k] || 0) < 600000) return;
  useErrors[k] = Date.now();
  use('error', { detail: k });
}
async function useSend() {
  const q = S.meta.use;
  if (DEMO || useBusy || !q || !q.length || Date.now() - useAt < 60000) return;
  useBusy = true;
  useAt = Date.now();
  const part = q.slice(0, 200);
  try {
    const r = await fetch('/api/use', {
      method: 'POST',
      redirect: 'manual',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: part })
    });
    if (r.ok) {
      S.meta.use = S.meta.use.filter((e) => part.indexOf(e) < 0);
      useKeep();
    }
  } catch (e) {
    /* offline: it goes with a later sync */
  }
  useBusy = false;
}
if (!DEMO) {
  const at = (s) => (String(s || '').match(/(\w+\.js):(\d+):(\d+)/) || [''])[0];
  window.addEventListener('error', (e) =>
    useError((e.error && e.error.name ? e.error.name : 'Error') + ' ' + at(e.filename + ':' + e.lineno + ':' + e.colno))
  );
  window.addEventListener('unhandledrejection', (e) =>
    useError((e.reason && e.reason.name ? e.reason.name : 'Rejection') + ' ' + at(e.reason && e.reason.stack))
  );
  let hid = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      hid = Date.now();
      if (useTimer) useKeep();
      return;
    }
    if (hid && Date.now() - hid > 30 * 60000) {
      useView = null;
      useOpened = true;
    }
    if (useJobs.meal) useBegin('meal'); // the time away was not spent on this screen
  });
  document.addEventListener('click', (e) => {
    const l = e.target.closest ? e.target.closest('a[href]') : null;
    if (l) {
      const h = l.getAttribute('href');
      if (h.startsWith('https://www.youtube.com/')) usePart('demo_video');
      else if (h === '/api/usage') usePart('demo_visits');
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    const k = t.dataset && t.dataset.aim ? 'goal_change' : Object.prototype.hasOwnProperty.call(TYPED, t.id) ? TYPED[t.id] : '';
    if (k) usePart(k);
  });
}

// ---- notes to Claude ----
// A note is an entry of kind feedback, written only by this app. Claude's mark on it is an entry of its own (kind fbstatus), written only by
// the connector, so the two never overwrite each other. The panel lives outside #app, so a redraw or a sync cannot touch what is being typed.
const VERSION = 18; // the app that is running, saved with each note: keep it the same as CACHE in sw.js
const SAY =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11h-8l-5 4v-4H4z"/><path class="p" d="M8 9h8M8 12h5"/></svg>';
const SCREENS = {
  food: 'Food',
  today: 'Workout',
  workout: 'Workout',
  lift: 'Exercise',
  progress: 'Progress',
  checkin: 'Check-in',
  goals: 'Goals and focus'
};
const MARKS = { seen: [1, 'Seen'], planned: [2, 'Planned'], done: [3, 'Done'] };
const dock = () => (DEMO ? '' : '<button class="dock say" data-act="say">' + SAY + 'Tell Claude</button>');
const sayMini = () => (DEMO ? '' : '<button class="say" data-act="say" aria-label="Tell Claude">' + SAY + '</button>');
// Words that call for help at once show their line on every screen, lighter ones only where problems are written down.
const sayCare = (text, at) => {
  const p = painLevel(text);
  return p === 2 || (at && at.screen === 'goals') ? p : 0;
};
let sayFrom = null; // while the panel is open: the screen under it and how far it was scrolled
let saidTimer = null;
// What was on screen: the exercise whose page is open, else the one of the last set logged, with how many of its sets are in.
function where() {
  const w = { screen: S.view, app: VERSION };
  const sess = current();
  if (!sess) return w;
  const day = dayFor(sess);
  const rows = day.lifts.map((d) => rowFor(d, sess));
  const last = (r) => r.sets.reduce((m, x) => (x && x.logged_at > m ? x.logged_at : m), '');
  const r =
    S.view === 'lift'
      ? rows.find((x) => x.planned === S.liftId)
      : rows.filter(last).sort((a, b) => last(b).localeCompare(last(a)))[0];
  w.workout = day.name;
  if (r) Object.assign(w, { lift: r.id, name: r.info.name, set: r.sets.filter(Boolean).length, of: r.sets.length });
  return w;
}
const place = (w) =>
  w.name && (w.screen === 'workout' || w.screen === 'lift')
    ? w.name + (w.set ? ', set ' + w.set + ' of ' + w.of : '')
    : SCREENS[w.screen] || 'App';
function sayList() {
  const el = $('#say-list');
  if (!el) return;
  let done = 0;
  const list = all('entry')
    .filter((r) => r.kind === 'feedback' && !r.deleted_at)
    .map((r) => ({ r: r, d: entry(r.id), m: entry(r.id.replace('feedback:', 'fbstatus:')) }))
    .sort((a, b) => String(b.d.sent).localeCompare(String(a.d.sent)))
    .filter((x) => x.m.s !== 'done' || ++done <= 5);
  el.innerHTML = list
    .map((x) => {
      const m = MARKS[x.m.s] || [0, x.r._dirty ? 'Not sent yet' : 'Sent'];
      return (
        '<div class="said"><div class="txt">' +
        esc(x.d.text) +
        '</div><div class="row"><div class="state s' +
        m[0] +
        '"><span class="pips" aria-hidden="true">' +
        [1, 2, 3].map((i) => '<i' + (i <= m[0] ? ' class="on"' : '') + '></i>').join('') +
        '</span>' +
        m[1] +
        '</div>' +
        (m[0] ? '' : '<button class="mini" data-act="say-del" data-id="' + esc(x.r.id) + '">Remove</button>') +
        '</div>' +
        (x.m.a ? '<div class="sub">' + esc(x.m.a) + '</div>' : '') +
        '<div class="note">' +
        esc(place(x.d.at || {}) + ' · ' + dayLabel(new Date(x.d.sent))) +
        '</div></div>'
      );
    })
    .join('');
}
function sayTick() {
  const r = S.meta.rest;
  const left = r ? Math.ceil((r.end - Date.now()) / 1000) : -99;
  document.documentElement.classList.toggle('resting', S.view === 'workout' && left >= -20);
  const el = $('#say-rest');
  if (el) {
    el.className = left > 0 ? '' : 'go';
    el.textContent = left > 0 ? 'Rest ' + clock(left) : left >= -20 ? 'Rest is over' : '';
  }
}
function sayOpen() {
  if (DEMO || !ready() || sayFrom) return;
  // An unsent note comes back as it was, with the place it was started from.
  const old = S.meta.draft;
  const d = old && old.text.trim() ? old : { text: '', at: where() };
  S.meta.draft = d;
  sayFrom = { view: S.view, y: window.scrollY };
  const el = $('#say');
  el.innerHTML =
    '<div class="in"><div class="row"><button class="back" data-act="say-close">‹ ' +
    esc(SCREENS[S.view]) +
    '</button><div id="say-rest"></div></div><h1 class="small">' +
    esc(place(d.at)) +
    '</h1>' +
    (talk ? talk.parts.top : '') +
    '<textarea id="say-text" aria-label="Note to Claude" placeholder="' +
    (d.at.screen === 'goals' ? 'A goal, a focus or something that hurts' : 'Tell Claude what to change') +
    '"></textarea>' +
    aimCare(sayCare(d.text, d.at)) +
    '<div id="say-long" class="sub bad" role="status" hidden></div><button class="primary" data-act="say-send">Send</button><div id="say-list"></div>' +
    (talk ? talk.parts.end : '') +
    '</div>';
  el.hidden = false;
  const t = $('#say-text');
  t.value = d.text;
  t.focus({ preventScroll: true }); // straight after the tap, or an iPhone does not open its keyboard
  t.setSelectionRange(t.value.length, t.value.length);
  $('#app').inert = $('#nav').inert = true;
  sayList();
  sayTick();
  if (talk) talk.open();
}
function sayClose() {
  if (!sayFrom) return;
  const from = sayFrom;
  sayFrom = null;
  $('#say').hidden = true;
  $('#say').innerHTML = '';
  if (talk) talk.close();
  $('#app').inert = $('#nav').inert = false;
  document.documentElement.classList.toggle('draft', !!(S.meta.draft && S.meta.draft.text.trim()));
  redraw(); // what a sync brought in while the panel was open
  if (S.view === from.view) window.scrollTo(0, from.y);
}
function saySend() {
  const t = $('#say-text');
  const text = t.value.trim();
  if (!text) {
    t.focus();
    return;
  }
  if (talk && talk.send(text, S.meta.draft.at)) return;
  const note = { text: text, at: S.meta.draft.at, sent: iso(), tz: TZ };
  // The server takes 4000 characters in one entry. A longer note stays here instead of getting lost.
  const over = JSON.stringify(note).length - 3900;
  if (over > 0) {
    const w = $('#say-long');
    w.textContent = 'Too long by about ' + over + ' characters. Send it in two notes.';
    w.hidden = false;
    return;
  }
  putEntry('feedback:' + uid(), 'feedback', ymd(new Date()), note);
  setMeta('draft', null);
  usePart('note_sent');
  sayClose();
  const s = $('#said');
  s.hidden = false;
  clearTimeout(saidTimer);
  saidTimer = setTimeout(() => {
    s.hidden = true;
  }, 2500);
}
function sayAct(a, el) {
  if (a === 'say') sayOpen();
  else if (a === 'say-close') sayClose();
  else if (a === 'say-send') saySend();
  else if (a === 'say-del') {
    const r = S.rows.entry[el.dataset.id];
    if (r && confirm('Remove this note?')) {
      save('entry', Object.assign({}, r, { deleted_at: iso() }));
      sayList();
    }
  } else if (talk) talk.act(a, el);
}
if (DEMO) document.querySelectorAll('#nav .say').forEach((b) => b.remove());
else {
  document.body.insertAdjacentHTML(
    'beforeend',
    '<section id="say" role="dialog" aria-modal="true" aria-label="Tell Claude" hidden></section><div id="said" role="status" hidden>Saved for Claude</div>'
  );
  document.addEventListener('input', (e) => {
    if (e.target.id === 'say-text') {
      setMeta('draft', Object.assign({}, S.meta.draft, { text: e.target.value }));
      $('#say-long').hidden = true;
      const c = $('#say .aimcare');
      if (c) {
        const p = sayCare(e.target.value, S.meta.draft.at);
        c.textContent = AIM_CARE[p];
        c.hidden = !p;
        c.classList.toggle('now', p === 2);
      }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') sayClose();
  });
  setInterval(sayTick, 250);
}

// ---- the rower's screen from a photo ----
// The camera button sits beside the metres. shot.js holds the steps and is loaded for the first photo. Typing the metres works without any of it.
// entry row:<session id> is { m, t, w, spm }: metres, seconds, watts, strokes a minute. The photo itself is never kept.
const CAM =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5h3.2L9 5h6l1.8 2.5H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/></svg>';
let shotFor = null; // the session the photo belongs to
function rowMore(sid) {
  const d = entry('row:' + sid);
  const x = [d.t > 0 ? clock(d.t) : '', d.w > 0 ? d.w + ' W' : '', d.spm > 0 ? d.spm + ' a minute' : '']
    .filter(Boolean)
    .join(' · ');
  if (DEMO) return x ? '<div class="sub right">' + esc(x) + '</div>' : '';
  return x ? '<button class="mini rowmore" data-act="shot-edit" data-s="' + esc(sid) + '">' + esc(x) + ' ›</button>' : '';
}
async function shotSend(image) {
  try {
    const r = await fetch('/api/read', {
      method: 'POST',
      redirect: 'manual',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: image }),
      signal: AbortSignal.timeout(40000)
    });
    if (r.type === 'opaqueredirect' || r.status === 401) return { error: 'signin' };
    const d = await r.json();
    return d.values ? { values: d.values } : { error: d.error || 'failed' };
  } catch (e) {
    return { error: navigator.onLine === false ? 'offline' : 'failed' };
  }
}
async function shotOpen(file) {
  const sid = shotFor;
  const y = window.scrollY;
  let m;
  try {
    m = await import('./shot.js');
  } catch (e) {
    alert('The photo didn’t open. Type the metres in.');
    return;
  }
  $('#app').inert = $('#nav').inert = true;
  m.open(file, {
    saved: entry('row:' + sid),
    send: shotSend,
    again: () => $('#row-p').click(),
    save: (v) => putEntry('row:' + sid, 'row', ymd(new Date()), Object.assign({ m: 0 }, v)),
    closed: () => {
      $('#app').inert = $('#nav').inert = false;
      redraw();
      window.scrollTo(0, y);
    }
  });
}
function shotAct(a, el) {
  shotFor = el.dataset.s;
  if (a === 'shot-edit') shotOpen(null);
  else $('#row-p').click(); // straight after the tap, or an iPhone does not open its camera
}
if (!DEMO) {
  // Outside #app, so a redraw while the camera is open cannot lose the photo.
  document.body.insertAdjacentHTML('beforeend', '<input id="row-p" type="file" accept="image/*" hidden>');
  $('#row-p').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f && shotFor) shotOpen(f);
  });
}

// ---- sound ----
// An iPhone set to silent mutes a page's sound. The playback type gets past that, but it can pause music from other apps, so it is a choice (loud).
let actx = null;
const CUES = {
  rest: [[523, 0, 0.12]],
  tick: [[880, 0, 0.09]],
  go: [[1175, 0, 0.5]],
  part: [
    [988, 0, 0.16],
    [784, 0.2, 0.3]
  ],
  end: [
    [784, 0, 0.16],
    [988, 0.18, 0.16],
    [1319, 0.36, 0.6]
  ]
};
const busy = () => !!(S.meta.hold || S.meta.rest);
function audio(tap) {
  if (S.meta.mute) return;
  try {
    if (navigator.audioSession) navigator.audioSession.type = S.meta.loud ? 'playback' : 'ambient';
    // Phones only allow sound that began with a tap.
    if (!actx && tap) actx = new (window.AudioContext || window.webkitAudioContext)();
    // In silent mode's playback type the sound is only held while a timer runs, so music can go on in between.
    if (actx && actx.state !== 'running' && (busy() || !S.meta.loud)) actx.resume().catch(() => {});
  } catch (e) {
    /* sound is optional */
  }
}
function cue(name) {
  if (name === 'end' && navigator.vibrate) navigator.vibrate([200, 100, 200]);
  if (S.meta.mute) return;
  audio();
  if (!actx) return;
  const asked = Date.now();
  const play = () => {
    // Sounds asked for while the page was asleep are not caught up on.
    if (Date.now() - asked > 400) return;
    CUES[name].forEach((c) => {
      const t = actx.currentTime + c[1];
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = 'triangle';
      o.frequency.value = c[0];
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(name === 'rest' ? 0.3 : 0.8, t + 0.01);
      g.gain.setValueAtTime(name === 'rest' ? 0.3 : 0.8, t + c[2] - 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + c[2]);
      o.connect(g);
      g.connect(actx.destination);
      o.start(t);
      o.stop(t + c[2] + 0.02);
    });
  };
  try {
    if (actx.state === 'running') play();
    else actx.resume().then(play, () => {});
  } catch (e) {
    /* sound is optional */
  }
}

// ---- timers: the rest between sets, and sets in seconds ----
// Both are worked out from the clock, so they stay right after the phone was locked or the app was closed.
function logSet(o, reps, at) {
  save('set_log', {
    id: o.id,
    session_id: o.s,
    lift_id: o.lift,
    set_index: o.j,
    weight_lb: o.weight,
    target_reps: o.target,
    reps: reps,
    logged_at: new Date(at).toISOString(),
    deleted_at: null
  });
  if (!S.rows.lift_result[o.s + '|' + o.lift])
    save('lift_result', { session_id: o.s, lift_id: o.lift, planned_lift_id: o.planned, effort: null });
  const end = at + o.rest * 1000;
  // After the last set of the workout there is nothing left to rest for, and no rest bar over Finish.
  const more = o.rest > 0 && end > Date.now() - 20000 && comingUp(S.rows.session[o.s], o.planned);
  setMeta('rest', more ? { end: end, total: o.rest } : null);
  if (S.meta.rest) restAlert(S.rows.session[o.s], o.planned);
  else restAlertOff();
  useDone('first_set');
}
const READY = 5; // seconds to get into position
const SWITCH = 8; // and to change sides
// How a set in seconds is split comes from setting:holds ({ list: { exercise id: how } }). An exercise without an entry is one hold.
// { each: ['Left side', 'Right side'] }: every side takes the full time, and the set counts as its shortest side.
// { parts: [[30, 'Stretch'], [60, 'Squat']] }: the parts share the time, and the set counts as their sum.
function holdSteps(how, target) {
  let list = [[target, '']];
  if (Array.isArray(how.each) && how.each.length) list = how.each.map((n) => [target, n]);
  else if (Array.isArray(how.parts) && how.parts.length) {
    const sum = how.parts.reduce((n, p) => n + p[0], 0);
    let done = 0;
    let given = 0;
    list = how.parts
      .map((p) => {
        done += p[0];
        const t = Math.round((target * done) / sum) - given;
        given += t;
        return [t, p[1]];
      })
      .filter((p) => p[0] > 0);
  }
  return list.reduce((a, p, i) => a.concat({ k: 'wait', t: i ? SWITCH : READY, n: p[1] }, { k: 'hold', t: p[0], n: p[1] }), []);
}
function startHold(o, r) {
  const all = entry('setting:holds').list || {};
  const how = (Object.prototype.hasOwnProperty.call(all, r.id) && all[r.id]) || {};
  // Starting a hold ends the rest. It comes back if the hold is cancelled.
  setMeta(
    'hold',
    Object.assign({}, o, {
      each: Array.isArray(how.each),
      name: r.info.name,
      of: r.sets.length,
      steps: holdSteps(how, o.target),
      i: 0,
      at: Date.now(),
      held: [],
      prev: S.meta.rest || null
    })
  );
  setMeta('rest', null);
  useHold(o, 'start', o.target);
  audio(true);
  holdAlerts(S.meta.hold);
}
// Everything still ahead, for a phone that gets locked: the end of each part, the end of the set and the end of the rest after it.
function holdAlerts(h) {
  if (!S.meta.restAlert) return;
  let ms = h.at - Date.now();
  const list = [];
  h.steps.forEach((st, i) => {
    if (i < h.i) return;
    ms += st.t * 1000;
    if (st.k !== 'hold') return;
    const next = h.steps[i + 1];
    list.push(
      next
        ? { ms: ms, title: 'Next: ' + next.n, body: 'Starts in ' + next.t + ' seconds.' }
        : {
            ms: ms,
            title: h.name + (h.of > 1 ? ', set ' + (h.j + 1) + ' of ' + h.of : ''),
            body: 'Time is up.' + (h.rest > 0 ? ' Rest ' + clock(h.rest) + '.' : '')
          }
    );
  });
  const after = h.rest > 0 ? comingUp(S.rows.session[h.s], h.planned, true) : null;
  if (after) list.push(Object.assign({ ms: ms + h.rest * 1000 }, restText(after)));
  sendAlerts(list);
}
function holdStep(h, at, secs, tapped) {
  const st = h.steps[h.i];
  const fresh = Date.now() - at < 1500;
  if (st.k === 'hold') h.held.push(secs);
  h.i++;
  h.at = at;
  h.off = 0;
  const next = h.steps[h.i];
  if (tapped && (next || st.k === 'wait')) useHold(h, st.k === 'wait' ? 'start_now' : 'next', secs);
  if (next) {
    setMeta('hold', h);
    if (fresh) cue(next.k === 'hold' ? 'go' : 'part');
    if (tapped) holdAlerts(h);
    return;
  }
  const reps = Math.min(h.target, h.each ? Math.min.apply(null, h.held) : h.held.reduce((a, b) => a + b, 0));
  if (reps < 1) {
    cancelHold(h);
    return;
  }
  logSet(h, reps, at);
  useHold(h, tapped ? 'stop' : 'end', reps);
  setMeta('hold', null);
  face.done = { until: Date.now() + 1600, reps: reps, full: reps >= h.target, h: h };
  if (fresh) cue(tapped ? 'rest' : 'end');
  render();
  wake();
}
function cancelHold(h) {
  useHold(
    h,
    'cancel',
    h.held.reduce((a, b) => a + b, 0)
  );
  setMeta('hold', null);
  const sess = S.rows.session[h.s];
  if (h.prev && h.prev.end > Date.now() && sess) {
    setMeta('rest', h.prev);
    restAlert(sess, h.planned);
  } else restAlertOff();
}
function holdRun() {
  const h = S.meta.hold;
  if (!h) return;
  const sess = S.rows.session[h.s];
  const set = S.rows.set_log[h.id];
  // The workout was finished, or this set was logged, somewhere else.
  if (!sess || sess.status !== 'in_progress' || (set && !set.deleted_at)) {
    setMeta('hold', null);
    render();
    return;
  }
  while (S.meta.hold && Date.now() >= h.at + h.steps[h.i].t * 1000) holdStep(h, h.at + h.steps[h.i].t * 1000, h.steps[h.i].t);
  if (!S.meta.hold) return;
  const left = Math.ceil(h.at / 1000 + h.steps[h.i].t - Date.now() / 1000);
  if (left <= 3 && h.tick !== h.i + ':' + left) {
    h.tick = h.i + ':' + left;
    cue('tick');
  }
  // With the app on screen this end is heard here, so its alert is called off just before it would come. The later ones stay.
  if (left <= 3 && h.steps[h.i].k === 'hold' && !h.off && document.visibilityState === 'visible') {
    h.off = 1;
    holdAlerts(h);
  }
}
function tick() {
  holdRun();
  restRun();
  stage();
  if (S.meta.loud && actx && actx.state === 'running' && !busy() && !face.on) actx.suspend().catch(() => {});
}
function restRun() {
  if ((S.view === 'today' || S.view === 'food') && S.stamp && S.stamp !== mealStamp() && !typing()) {
    if (S.stamp.slice(0, 10) !== ymd(new Date())) {
      S.past = S.all = false;
      S.open = null;
    }
    render();
    return;
  }
  const el = $('#rest');
  const r = S.meta.rest;
  if (!r) {
    if (el) el.hidden = true;
    return;
  }
  // The rest timer also rings while another tab is open.
  const left = Math.ceil((r.end - Date.now()) / 1000);
  // With the app on screen this timer rings, so the alert is called off just before it would come.
  if (left > 0 && left <= 3 && !r.off && document.visibilityState === 'visible') {
    r.off = 1;
    restAlertOff();
  }
  if (left > 0 && left <= 3 && r.tick !== left) {
    r.tick = left;
    cue('tick');
  }
  if (left <= 0 && !r.rang) {
    r.rang = 1;
    setMeta('rest', r);
    cue('end');
  }
  if (left < -20) {
    setMeta('rest', null);
    if (el) el.hidden = true;
    return;
  }
  if (!el) return;
  el.hidden = false;
  el.classList.toggle('go', left <= 0);
  $('#clock').textContent = left > 0 ? clock(left) : 'Go';
  $('#bar').style.width = Math.max(0, Math.min(100, (left / r.total) * 100)) + '%';
}

// ---- the timer on the whole screen ----
// Always for a hold, and for a rest once its clock is tapped (big), until it is made small again. The colour runs out with the time,
// so it can be read from the floor. It lives outside #app, so a redraw or a sync cannot touch it.
const face = { on: false, key: '', since: 0, opened: 0, done: null };
const ICON = {
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  small: '<path d="M6 9l6 6 6-6"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5V5.5L7.5 9.5zM15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/>',
  mute: '<path d="M4 9.5v5h3.5L12 18.5V5.5L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5"/>'
};
const icon = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg>';
const digits = (n) => (n > 99 ? clock(n) : String(n));
function facing() {
  const now = Date.now();
  const h = S.meta.hold;
  const about = (x) => x.name.split(':')[0] + (x.of > 1 ? ' · set ' + (x.j + 1) + ' of ' + x.of : '');
  if (h) {
    const st = h.steps[h.i];
    const left = Math.min(st.t, Math.max(0, st.t - (now - h.at) / 1000));
    const wait = st.k === 'wait';
    return {
      key: 'hold' + h.id + h.i,
      mode: wait ? 'wait' : 'run',
      what: wait ? (st.n || 'Starts') + ' in' : st.n || 'Hold',
      num: digits(Math.max(1, Math.ceil(left))),
      fill: wait ? 0 : left / st.t,
      about: about(h),
      main: wait ? 'Start now' : h.i < h.steps.length - 1 ? 'Next' : 'Stop',
      alt: h.i ? '' : 'Already done',
      close: 'Cancel',
      steps: h.steps,
      i: h.i
    };
  }
  if (face.done && now < face.done.until) {
    const d = face.done;
    return {
      key: 'done' + d.h.id,
      mode: d.full ? 'full' : 'part',
      what: d.full ? 'Done' : 'Logged',
      num: digits(d.reps),
      fill: 0,
      about: about(d.h),
      main: '',
      alt: '',
      steps: d.h.steps,
      i: d.h.steps.length
    };
  }
  face.done = null;
  const r = S.meta.rest;
  const say = $('#say');
  if (!r || !S.meta.big || S.view !== 'workout' || (say && !say.hidden)) return null;
  const left = Math.ceil((r.end - now) / 1000);
  const go = left <= 0;
  return {
    key: 'rest' + r.end + go,
    mode: go ? 'full' : 'run',
    what: go ? 'Rest is over' : 'Rest',
    num: go ? 'Go' : clock(left),
    fill: go ? 0 : Math.min(1, (r.end - now) / 1000 / r.total),
    about: null,
    main: go ? 'Next set' : 'Skip rest',
    alt: '',
    close: 'Make the timer small',
    small: true
  };
}
function stage() {
  const m = facing();
  let el = $('#stage');
  if (!m) {
    if (face.on) {
      face.on = false;
      face.key = '';
      el.hidden = true;
      $('#app').inert = $('#nav').inert = false;
    }
    return;
  }
  if (!el) {
    const f = '<div class="what"></div><div class="num"></div><div class="segs"></div><div class="about"></div>';
    document.body.insertAdjacentHTML(
      'beforeend',
      '<section id="stage" role="dialog" aria-modal="true" aria-label="Timer" hidden><div class="sink"></div><div class="face">' +
        f +
        '</div><div class="ends"><button data-act="t-close"></button><button data-act="t-sound"></button></div><div class="foot"><button class="alt" data-act="t-done"></button><button class="stop" data-act="t-main"></button></div></section>'
    );
    el = $('#stage');
  }
  const each = (k, fn) => el.querySelectorAll(k).forEach(fn);
  if (!face.on) {
    face.on = true;
    face.opened = Date.now();
    el.hidden = false;
    $('#app').inert = $('#nav').inert = true;
  }
  const key = m.key + !!S.meta.mute;
  if (face.key !== key) {
    if (face.key.indexOf(m.key) !== 0) face.since = Date.now();
    face.key = key;
    el.className = m.mode + (m.small ? ' pause' : ''); // pause: a rest, in its own color
    const sess = m.about === null ? current() : null;
    const next = sess ? comingUp(sess, lastPlanned(sess)) : null;
    const about = m.about === null ? (next ? 'Next: ' + next.title : '') : m.about;
    each('.what', (x) => {
      x.textContent = m.what;
    });
    each('.about', (x) => {
      x.textContent = about;
    });
    each('.segs', (x) => {
      x.innerHTML =
        m.steps && m.steps.length > 2
          ? m.steps
              .map((s, i) =>
                s.k === 'hold'
                  ? '<i class="' + (i < m.i ? 'past' : i <= m.i + 1 ? 'now' : '') + '" style="flex-grow:' + s.t + '"></i>'
                  : ''
              )
              .join('')
          : '';
    });
    const put = (b, text) => {
      b.textContent = text;
      b.hidden = !text;
    };
    put(el.querySelector('.stop'), m.main);
    put(el.querySelector('.alt'), m.alt);
    const c = el.querySelector('[data-act=t-close]');
    c.hidden = !m.close;
    if (m.close) {
      c.innerHTML = icon(m.small ? 'small' : 'close');
      c.setAttribute('aria-label', m.close);
    }
    const s = el.querySelector('[data-act=t-sound]');
    s.innerHTML = icon(S.meta.mute ? 'mute' : 'sound');
    s.setAttribute('aria-label', S.meta.mute ? 'Turn the sound on' : 'Turn the sound off');
    if (m.main) el.querySelector('.stop').focus({ preventScroll: true });
  }
  el.style.setProperty('--fill', m.fill.toFixed(4));
  each('.num', (x) => {
    if (x.textContent !== m.num) {
      x.textContent = m.num;
      x.style.setProperty('--n', { 1: 66, 2: 66, 4: 40 }[m.num.length] || 32);
    }
  });
}
// The lift of the last set logged, for the name of the next one.
function lastPlanned(sess) {
  const x = all('set_log')
    .filter((r) => r.session_id === sess.id && !r.deleted_at)
    .sort((a, b) => String(b.logged_at).localeCompare(String(a.logged_at)))[0];
  const res = x && S.rows.lift_result[sess.id + '|' + x.lift_id];
  return res ? res.planned_lift_id : null;
}
function timerAct(a) {
  const h = S.meta.hold;
  const now = Date.now();
  // A second tap of the same finger, or one meant for the step that has just ended, does nothing.
  const early = now - (a === 't-close' ? face.opened : face.since) < 400;
  if (a === 't-sound') {
    setMeta('mute', !S.meta.mute);
    audio(true);
    if (!S.meta.mute) cue('rest');
  } else if (a === 't-loud') {
    setMeta('loud', !S.meta.loud);
    audio(true);
    cue('end');
  } else if (a === 't-big') setMeta('big', true);
  else if (early) return;
  else if (a === 't-close') {
    if (h) cancelHold(h);
    else setMeta('big', false);
  } else if (a === 't-main') {
    if (h) holdStep(h, now, Math.min(h.steps[h.i].t, Math.max(0, Math.floor((now - h.at) / 1000))), true);
    else {
      useSkip();
      setMeta('rest', null);
      restAlertOff();
    }
  } else if (a === 't-done' && h) {
    useHold(h, 'skip', h.target);
    logSet(h, h.target, now);
    setMeta('hold', null);
    cue('rest');
  }
  render();
  wake();
}
let lock = null;
async function wake() {
  try {
    const want = S.view === 'workout' || S.view === 'lift' || !!S.meta.hold;
    if (want && !lock && navigator.wakeLock && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => {
        lock = null;
      });
    } else if (!want && lock) {
      await lock.release();
      lock = null;
    }
  } catch (e) {
    lock = null;
  }
}

// ---- sync ----
let syncing = false;
let again = false;
let timer = null;
function queueSync() {
  clearTimeout(timer);
  timer = setTimeout(sync, 3000);
}
// Redraws after a sync. What was typed in a field that only saves with its own button stays.
function redraw() {
  const typed = ['#other-g', '#gc-id', '#gc-secret'].map((k) => [k, $(k) && $(k).value]).filter((x) => x[1]);
  render();
  typed.forEach((x) => {
    if ($(x[0])) $(x[0]).value = x[1];
  });
}
function setSync(state) {
  S.sync = state;
  // A redraw would wipe a field that is being typed in.
  const active = document.activeElement;
  if (!(active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT'))) redraw();
  sayList();
  if (talk) talk.drawn();
  if (state === 'ok') useSend();
  else if (state === 'error') useError('sync');
}
async function sync() {
  if (DEMO) return;
  if (syncing) {
    again = true;
    return;
  }
  syncing = true;
  clearTimeout(timer);
  const sent = [];
  const first = !ready();
  Object.keys(S.rows).forEach((t) =>
    all(t).forEach((r) => {
      if (r._dirty) {
        const row = Object.assign({}, r);
        delete row._dirty;
        sent.push({ table: t, row: row });
      }
    })
  );
  let state = 'error';
  try {
    if (navigator.onLine === false) throw new Error('offline');
    const res = await fetch('/api/sync', {
      method: 'POST',
      redirect: 'manual',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cursor: S.meta.cursor || 0, changes: sent })
    });
    if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) state = 'signin';
    else if (res.ok) {
      const out = await res.json();
      sent.forEach((c) => {
        const cur = S.rows[c.table][PK[c.table](c.row)];
        if (cur && cur.updated_at === c.row.updated_at) {
          delete cur._dirty;
          idbPut('rows', c.table + '|' + PK[c.table](cur), cur);
        }
      });
      (out.changes || []).forEach((c) => {
        if (!S.rows[c.table]) return;
        const k = PK[c.table](c.row);
        const cur = S.rows[c.table][k];
        if (cur && cur._dirty && cur.updated_at >= c.row.updated_at) return;
        S.rows[c.table][k] = c.row;
        idbPut('rows', c.table + '|' + k, c.row);
      });
      setMeta('cursor', out.cursor);
      setMeta('syncedAt', Date.now());
      try {
        localStorage.setItem('own-log', '1');
      } catch (e) {
        /* only keeps the owner's own demo visits out of the count */
      }
      state = 'ok';
      if (out.more) again = true;
      if (first) setMeta('partial', !!out.more);
      if (first && ready()) S.view = home();
    }
  } catch (e) {
    state = navigator.onLine === false ? 'offline' : 'error';
  }
  syncing = false;
  setSync(state);
  if (again) {
    again = false;
    sync();
  }
}
async function decide(version, decision) {
  if (DEMO) {
    if (decision === 'approve') {
      save('program', Object.assign({}, program(), { status: 'retired' }));
      setMeta('day', null);
    }
    save(
      'program',
      Object.assign({}, S.rows.program[version], { status: decision === 'approve' ? 'active' : 'rejected', decided_at: iso() })
    );
    S.review = false;
    render();
    return;
  }
  try {
    const res = await fetch('/api/program/' + version + '/decision', {
      method: 'POST',
      redirect: 'manual',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: decision })
    });
    if (!res.ok) {
      setSync(res.type === 'opaqueredirect' || res.status === 401 ? 'signin' : 'error');
      return;
    }
    S.review = false;
    setMeta('day', null);
    await sync();
  } catch (e) {
    setSync('offline');
  }
}

// ---- actions ----
function act(el) {
  const a = el.dataset.act;
  useAct(a, el);
  if (a.startsWith('say')) {
    sayAct(a, el);
    return;
  }
  if (a.startsWith('shot')) {
    shotAct(a, el);
    return;
  }
  if (a.startsWith('map-')) {
    map.act(a, el);
    render();
    return;
  }
  if (a === 'nav' && map) map.reset();
  const sess = current();
  const day = dayFor(sess);
  const def = day.lifts.find((l) => l.id === (el.dataset.id || S.liftId));
  const date = ymd(new Date());
  if (a.startsWith('t-')) {
    timerAct(a);
    return;
  }
  if (a.startsWith('aim-')) {
    aimAct(a, el);
    return;
  }
  if (a === 'nav') {
    S.view = el.dataset.to === 'today' && sess ? 'workout' : el.dataset.to;
    window.scrollTo(0, 0);
    S.open = null;
    S.past = S.all = S.mealEdit = false;
    S.calNote = S.calError = S.alNote = '';
    if (S.view === 'checkin') {
      calLoad();
      alLoad();
    }
  } else if (a === 'al-on') {
    alOn();
    return;
  } else if (a === 'al-set') {
    alRun('set', () => alPrefs({ [el.dataset.k]: el.getAttribute('aria-checked') !== 'true' }));
    return;
  } else if (a === 'al-test') {
    alRun('test', alTest);
    return;
  } else if (a === 'cal-save') {
    const id = $('#gc-id').value.trim();
    const secret = $('#gc-secret').value.trim();
    if (id && secret) {
      calPost('config', { client_id: id, client_secret: secret }, el);
      return;
    }
    S.calError = 'Both values are needed.';
  } else if (a === 'cal-edit') S.calEdit = true;
  else if (a === 'cal-sync') {
    calPost('sync');
    return;
  } else if (a === 'cal-off') {
    if (confirm('Disconnect Google Calendar? Events already on your calendar stay there.')) calPost('disconnect');
    return;
  } else if (a === 'day') setMeta('day', { id: el.dataset.to, date: date });
  else if (a === 'start') {
    if (!sess)
      save('session', {
        id: uid(),
        program_version: program().version,
        day_id: day.id,
        status: 'in_progress',
        planned_start: null,
        calendar_event_id: null,
        started_at: iso(),
        finished_at: null
      });
    S.view = 'workout';
  } else if (a === 'finish' && sess) {
    const n = all('set_log').filter((x) => x.session_id === sess.id && !x.deleted_at).length;
    if (!n && !confirm('No sets are logged. Discard this workout?')) return;
    const open = dayFor(sess)
      .lifts.map((d) => rowFor(d, sess))
      .reduce((k, r) => k + r.sets.filter((x) => !x).length, 0);
    if (
      n &&
      !confirm(open ? (open === 1 ? '1 set is' : open + ' sets are') + ' not logged. Finish anyway?' : 'Finish this workout?')
    )
      return;
    save('session', Object.assign({}, sess, { status: n ? 'done' : 'skipped', finished_at: iso() }));
    if (n) stampWeek();
    setMeta('rest', null);
    restAlertOff();
    setMeta('day', null);
    S.view = 'today';
    sync();
  } else if (a === 'set' && sess && def) {
    const r = rowFor(def, sess);
    const j = Number(el.dataset.j);
    const key = sess.id + ':' + r.id + ':' + j;
    const cur = S.rows.set_log[key];
    if (!cur || cur.deleted_at) {
      const o = {
        id: key,
        s: sess.id,
        lift: r.id,
        planned: r.planned,
        j: j,
        weight: r.weight,
        target: r.target.reps,
        rest: r.def.rest
      };
      if (r.unit === 's' && r.target.reps > 0) startHold(o, r);
      else {
        logSet(o, r.target.reps, Date.now());
        if (S.meta.rest) cue('rest');
      }
    } else if (cur.reps > 0)
      save(
        'set_log',
        Object.assign({}, cur, { reps: Math.max(0, cur.reps - (r.def.rep_step || (r.def.unit === 's' ? 10 : 1))) })
      );
    else save('set_log', Object.assign({}, cur, { deleted_at: iso() }));
  } else if (a === 'unset' && sess && def) {
    const cur = logged(el.dataset);
    if (!cur) return;
    save('set_log', Object.assign({}, cur, { deleted_at: iso() }));
    // The rest this set started has nothing left to time.
    const rest = S.meta.rest;
    if (rest && Math.abs(rest.end - rest.total * 1000 - Date.parse(cur.logged_at)) < 100) {
      setMeta('rest', null);
      restAlertOff();
    }
  } else if (a === 'effort' && sess && def) {
    const r = rowFor(def, sess);
    save('lift_result', { session_id: sess.id, lift_id: r.id, planned_lift_id: r.planned, effort: el.dataset.e });
  } else if (a === 'lift') {
    S.liftId = el.dataset.id;
    S.view = 'lift';
    window.scrollTo(0, 0);
  } else if (a === 'back') S.view = 'workout';
  else if (a === 'w' && sess && def) {
    const r = rowFor(def, sess);
    setMeta('w|' + sess.id + '|' + r.id, Math.max(0, r.weight + Number(el.dataset.d) * (r.def.step || 5)));
  } else if (a === 'swap' && sess && def)
    setMeta('swap|' + sess.id + '|' + def.id, el.dataset.to === def.id ? null : el.dataset.to);
  else if (a === 'skip') {
    setMeta('rest', null);
    restAlertOff();
  } else if (a === 'plan') {
    // Plans or unplans one day of this week. The week keeps its own list from then on.
    const key = mondayOf(date);
    const w = entry('week:' + key);
    const list = plannedDays(w, stats().now.target, entry('setting:plan_days').days).slice();
    const i = Number(el.dataset.i);
    const at = list.indexOf(i);
    if (at >= 0) list.splice(at, 1);
    else list.push(i);
    putEntry(
      'week:' + key,
      'week',
      key,
      Object.assign({}, w, { plan: list.sort(), low: !!w.low || lowOn(), target: Number(w.target) || weekTarget(), tz: TZ })
    );
  } else if (a === 'low') {
    const on = el.dataset.on === '1';
    putEntry('setting:low_mode', 'setting', null, { value: on, since: on ? date : null });
    if (on) stampWeek();
    else {
      const key = mondayOf(date);
      const w = entry('week:' + key);
      if (w.low) {
        w.low = false;
        putEntry('week:' + key, 'week', key, w);
      }
    }
    setMeta('day', null);
  } else if (a === 'review') S.review = true;
  else if (a === 'approve' || a === 'reject') {
    const p = pending();
    if (p) decide(p.version, a);
    return;
  } else if (a === 'meal' || a === 'eat' || a === 'other' || a === 'uneat' || a === 'unbefore') {
    // The checklist's own date, so a tap always lands on the day that was on screen.
    const on = el.closest('[data-date]').dataset.date;
    const k = el.dataset.m;
    const m = usual().find((x) => x.id === k);
    const key = m ? k : 'x-' + uid().slice(0, 12);
    if (a === 'meal') putFood(on, k, eaten(on).slots[k] || !m ? null : { n: m.f, g: m.g });
    else if (a === 'eat') putFood(on, key, { n: el.dataset.n, g: Number(el.dataset.g) });
    else if (a === 'other') {
      const g = Math.round(parseFloat($('#other-g').value));
      if (!(g >= 0 && g <= 200)) {
        $('#other-g').focus();
        return;
      }
      putFood(on, key, { n: m ? 'Something else' : 'Extra', g: g });
    } else if (a === 'uneat') putFood(on, el.dataset.k, null);
    else {
      const d = entry('day:' + on);
      d.protein_g = 0;
      d.log = [];
      putEntry('day:' + on, 'day', on, d);
    }
    if (m) S.open = null;
  } else if (a === 'open') S.open = S.open === el.dataset.m ? null : el.dataset.m;
  else if (a === 'past') {
    S.past = el.dataset.on === '1';
    S.open = null;
  } else if (a === 'all') S.all = true;
  else if (a === 'meal-edit') S.mealEdit = !S.mealEdit;
  else if (a === 'meal-add')
    saveMeals(usual().concat({ id: 'm' + uid().slice(0, 8), n: 'Snack', f: 'Protein shake', g: 30, at: '14:00' }));
  else if (a === 'meal-del') {
    const m = usual().find((x) => x.id === el.dataset.m);
    if (!m || !confirm('Take ' + m.n + ' off the usual meals?')) return;
    saveMeals(usual().filter((x) => x.id !== m.id));
  } else if (a === 'count') {
    // The total can include counts logged by chat, so the phone's own part may go below zero while the total never does.
    const d = entry('day:' + date);
    const k = el.dataset.k;
    const total = eaten(date)[k];
    d[k] = (d[k] || 0) + Math.max(Number(el.dataset.d), -total);
    putEntry('day:' + date, 'day', date, d);
  } else if (a === 'extra') {
    const d = entry('day:' + date);
    const list = (d.acts || []).slice();
    const i = list.indexOf(el.dataset.k);
    if (i >= 0) list.splice(i, 1);
    else list.push(el.dataset.k);
    d.acts = list;
    putEntry('day:' + date, 'day', date, d);
  } else if (a === 'photos') {
    const c = entry('checkin:' + date);
    c.photos = !c.photos;
    putEntry('checkin:' + date, 'checkin', date, c);
  }
  render();
  wake();
}
// ---- hold a set's circle to clear it ----
const HOLD_MS = 500;
let hold = null;
let held = false; // the finger is still down, or just lifted, after a hold: its click must not count
function logged(d) {
  const sess = current();
  const def = sess && dayFor(sess).lifts.find((x) => x.id === d.id);
  const s = def ? rowFor(def, sess).sets[Number(d.j)] : null;
  return s || null;
}
function drop() {
  if (hold) clearTimeout(hold.timer);
  hold = null;
}
document.addEventListener('pointerdown', (e) => {
  drop();
  held = false;
  const el = e.target.closest ? e.target.closest('.set') : null;
  if (!el || !e.isPrimary || e.button > 0) return;
  // The screen can be redrawn during the hold, so it keeps the set and not the button.
  const d = { act: 'unset', id: el.dataset.id, j: el.dataset.j };
  // On a circle with nothing logged, a slow press stays an ordinary tap.
  if (!logged(d)) return;
  hold = {
    x: e.clientX,
    y: e.clientY,
    timer: setTimeout(() => {
      hold = null;
      held = true;
      act({ dataset: d });
    }, HOLD_MS)
  };
});
document.addEventListener('pointermove', (e) => {
  if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) drop();
});
document.addEventListener('pointerup', () => {
  drop();
  if (held)
    setTimeout(() => {
      held = false;
    }, 400);
});
document.addEventListener('pointercancel', () => {
  drop();
  held = false;
});
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest && e.target.closest('.sets')) e.preventDefault();
});
document.addEventListener('click', (e) => {
  if (held) {
    held = false;
    return;
  }
  audio(true);
  const el = e.target.closest ? e.target.closest('[data-act]') : null;
  if (el && !el.disabled) act(el);
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t && t.dataset && t.dataset.meal) {
    // One field of the usual plan. A value that does not fit goes back to what it was.
    const list = usual().map((m) => Object.assign({}, m));
    const m = list.find((x) => x.id === t.dataset.meal);
    if (!m) return;
    const k = t.dataset.f;
    const v = k === 'g' ? Math.round(parseFloat(t.value)) : t.value.trim();
    if (k === 'g' ? v >= 0 && v <= 200 : k === 'at' ? /^\d\d:\d\d$/.test(v) : v) {
      m[k] = v;
      saveMeals(list);
      $('#meal-sum').textContent = mealSum(list);
    } else t.value = m[k];
    return;
  }
  if (!t || !t.id) return;
  if (t.id === 'al-lead') {
    alRun('set', () => alPrefs({ lead: Number(t.value) }));
    return;
  }
  const num = (v) => {
    const n = parseFloat(v);
    return isFinite(n) && n >= 0 ? n : null;
  };
  const date = ymd(new Date());
  if (t.id === 'note') save('lift', Object.assign({}, liftInfo(t.dataset.id), { setup_note: t.value.trim() || null }));
  else if (t.id === 'ci-waist' || t.id === 'ci-weight') {
    const c = entry('checkin:' + date);
    c[t.id === 'ci-waist' ? 'waist_in' : 'weight_lb'] = num(t.value);
    putEntry('checkin:' + date, 'checkin', date, c);
    render();
  } else if (t.id === 'row-m') {
    const v = Math.round(num(t.value) || 0);
    putEntry('row:' + t.dataset.s, 'row', date, Object.assign(entry('row:' + t.dataset.s), { m: v <= 30000 ? v : 0 }));
    if (v > 30000) t.value = '';
  } else if (t.id === 'photo-note') putEntry('setting:photo_note', 'setting', null, { value: t.value.trim() });
  else if (t.id === 'protein-target') {
    putEntry('setting:protein_target', 'setting', null, { value: num(t.value) || 0 });
    $('#meal-sum').textContent = mealSum(usual());
  } else if (t.id === 'gym-time') {
    if (/^\d\d:\d\d$/.test(t.value)) putEntry('setting:gym_time', 'setting', null, { value: t.value });
  } else if (t.id === 'gym-time-weekend') {
    if (/^\d\d:\d\d$/.test(t.value)) putEntry('setting:gym_time_weekend', 'setting', null, { value: t.value });
  } else if (t.id === 'goal-weight') {
    const g = entry('setting:weight_goal');
    const v = num(t.value);
    if (v) {
      g.target = v;
      putEntry('setting:weight_goal', 'setting', null, g);
      render();
    }
  } else if (t.id === 'week-target') {
    putEntry('setting:week_target', 'setting', null, {
      value: Math.min(7, Math.max(1, Math.round(num(t.value) || WEEK_TARGET)))
    });
    render();
  }
});
// Coming back after half an hour counts as opening the app again. Before that, the screen stays where it was left.
let left = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') {
    left = Date.now();
    return;
  }
  if (left && Date.now() - left > 30 * 60000 && !typing()) {
    S.view = home();
    S.open = null;
    S.past = S.all = S.mealEdit = false;
    window.scrollTo(0, 0);
    render();
  }
  left = 0;
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    audio();
    wake();
    tick();
    sync();
    clearAlerts();
  }
});
window.addEventListener('online', sync);
// iPhones only show a button's pressed style when the page listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });
// Ten times a second while a timer runs, so the ticks are even.
let beat = 0;
setInterval(() => {
  if (S.meta.hold || S.meta.rest || face.on || ++beat % 5 === 0) tick();
}, 100);

// The demo's log is worked out from the day it was opened. Only what the guest changes is stored, and a new day starts fresh.
async function seedDemo(sample) {
  // A new version starts over too, so a visit from before it can't bring an older sample along.
  if (!S.meta.seeded || S.meta.seededBy !== VERSION || ymd(new Date(S.meta.seeded)) !== ymd(new Date())) {
    try {
      const d = await idb();
      await new Promise((res) => {
        const tx = d.transaction(['rows', 'meta'], 'readwrite');
        tx.objectStore('rows').clear();
        tx.objectStore('meta').clear();
        tx.oncomplete = tx.onerror = tx.onabort = res;
      });
    } catch (e) {
      /* memory only */
    }
    S.meta = {};
    S.rows = {};
    setMeta('seeded', Date.now());
    setMeta('seededBy', VERSION);
  }
  const base = sample(S.meta.seeded);
  Object.keys(base).forEach((t) => {
    S.rows[t] = Object.assign(base[t], S.rows[t]);
  });
}
async function startDemo() {
  const d = await import('./demo.js');
  await seedDemo(d.sample);
  demo = d.front(S, {
    go(to) {
      S.view = to === 'today' && current() ? 'workout' : to;
      S.open = null;
      S.past = S.all = S.mealEdit = false;
      window.scrollTo(0, 0);
      render();
      wake();
    },
    // The rower's numbers from the opening land where the camera button would put them: the first exercise of today's workout.
    row(v) {
      const day = dayFor(current());
      if (!current())
        save('session', {
          id: uid(),
          program_version: program().version,
          day_id: day.id,
          status: 'in_progress',
          planned_start: null,
          calendar_event_id: null,
          started_at: new Date(Date.now() - v.t * 1000).toISOString(),
          finished_at: null
        });
      const sess = current();
      const def = dayFor(sess).lifts.find((l) => l.id === 'rower');
      if (!def) return;
      const r = rowFor(def, sess);
      if (!r.sets[0]) {
        logSet(
          {
            id: sess.id + ':' + r.id + ':0',
            s: sess.id,
            lift: r.id,
            planned: r.planned,
            j: 0,
            weight: r.weight,
            target: r.target.reps,
            rest: 0
          },
          Math.floor(v.t / 60),
          Date.now()
        );
      }
      putEntry('row:' + sess.id, 'row', ymd(new Date()), Object.assign({ m: 0 }, v));
      S.view = 'workout';
      render();
    },
    async reset() {
      S.meta.seeded = null;
      await seedDemo(d.sample);
      S.view = 'today';
      S.open = null;
      S.past = S.all = S.mealEdit = S.review = false;
      demo.drawn(true);
      window.scrollTo(0, 0);
      render();
    }
  });
}
// Loaded beside the app, not before it: without it only the Progress screen is missing.
function loadMap() {
  import('./map.js')
    .then((m) => {
      map = m;
      if (S.view === 'progress') render();
    })
    .catch(() => {
      setTimeout(loadMap, 15000);
    });
}
// The chat is handed only what it uses. note() saves a message as a note without closing the panel; clear() empties the box and keeps its place.
function loadTalk() {
  import('./talk.js')
    .then((m) => {
      talk = m.start({
        $,
        esc,
        uid,
        S,
        TZ,
        dayLabel,
        setMeta,
        sync,
        usePart,
        note(text, at, id) {
          putEntry('feedback:' + id, 'feedback', ymd(new Date()), { text: text, at: at, sent: iso(), tz: TZ });
          usePart('note_sent');
        },
        clear() {
          $('#say-text').value = '';
          setMeta('draft', { text: '', at: where() });
          $('#say-long').hidden = true;
          const c = $('#say .aimcare');
          if (c) c.hidden = true;
        },
        type(text) {
          const t = $('#say-text');
          if (t && !t.value.trim()) {
            t.value = text;
            setMeta('draft', Object.assign({}, S.meta.draft, { text: text }));
          }
        },
        changed() {
          if (S.view === 'goals' && !typing()) redraw();
        },
        go(view) {
          sayClose();
          S.view = view;
          if (view === 'today') S.review = true;
          window.scrollTo(0, 0);
          render();
        }
      });
    })
    .catch(() => {
      setTimeout(loadTalk, 15000);
    });
}
async function boot() {
  loadMap();
  if (!DEMO) loadTalk();
  try {
    (await idbAll('meta')).forEach((kv) => {
      S.meta[kv[0]] = kv[1];
    });
    (await idbAll('rows')).forEach((kv) => {
      const t = String(kv[0]).split('|')[0];
      if (S.rows[t]) S.rows[t][PK[t](kv[1])] = kv[1];
    });
  } catch (e) {
    /* first run, or storage is unavailable */
  }
  if (DEMO) await startDemo();
  S.view = home();
  if (S.meta.draft && S.meta.draft.text.trim()) document.documentElement.classList.add('draft');
  render();
  wake();
  if (DEMO) return;
  sync();
  calLoad();
  alLoad();
  clearAlerts();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
boot();
