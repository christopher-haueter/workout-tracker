// Progression rules, shared by the app in the browser and by the Worker. Anyone can read this file, so it holds no personal value:
// plans, meals, foods, gym days and times, demos and goals are in the database, and the defaults here are generic.
export function bodyOf(p) {
  return typeof p.body === 'string' ? JSON.parse(p.body) : p.body;
}
export function perHand(equipment) {
  return equipment === 'dumbbell' || equipment === 'carry';
}
// A plan has either days (alternating workouts) or one lifts list. Both read as a list of days.
export function daysOf(body) {
  if (Array.isArray(body.days) && body.days.length) return body.days;
  return [{ id: 'a', name: body.name || 'Workout', lifts: body.lifts || [] }];
}
export function allLifts(body) {
  const out = [];
  for (const d of daysOf(body))
    for (const l of d.lifts) {
      if (!out.some((x) => x.id === l.id)) out.push(l);
    }
  return out;
}
// ---- low mode: a short session that keeps the habit and the muscle through a rough stretch ----
export const LOW = { id: 'low', name: 'Short session', sets: 2, week_target: 2, minutes: 20 };
export const WEEK_TARGET = 3;
// One leg, one push and one pull lift, in order of preference.
const LOW_PICKS = [
  ['leg-press', 'hack-squat', 'goblet-squat', 'smith-squat', 'split-squat', 'barbell-deadlift'],
  ['db-bench', 'chest-press', 'incline-db-press', 'db-ohp', 'shoulder-press-machine'],
  ['lat-pulldown', 'cable-row', 'neutral-pulldown', 'high-row', 'machine-row', 'db-row']
];
// The short workout is built from the plan's own lifts, two sets each, at the plan's weights.
// A plan can name its own with body.low = { lifts: [ids], sets: n }.
export function lowDay(body) {
  const lifts = allLifts(body);
  const cfg = body.low || {};
  const has = (id) => lifts.some((l) => l.id === id);
  let ids = Array.isArray(cfg.lifts) ? cfg.lifts.filter(has) : [];
  if (!ids.length)
    for (const group of LOW_PICKS) {
      const hit = group.find(has);
      if (hit) ids.push(hit);
    }
  if (!ids.length) ids = lifts.slice(0, 3).map((l) => l.id);
  const sets = cfg.sets > 0 ? cfg.sets : LOW.sets;
  return {
    id: LOW.id,
    name: LOW.name,
    low: true,
    lifts: ids.map((id) => {
      const d = Object.assign(
        {},
        lifts.find((l) => l.id === id),
        { low: true }
      );
      d.sets = Math.min(d.sets, sets);
      delete d.pair;
      return d;
    })
  };
}
export function defFor(body, plannedId, liftId) {
  const base = allLifts(body).find((l) => l.id === plannedId);
  if (!base) return null;
  if (!liftId || liftId === plannedId) return base;
  const lib = (body.library || {})[liftId] || {};
  return Object.assign({}, base, {
    id: liftId,
    start: lib.start === undefined ? base.start : lib.start,
    step: lib.step === undefined ? base.step : lib.step,
    alts: []
  });
}
function when(s) {
  return String(s.finished_at || s.started_at || '');
}
// The workout after the one last finished on this plan version; the first one when there is none.
// Short sessions sit outside the rotation.
export function nextDay(program, data) {
  const days = daysOf(bodyOf(program));
  const done = data.sessions
    .filter((s) => s.status === 'done' && s.program_version === program.version && s.day_id !== LOW.id)
    .sort((a, b) => when(a).localeCompare(when(b)));
  const last = done[done.length - 1];
  const i = last ? days.findIndex((d) => d.id === (last.day_id || days[0].id)) : -1;
  return days[(i + 1) % days.length];
}
export function history(liftId, data) {
  const done = data.sessions.filter((s) => s.status === 'done').sort((a, b) => when(a).localeCompare(when(b)));
  const out = [];
  for (const s of done) {
    const sets = data.sets
      .filter((x) => x.session_id === s.id && x.lift_id === liftId && !x.deleted_at)
      .sort((a, b) => a.set_index - b.set_index);
    if (!sets.length) continue;
    const res = data.results.find((r) => r.session_id === s.id && r.lift_id === liftId);
    const last = sets[sets.length - 1];
    out.push({
      at: when(s),
      weight: last.weight_lb,
      target: last.target_reps,
      reps: last.reps,
      sets: sets.length,
      short: sets.some((x) => x.reps < x.target_reps),
      effort: res ? res.effort : null,
      low: s.day_id === LOW.id
    });
  }
  return out;
}
export function lastDone(data) {
  let ms = 0;
  for (const s of data.sessions) {
    if (s.status === 'done') {
      const t = Date.parse(when(s));
      if (t > ms) ms = t;
    }
  }
  return ms;
}
// def.unit says what reps count: reps (default), s seconds, m metres, min minutes of cardio.
// A lift with start 0 and step 0 has no weight (bodyweight or timed), so only its reps or time move.
export function nextTarget(def, hist, rules, lastDoneMs, nowMs) {
  const r = rules || {};
  const unit = r.round || 5;
  const drop = r.drop === undefined ? 0.1 : r.drop;
  const pct = Math.round(drop * 100) + '% lighter';
  const round = (w) => Math.max(0, Math.round(w / unit) * unit);
  const u = def.unit || 'reps';
  const word = (n) => (u === 'reps' ? (n === 1 ? 'rep' : 'reps') : u);
  const weightless = !def.step && !def.start;
  // A repeated target stays inside the plan's rep range, also when the plan changed since the last session.
  const inRange = (n) => Math.min(Math.max(n, def.reps), Math.max(def.max_reps || 0, def.reps));
  if (!hist.length)
    return {
      weight: def.start,
      reps: def.reps,
      why: weightless ? (u === 'min' || u === 's' ? 'Starting time' : 'Starting reps') : 'Starting weight',
      kind: 'start'
    };
  const last = hist[hist.length - 1];
  const ok = (h) => h.sets >= def.sets && !h.short && h.effort !== 'hard';
  if (last.weight > 0) {
    const gap = lastDoneMs ? (nowMs - lastDoneMs) / 86400000 : 0;
    if (gap > (r.gap_days || 10))
      return {
        weight: round(last.weight * (1 - drop)),
        reps: inRange(last.target),
        why: Math.floor(gap) + ' days off: ' + pct,
        kind: 'down'
      };
    const n = r.stall || 3;
    // Short sessions have fewer sets on purpose, so they never count as misses.
    const tail = hist.filter((h) => !h.low).slice(-n);
    const ref = tail[tail.length - 1];
    if (!last.low && tail.length === n && tail.every((h) => !ok(h) && h.weight === ref.weight && h.target === ref.target))
      return { weight: round(last.weight * (1 - drop)), reps: def.reps, why: 'Missed ' + n + ' times: ' + pct, kind: 'down' };
  }
  if (last.low && !def.low)
    return { weight: last.weight, reps: inRange(last.target), why: 'Same as the short session', kind: 'same' };
  if (!ok(last)) return { weight: last.weight, reps: inRange(last.target), why: 'Repeat', kind: 'same' };
  // A lift rated Easy moves easy_steps steps at once when the plan sets it.
  const steps = last.effort === 'easy' && r.easy_steps > 1 ? r.easy_steps : 1;
  if (def.max_reps > def.reps && last.target < def.max_reps) {
    const more = Math.min((def.rep_step || 1) * steps, def.max_reps - last.target);
    return { weight: last.weight, reps: last.target + more, why: '+' + more + ' ' + word(more) + ' from last', kind: 'up' };
  }
  if (!def.step)
    return { weight: last.weight, reps: last.target, why: 'Holding at ' + last.target + ' ' + word(last.target), kind: 'same' };
  const add = def.step * steps;
  return { weight: last.weight + add, reps: def.reps, why: '+' + add + ' lb from last', kind: 'up' };
}
// In a short session nothing goes up: the aim is to keep what is there. A long gap still lightens the weight.
export function holdTarget(def, hist, rules, lastDoneMs, nowMs) {
  const t = nextTarget(def, hist, rules, lastDoneMs, nowMs);
  if (t.kind !== 'up') return t;
  const last = hist[hist.length - 1];
  return {
    weight: last.weight,
    reps: Math.min(Math.max(last.target, def.reps), Math.max(def.max_reps || 0, def.reps)),
    why: 'Holding',
    kind: 'same'
  };
}
export function targetFor(def, hist, rules, lastDoneMs, nowMs) {
  return (def.low ? holdTarget : nextTarget)(def, hist, rules, lastDoneMs, nowMs);
}
// Targets for one workout: the one named by dayId (low is the short session), or the next one in the rotation.
export function planFor(program, data, nowMs, dayId) {
  const body = bodyOf(program);
  const day = dayId === LOW.id ? lowDay(body) : daysOf(body).find((d) => d.id === dayId) || nextDay(program, data);
  const ld = lastDone(data);
  return day.lifts.map((def) => {
    const hist = history(def.id, data);
    return { def: def, hist: hist, target: targetFor(def, hist, body.rules, ld, nowMs) };
  });
}
// ---- weeks: sessions against the weekly target, and the run of weeks on plan ----
// Dates here are local calendar days written YYYY-MM-DD. A week starts on Monday.
export function addDays(day, n) {
  const p = String(day).split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
}
export function mondayOf(day) {
  const p = String(day).split('-').map(Number);
  return addDays(day, -((new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay() + 6) % 7));
}
// entries are rows of the entry table. dateOf turns a session's time into its local day.
// A week is a low-mode week when low mode was still on at its end (turning it off mid-week clears the mark).
// A week is on plan when its finished sessions reach its target: LOW.week_target in a low-mode week,
// else the target stamped on that week, else the current setting. The week in progress never breaks the run.
export function weekStats(data, entries, today, dateOf) {
  const val = (id) => {
    const e = entries.find((x) => x.id === id && !x.deleted_at);
    if (!e) return {};
    try {
      return JSON.parse(e.data) || {};
    } catch (err) {
      return {};
    }
  };
  const low = val('setting:low_mode');
  const normal = Number(val('setting:week_target').value) || WEEK_TARGET;
  const counts = {};
  for (const s of data.sessions) {
    if (s.status !== 'done') continue;
    const k = mondayOf(dateOf(s.started_at || s.finished_at));
    counts[k] = (counts[k] || 0) + 1;
  }
  const info = (k, isNow) => {
    const w = val('week:' + k);
    const isLow = !!w.low || (isNow && !!low.value);
    const target = isLow ? LOW.week_target : Number(w.target) || normal;
    const done = counts[k] || 0;
    return { week: k, low: isLow, target: target, done: done, on_plan: done >= target };
  };
  const nowKey = mondayOf(today);
  const now = info(nowKey, true);
  let streak = now.on_plan ? 1 : 0;
  for (let k = addDays(nowKey, -7), i = 0; i < 520 && info(k, false).on_plan; k = addDays(k, -7), i++) streak++;
  return { now: now, streak: streak, low_mode: !!low.value, low_since: low.since || null, normal_target: normal };
}
// ---- the week ahead: which days are planned, and which workout falls on each ----
// The usual gym days for a weekly target; 0 is Monday. A week's record can hold its own list in plan,
// and setting:plan_days ({ days: { target: [days] } }) replaces the usual days for a target (usual here).
export const PLAN_DAYS = {
  1: [0],
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 3, 4],
  6: [0, 1, 2, 3, 4, 5],
  7: [0, 1, 2, 3, 4, 5, 6]
};
export function plannedDays(w, target, usual) {
  if (w && Array.isArray(w.plan)) return w.plan.filter((i) => i >= 0 && i <= 6);
  const n = Math.min(7, Math.max(1, Math.round(target) || WEEK_TARGET));
  return usual && Array.isArray(usual[n]) ? usual[n].filter((i) => i >= 0 && i <= 6) : PLAN_DAYS[n];
}
// When a new calendar event starts, on a weekday (Mon to Fri) and at the weekend. setting:gym_time and setting:gym_time_weekend override these.
export const GYM_TIMES = { weekday: '18:00', weekend: '10:00' };
export function gymTimes(weekday, weekend) {
  const ok = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
  return { weekday: ok(weekday) ? weekday : GYM_TIMES.weekday, weekend: ok(weekend) ? weekend : GYM_TIMES.weekend };
}
export function gymTimeOn(date, times) {
  const p = String(date).split('-').map(Number);
  const dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  return dow === 0 || dow === 6 ? times.weekend : times.weekday;
}
// The lift to do after a set of the one named by id, or null when every set is logged. rows: [{ id, pair, sets, done }] in the plan's order.
// Two lifts in a superset take turns, so the one with fewer sets done comes first.
export function nextUp(rows, id) {
  const open = (r) => r && r.done < r.sets;
  const i = rows.findIndex((r) => r.id === id);
  const cur = rows[i];
  const mate = cur && cur.pair ? rows.find((r) => r.id === cur.pair) : null;
  const both = rows.filter((r) => (r === cur || r === mate) && open(r)).sort((a, b) => a.done - b.done);
  return both[0] || rows.slice(i + 1).find(open) || rows.find(open) || null;
}
export function shortName(day) {
  return day.low ? 'Short' : /^Workout ./.test(day.name || '') ? day.name.slice(8) : 'Gym';
}
// This week day by day, plus the next planned session (which may fall next week).
// A planned day from today on, with no session done on it, gets the next workout in the rotation, or the short session in low mode.
export function weekPlan(program, data, entries, today, dateOf) {
  const val = (id) => {
    const e = entries.find((x) => x.id === id && !x.deleted_at);
    if (!e) return {};
    try {
      return JSON.parse(e.data) || {};
    } catch (err) {
      return {};
    }
  };
  const st = weekStats(data, entries, today, dateOf);
  const body = bodyOf(program);
  const days = daysOf(body);
  const done = {};
  for (const s of data.sessions) {
    if (s.status === 'done') done[dateOf(s.started_at || s.finished_at)] = 1;
  }
  let k = Math.max(
    0,
    days.findIndex((d) => d.id === nextDay(program, data).id)
  );
  const nowKey = mondayOf(today);
  const build = (key, isNow) => {
    const w = val('week:' + key);
    const target = isNow ? st.now.target : st.low_mode ? LOW.week_target : st.normal_target;
    const planned = plannedDays(w, target, val('setting:plan_days').days);
    const out = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(key, i);
      const cell = {
        date: date,
        index: i,
        planned: planned.indexOf(i) >= 0,
        done: !!done[date],
        past: date < today,
        today: date === today,
        workout: null
      };
      if (cell.planned && !cell.past && !cell.done) {
        const d = st.low_mode ? lowDay(body) : days[k++ % days.length];
        cell.workout = { id: d.id, name: d.name, short: shortName(d) };
      }
      out.push(cell);
    }
    return out;
  };
  const cells = build(nowKey, true);
  const later = build(addDays(nowKey, 7), false);
  const next = cells.concat(later).find((c) => c.workout) || null;
  return {
    days: cells,
    all: cells.concat(later),
    next: next ? { date: next.date, id: next.workout.id, name: next.workout.name } : null,
    upcoming: cells.filter((c) => c.workout).map((c) => ({ date: c.date, id: c.workout.id, name: c.workout.name }))
  };
}
// ---- body weight: slow loss toward a goal weight ----
// The aim is to lose fat slowly while lifting: about pace lb a week, never faster than max, and not below target.
// The goal weight itself is only in setting:weight_goal, because anyone can read this file.
export const WEIGHT_GOAL = { target: null, pace: 0.5, max: 1 };
// checkins: [{ date: 'YYYY-MM-DD', weight_lb }] in any order. Compares the latest weigh-in with the earliest
// one from the 28 days before it. One week apart is an early read, because water moves the scale by a few pounds.
// rate is pounds lost per week (negative when gaining).
export function weightPace(checkins, goal, today) {
  const g = Object.assign({}, WEIGHT_GOAL, goal || {});
  const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  const list = checkins
    .filter((c) => c && c.date && Number(c.weight_lb) > 0)
    .map((c) => ({ date: c.date, w: Number(c.weight_lb) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const out = { goal: g, state: 'none', latest: null, since: null, weeks: 0, rate: null, early: false, stale: false };
  if (!list.length) return out;
  const last = list[list.length - 1];
  out.latest = { date: last.date, weight_lb: last.w };
  out.stale = !!today && days(last.date, today) > 10;
  const first = list.find((c) => {
    const d = days(c.date, last.date);
    return d >= 6 && d <= 28;
  });
  if (!first) {
    out.state = last.w <= g.target ? 'at_goal' : 'one';
    return out;
  }
  const span = days(first.date, last.date);
  out.since = { date: first.date, weight_lb: first.w };
  out.weeks = Math.round((span / 7) * 10) / 10;
  out.rate = Math.round(((first.w - last.w) / (span / 7)) * 10) / 10;
  out.early = span < 13;
  out.state =
    last.w <= g.target
      ? 'at_goal'
      : out.rate > g.max
        ? 'fast'
        : out.rate >= g.pace / 2
          ? 'on_pace'
          : out.rate > -g.pace / 2
            ? 'flat'
            : 'gaining';
  return out;
}
// ---- eating: a few daily counts in place of calorie counting ----
// One-tap protein amounts for the usual foods, in grams. setting:foods ({ list }) replaces this list.
export const FOODS = [
  { n: 'Protein shake', g: 25 },
  { n: 'Greek yogurt', g: 15 },
  { n: '2 eggs', g: 12 }
];
// A day is on track for protein at 90% of the target, with at most one sweet and two servings of fruit or vegetables.
export const EATING = { protein_share: 0.9, sweets: 1, produce: 2 };
// The usual meals, in the order of the day: n is the meal, f what is usually eaten, g its protein in grams and at the
// usual time (it only decides which meal is next and which one was missed). setting:meals ({ list }) replaces this list.
export const MEALS = [
  { id: 'breakfast', n: 'Breakfast', f: 'Usual breakfast', g: 25, at: '08:00' },
  { id: 'lunch', n: 'Lunch', f: 'Usual lunch', g: 25, at: '12:00' },
  { id: 'dinner', n: 'Dinner', f: 'Usual dinner', g: 25, at: '18:00' }
];
export const MEAL_ID = /^(?!x-|c-)[a-z0-9-]{1,20}$/;
export function mealList(list) {
  const seen = {};
  const ok = (Array.isArray(list) ? list : [])
    .filter((m) => {
      if (
        !m ||
        !MEAL_ID.test(String(m.id)) ||
        seen[m.id] ||
        !m.n ||
        !m.f ||
        !(m.g >= 0 && m.g <= 200) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(m.at))
      )
        return false;
      seen[m.id] = 1;
      return true;
    })
    .slice(0, 8);
  return (ok.length ? ok : MEALS).slice().sort((a, b) => a.at.localeCompare(b.at));
}
// Everything eaten on one day. Each meal and each extra is its own row (id food:<day>:<key>, kind food, data { n, g }), so a
// tick on the phone and food logged by chat never overwrite each other, and one meal can only count once.
// key is a meal id, x-<id> for an extra, or c-<id> for sweets and produce counted by chat ({ sw, pr }).
// The day row still holds sweets, produce and acts, and protein_g and log from before the meals existed.
export function foodDay(entries, date, meals) {
  const parse = (e) => {
    try {
      return JSON.parse(e.data) || {};
    } catch (err) {
      return {};
    }
  };
  const pre = 'food:' + date + ':';
  const dayRow = entries.find((e) => e.id === 'day:' + date && !e.deleted_at);
  const d = dayRow ? parse(dayRow) : {};
  const out = {
    protein_g: d.protein_g || 0,
    before_g: d.protein_g || 0,
    log: Array.isArray(d.log) ? d.log.slice() : [],
    sweets: d.sweets || 0,
    produce: d.produce || 0,
    acts: Array.isArray(d.acts) ? d.acts : [],
    slots: {},
    extras: [],
    any: false
  };
  const rows = entries
    .filter((e) => e.kind === 'food' && !e.deleted_at && String(e.id).startsWith(pre))
    .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)));
  for (const e of rows) {
    const x = parse(e);
    const key = e.id.slice(pre.length);
    out.sweets += Number(x.sw) || 0;
    out.produce += Number(x.pr) || 0;
    if (!x.n) continue;
    const item = { key: key, n: String(x.n), g: Number(x.g) || 0 };
    out.any = true;
    out.protein_g += item.g;
    if (item.g > 0) out.log.push({ n: item.n, g: item.g });
    if (meals.some((m) => m.id === key)) out.slots[key] = item;
    else out.extras.push(item);
  }
  for (const k of ['protein_g', 'sweets', 'produce']) out[k] = Math.max(0, out[k]);
  return out;
}
// Where the day stands at a time of day (HH:MM). A blank meal is missed once the next meal's time has come.
// short is how many grams the day will fall under the on-track line if the rest goes as usual; it is 0 unless a meal was missed or low.
export function mealState(meals, day, target, now) {
  const missed = [];
  const low = [];
  let next = null;
  let ahead = 0;
  meals.forEach((m, i) => {
    const x = day.slots[m.id];
    if (x) {
      if (x.g < m.g) low.push(m);
      return;
    }
    if (meals[i + 1] && meals[i + 1].at <= now) {
      missed.push(m);
      return;
    }
    if (!next) next = m;
    ahead += m.g;
  });
  const gap = target > 0 ? Math.ceil(EATING.protein_share * target - day.protein_g - ahead) : 0;
  return {
    next: next,
    missed: missed,
    low: low,
    done: meals.every((m) => day.slots[m.id]),
    short: missed.length || low.length ? Math.max(0, gap) : 0
  };
}
// Easy ways to make up what is short, smallest first: things that need no cooking.
export function catchUp(short, foods) {
  const find = (re, n, g) => foods.find((f) => re.test(f.n)) || { n: n, g: g };
  const shake = find(/shake/i, 'Protein shake', 30);
  const pouch = find(/tuna/i, 'Tuna pouch', 15);
  const yogurt = find(/yogh?urt/i, 'Greek yogurt', 12);
  const tuna = { n: '2 tuna pouches', g: pouch.g * 2 };
  const mix = (a, b) => ({ n: a.n + ' + ' + b.n, g: a.g + b.g });
  const steps = [[yogurt], [shake, tuna], [mix(shake, yogurt), mix(tuna, yogurt)], [mix(shake, tuna)]];
  for (const s of steps) {
    const hit = s.filter((x) => x.g >= short);
    if (hit.length) return { enough: true, picks: hit };
  }
  return { enough: false, picks: [shake, tuna] };
}
export function eatingDay(d, target) {
  const day = d || {};
  return {
    protein: target > 0 ? (day.protein_g || 0) >= EATING.protein_share * target : null,
    sweets: (day.sweets || 0) <= EATING.sweets,
    produce: (day.produce || 0) >= EATING.produce
  };
}
// ---- goals, focus areas and problem areas ----
// Every change is a row of its own and none is ever written over, so the phone and the connector can both add to the history offline.
//   aim:<key>            kind aim     { t: goal | focus | problem, x: text, from: start day or null, by: me | claude, at, h? }
//   aimlog:<key>:<rand>  kind aimlog  { by, at, and one or more of s: state, x: new text, from: start day, h: it hurts, n: note }
//   aimlog:<key>:v-<row> kind aimlog  { by: me, at, yes }  the answer to a row by claude; <row> is base for the entry itself
// A row by claude only counts once it has a yes. Until then it is shown as something to check.
export const AIM_TYPES = ['goal', 'focus', 'problem'];
export const AIM_STATES = ['active', 'easing', 'done'];
export const AIM_MAX = 160;
// Words that sound like pain or an injury: 1, or 2 when they call for help at once. It only picks a line of advice, never a cause.
export function painLevel(text) {
  const s = String(text || '')
    .toLowerCase()
    .replace(/’/g, "'");
  if (
    /chest (pain|tight|pressure)|(pain|tight\w*|pressure) in (my |the )?chest|faint|pass(ed|ing) out|black(ed|ing) out|can'?t breathe|short(ness)? of breath|can'?t (move|feel) (my |the |one )?(left |right |whole )?(arms?|legs?|hands?|foot|feet|face|side|fingers?|toes?|body)\b/.test(
      s
    )
  )
    return 2;
  return /\b(pain|hurt|ach(e|y|ing)|sore|twinge|tweak|sharp|sting|stab|numb|tingl|swell|swollen|injur|strain|sprain|tear\b|tore\b|torn\b|popp|pinch|tender|spasm|cramp|shak|trembl|dizz|giv(es|ing) (out|way))/.test(
    s
  )
    ? 1
    : 0;
}
export function aims(entries) {
  const parse = (e) => {
    try {
      return JSON.parse(e.data) || {};
    } catch (err) {
      return {};
    }
  };
  const logs = {};
  const said = {};
  for (const e of entries) {
    if (e.kind !== 'aimlog' || e.deleted_at) continue;
    const [, key, row] = String(e.id).split(':');
    const d = parse(e);
    if (!row) continue;
    if (row.startsWith('v-')) {
      if (d.by === 'me') said[key + ':' + row.slice(2)] = !!d.yes;
    } else (logs[key] = logs[key] || []).push(Object.assign({}, d, { row: row, date: e.date }));
  }
  const out = [];
  for (const e of entries) {
    if (e.kind !== 'aim' || e.deleted_at) continue;
    const key = String(e.id).split(':')[1];
    const b = parse(e);
    if (AIM_TYPES.indexOf(b.t) < 0 || !b.x) continue;
    const status = (by, row) =>
      by !== 'claude' ? 'mine' : said[key + ':' + row] === undefined ? 'ask' : said[key + ':' + row] ? 'yes' : 'no';
    const it = {
      key: key,
      type: b.t,
      text: String(b.x),
      from: b.from || null,
      state: 'active',
      hurts: b.h,
      status: status(b.by, 'base'),
      added: e.date,
      at: String(b.at || e.updated_at),
      note: '',
      steps: [],
      asks: []
    };
    const rows = (logs[key] || []).sort((x, y) => String(x.at).localeCompare(String(y.at)) || x.row.localeCompare(y.row));
    for (const r of rows) {
      const st = status(r.by, r.row);
      if (st === 'no') continue;
      if (st === 'ask') {
        it.asks.push(r);
        continue;
      }
      const by = r.by === 'claude' ? 'claude' : 'me';
      if (AIM_STATES.indexOf(r.s) >= 0) {
        // Taps on the same day are one decision: the last one stands, and going back to where the day began leaves no trace.
        const last = it.steps.filter((x) => x.s).pop();
        if (last && last.date === r.date) it.steps.splice(it.steps.indexOf(last), 1);
        const prev = it.steps.filter((x) => x.s).pop();
        if ((prev ? prev.s : 'active') !== r.s) it.steps.push({ date: r.date, by: by, s: r.s });
        it.state = r.s;
      }
      if (r.x && r.x !== it.text) {
        it.steps.push({ date: r.date, by: by, was: it.text });
        it.text = String(r.x);
      }
      if (r.from !== undefined) it.from = r.from || null;
      if (typeof r.h === 'boolean') it.hurts = r.h;
      if (r.n) {
        it.steps.push({ date: r.date, by: by, n: String(r.n) });
        it.note = String(r.n);
      }
      if (String(r.at) > it.at) it.at = String(r.at);
    }
    // What was marked by hand wins over what the words sound like, except words that call for help at once.
    const heard = it.type === 'problem' ? Math.max(painLevel(it.text), painLevel(it.note)) : 0;
    it.pain =
      it.type !== 'problem' || it.state === 'done' ? 0 : heard === 2 ? 2 : it.hurts === undefined ? heard : it.hurts ? 1 : 0;
    out.push(it);
  }
  return out.sort((x, y) => String(x.from || x.added).localeCompare(String(y.from || y.added)) || x.key.localeCompare(y.key));
}
// ---- time between sets: shared by the Progress screen and the connector ----
export const TOGETHER = 15; // seconds: sets tapped closer than this were logged in one go
const BREAK = 600; // seconds: longer than this something else was going on
// The gaps between taps in one workout. A gap runs from the tap after one set to the tap after the next, so it holds the next set too.
// It is compared with the plan only when the planned rest was really the one that applied; every other gap is left out, with the reason.
export function gaps(sess, sets, defOf, undone) {
  const list = sets
    .filter((x) => !x.deleted_at)
    .sort((a, b) => String(a.logged_at).localeCompare(String(b.logged_at)) || a.set_index - b.set_index);
  const sec = list.map((x, i) => (i ? Math.round((Date.parse(x.logged_at) - Date.parse(list[i - 1].logged_at)) / 1000) : 0));
  const count = {};
  const out = [];
  list.forEach((c, i) => {
    const p = list[i - 1];
    if (p) {
      const pd = defOf(p.lift_id);
      const cd = defOf(c.lift_id);
      const partner = !!(pd && cd && pd.pair && pd.pair === cd.planned);
      const same = p.lift_id === c.lift_id;
      let why = '';
      if (sec[i] < TOGETHER || (list[i + 1] && sec[i + 1] < TOGETHER)) why = 'logged_together';
      else if (undone.has(p.id) || undone.has(c.id) || (same && c.set_index < p.set_index)) why = 'cleared_and_logged_again';
      else if (!same && !partner) why = 'change_of_exercise';
      else if (same && c.set_index !== p.set_index + 1) why = 'set_missing_between';
      else if (same && pd && pd.pair) why = 'pair_not_alternated';
      // Taking turns means the partner's set count follows: A1 B1 A2 B2, never A1 A2 B1.
      else if (partner && (count[c.lift_id] || 0) + 1 < count[p.lift_id]) why = 'pair_not_alternated';
      else if (sec[i] > BREAK) why = 'long_break';
      else if (!pd || !(pd.rest > 0)) why = 'no_planned_rest';
      out.push({
        lift: p.lift_id,
        set: p.set_index + 1,
        next: c,
        seconds: sec[i],
        planned: pd ? pd.rest : null,
        why: why,
        hold: cd && cd.unit === 's' ? c.reps : null
      });
    }
    count[c.lift_id] = (count[c.lift_id] || 0) + 1;
  });
  return out;
}
