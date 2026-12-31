// Made-up workouts for npm start: weights and reps follow the app's own rules, times follow the planned rests. Same numbers every run.
import { targetFor, history, lastDone, nextDay, daysOf, bodyOf, lowDay } from '../../src/rules.js';
function dice(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// program: a row of table program. n sessions, three a week, the last one the day before end (UTC date).
export function log(program, n, end, opt = {}) {
  const roll = dice(opt.seed || 7),
    body = bodyOf(program),
    data = { sessions: [], sets: [], results: [] },
    rows = [],
    days = [];
  for (let d = new Date(end + 'T00:00:00Z').getTime() - 86400000; days.length < n; d -= 86400000)
    if ([1, 3, 5].includes(new Date(d).getUTCDay())) days.unshift(d);
  let k = 0;
  for (const d of days) {
    k++;
    let at = d + 18.5 * 3600000;
    const id = 'made-' + k,
      low = opt.low && k % 13 === 0,
      day = low ? lowDay(body) : nextDay(program, data);
    const s = {
      id,
      program_version: program.version,
      day_id: low ? 'low' : day.id,
      status: 'done',
      planned_start: null,
      calendar_event_id: null,
      started_at: new Date(at).toISOString(),
      finished_at: null,
      updated_at: new Date(at).toISOString()
    };
    at += 300000;
    const put = (l, j, t, miss, batch) => {
      at += batch ? 2000 : (35 + roll() * 20 + (j ? l.rest : 40) * (0.95 + roll() * 0.5)) * 1000;
      const iso = new Date(at).toISOString();
      const x = {
        id: id + ':' + l.id + ':' + j,
        session_id: id,
        lift_id: l.id,
        set_index: j,
        weight_lb: t.weight,
        target_reps: t.reps,
        reps: miss && j === l.sets - 1 ? Math.max(1, t.reps - (l.unit === 's' ? 10 : 2)) : t.reps,
        logged_at: iso,
        deleted_at: null,
        updated_at: iso
      };
      data.sets.push(x);
      rows.push({ table: 'set_log', row: x });
    };
    const done = new Set();
    for (const l of day.lifts) {
      if (done.has(l.id)) continue;
      const pair = l.pair && day.lifts.find((x) => x.id === l.pair);
      const list = pair ? [l, pair] : [l];
      list.forEach((x) => done.add(x.id));
      const ts = list.map((x) => targetFor(x, history(x.id, data), body.rules, lastDone(data), at));
      const miss = list.map(() => roll() < (k > 12 ? 0.3 : 0.06) && !low);
      for (let j = 0; j < Math.max(...list.map((x) => x.sets)); j++)
        list.forEach((x, i) => {
          if (j < x.sets) put(x, j, ts[i], miss[i], opt.batch === k);
        });
      list.forEach((x, i) => {
        const r = {
          session_id: id,
          lift_id: x.id,
          planned_lift_id: x.id,
          effort: miss[i] ? 'hard' : ['easy', 'right', 'right', 'right', 'hard'][Math.floor(roll() * 5)],
          updated_at: new Date(at).toISOString()
        };
        data.results.push(r);
        rows.push({ table: 'lift_result', row: r });
      });
      if (l.id === 'rower' && opt.metres && k > opt.metres) {
        rows.push({
          table: 'entry',
          row: {
            id: 'row:' + id,
            kind: 'row',
            date: new Date(d).toISOString().slice(0, 10),
            data: JSON.stringify({ m: Math.round(ts[0].reps * (195 + k * 0.35 + roll() * 6)) }),
            deleted_at: null,
            updated_at: new Date(at).toISOString()
          }
        });
      }
    }
    s.finished_at = new Date(at + (k % 4 === 0 ? 3 * 3600000 : 60000)).toISOString();
    data.sessions.push(s);
    rows.push({ table: 'session', row: s });
  }
  return { rows, data };
}
export async function fill(c, n, end, opt) {
  const p = await c.db.prepare("SELECT * FROM program WHERE status='active'").first();
  const x = log(p, n, end, opt);
  for (let i = 0; i < x.rows.length; i += 400) await c.sync(x.rows.slice(i, i + 400), 1e9);
  return x;
}
