// The gaps between sets, on made-up workouts, through the connector.
import { start } from './support/app.mjs';
import assert from 'assert';
let n = 0;
const ok = (m) => console.log('ok', ++n, m);
const T = '2026-12-31T04:00:00Z';
const c = await start(T);
const DB = c.db;
const pr = (await DB.prepare("select version,body from program where status='active'").all()).results[0];
const day = JSON.parse(pr.body).days[0];
const L = Object.fromEntries(day.lifts.map((l) => [l.id, l]));
const A = day.lifts.find((l) => l.pair),
  B = L[A.pair];
const X = day.lifts.filter((l) => !l.pair && l.rest > 0);
const [P, Q] = X;
console.log('lifts', P.id, P.rest, Q.id, Q.rest, 'pair', A.id, A.rest, B.id, B.rest);
let seq = 1000;
const T0 = Date.parse('2026-12-30T01:00:00Z');
async function workout(id, d, rows, swap = {}) {
  const t0 = T0 + d * 86400000;
  await DB.prepare(
    "insert into session (id,program_version,status,started_at,finished_at,updated_at,server_seq,day_id) values (?,?,'done',?,?,?,?,?)"
  )
    .bind(id, pr.version, new Date(t0).toISOString(), new Date(t0 + 4e6).toISOString(), new Date(t0).toISOString(), seq++, day.id)
    .run();
  const seen = {};
  for (const [lift, j, s, del] of rows) {
    if (!seen[lift]) {
      seen[lift] = 1;
      await DB.prepare('insert into lift_result values (?,?,?,?,?,?)')
        .bind(id, lift, swap[lift] || lift, null, new Date(t0).toISOString(), seq++)
        .run();
    }
    await DB.prepare('insert into set_log values (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(
        `${id}:${lift}:${j}`,
        id,
        lift,
        j,
        10,
        10,
        lift === B.id ? 30 : 10,
        new Date(t0 + s * 1000).toISOString(),
        del ? new Date(t0).toISOString() : null,
        new Date(t0).toISOString(),
        seq++
      )
      .run();
  }
}
const get = async (a = {}) => Object.fromEntries((await c.tool('get_set_times', a)).lifts.map((l) => [l.lift_id, l]));
// straight sets, another lift between, a batch, a very long gap
await workout('w1', 0, [
  [P.id, 0, 100],
  [P.id, 1, 250],
  [P.id, 2, 430],
  [Q.id, 0, 700],
  [Q.id, 1, 1500]
]);
let g = await get();
assert.deepEqual(
  g[P.id].compared.map((x) => x.between_sets_s),
  [150, 180]
);
assert.equal(g[P.id].latest_planned_rest_s, P.rest);
assert.equal(g[P.id].typical_between_sets_s, 165);
assert.equal(g[P.id].typical_over_plan_s, 165 - P.rest);
assert.deepEqual(g[P.id].left_out, { change_of_exercise: 1 });
assert.deepEqual(g[Q.id].left_out, { long_break: 1 });
ok('straight sets are compared; changing exercise and a long break are not');
// another exercise tapped two seconds before the second leg press set
await workout('w2', 1, [
  [P.id, 0, 100],
  [Q.id, 0, 298],
  [P.id, 1, 300],
  [P.id, 2, 460]
]);
g = await get({ since: '2026-12-30', lift_id: P.id });
assert.deepEqual(Object.keys(g), [P.id]);
assert.deepEqual(
  g[P.id].compared.map((x) => [x.after_set, x.between_sets_s]),
  [[2, 160]]
);
assert.equal(g[P.id].left_out.logged_together, 1);
ok('a set tapped 2 s before the next one spoils only the gaps around it');
// three raises, then the planks; and a pair done in turns
await workout('w3', 2, [
  [A.id, 0, 100],
  [A.id, 1, 190],
  [A.id, 2, 280],
  [B.id, 0, 400],
  [B.id, 1, 520]
]);
g = await get({ since: '2026-12-31' });
assert(!g[A.id].compared.length && !g[B.id].compared.length);
assert.equal(g[A.id].left_out.pair_not_alternated, 3);
assert.equal(g[B.id].left_out.pair_not_alternated, 1);
assert.equal(g[A.id].typical_between_sets_s, undefined);
ok('a superset done one lift after the other is never held against its switch time');
await workout('w4', 3, [
  [A.id, 0, 100],
  [B.id, 0, 165],
  [A.id, 1, 290],
  [B.id, 1, 350]
]);
g = await get({ since: '2027-01-01' });
assert.deepEqual(
  g[A.id].compared.map((x) => [x.between_sets_s, x.planned_rest_s]),
  [
    [65, A.rest],
    [60, A.rest]
  ]
);
assert(g[A.id].compared[0].then);
assert.equal(g[A.id].compared[0].of_which_next_set_s, 30);
assert.deepEqual(
  g[B.id].compared.map((x) => [x.between_sets_s, x.planned_rest_s]),
  [[125, B.rest]]
);
ok('done in turns, each side is compared with its own planned time, and a timed hold is named');
// cleared and logged again, a missing set, a swap
await workout('w5', 4, [
  [P.id, 1, 250],
  [P.id, 2, 430],
  [P.id, 0, 600]
]);
g = await get({ since: '2027-01-02' });
assert.deepEqual(
  g[P.id].compared.map((x) => x.between_sets_s),
  [180]
);
assert.deepEqual(g[P.id].left_out, { cleared_and_logged_again: 1 });
await workout('w6', 5, [
  [P.id, 0, 100],
  [P.id, 1, 250, 1],
  [P.id, 2, 430]
]);
g = await get({ since: '2027-01-03' });
assert.deepEqual(g[P.id].left_out, { set_missing_between: 1 });
await DB.prepare("insert into use_log values ('u1',1,'undo','workout','hold',?,3,'w7',null,1,10)").bind(P.id).run();
await workout('w7', 6, [
  [P.id, 0, 100],
  [P.id, 1, 250],
  [P.id, 2, 500]
]);
g = await get({ since: '2027-01-04' });
assert.deepEqual(
  g[P.id].compared.map((x) => x.between_sets_s),
  [150]
);
assert.deepEqual(g[P.id].left_out, { cleared_and_logged_again: 1 });
ok('sets logged again are left out, also a last one, which only the use log can tell');
const alt = P.alts[0];
await workout(
  'w8',
  7,
  [
    [alt, 0, 100],
    [alt, 1, 240]
  ],
  { [alt]: P.id }
);
g = await get({ since: '2027-01-05' });
assert.deepEqual(
  g[alt].compared.map((x) => [x.between_sets_s, x.planned_rest_s]),
  [[140, P.rest]]
);
ok('a swapped exercise uses the planned one’s rest');
const l = await c.tool('list_sessions', { limit: 1 });
assert.match(l.sessions[0].lifts[0].sets[0].logged_at, /^2027-01-06T01:01:40/);
assert((await c.tool('get_set_times', { since: 'x' })).error);
assert.equal((await c.tool('get_set_times', { since: '2028-01-01' })).lifts.length, 0);
ok('list_sessions gives each set’s time');
await c.mf.dispose();
