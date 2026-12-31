// The Progress screen: how sets, trends and rests are counted.
import assert from 'assert';
import fs from 'fs';
import * as M from '../src/map.js';
let n = 0;
const ok = (m) => console.log('ok', ++n, m);
const css = fs
  .readFileSync(new URL('../src/map.js', import.meta.url), 'utf8')
  .split('const CSS = `')[1]
  .split('`;')[0];
for (const s of css.replace(/@media[^{]*\{/, '').matchAll(/(?:^|\})\s*([^{}]+)\{/g))
  for (const y of s[1].split(',')) assert(/^\s*\.map( |$)/.test(y), 'rule outside the screen: ' + y);
ok('its styles stay on its own screen');
const lifts = { bench: 'dumbbell', odd: 'machine', plank: 'bodyweight' };
const body = {
  days: [
    {
      id: 'a',
      name: 'Workout A',
      lifts: [
        { id: 'db-bench', sets: 3, reps: 10, rest: 90, step: 5, start: 15 },
        { id: 'lateral-raise', pair: 'plank', sets: 2, reps: 10, rest: 20, step: 5, start: 5 },
        { id: 'plank', pair: 'lateral-raise', unit: 's', sets: 2, reps: 30, rest: 60, start: 0, step: 0, alts: ['side-plank'] },
        { id: 'new-thing', sets: 1, reps: 10, rest: 60, start: 5, step: 5 }
      ]
    }
  ],
  library: {}
};
const eq = { 'db-bench': 'dumbbell', 'lateral-raise': 'dumbbell' };
const mk = (list, extra = {}) => ({
  sessions: list.map((s, i) => ({
    id: 's' + i,
    program_version: 1,
    day_id: s.low ? 'low' : 'a',
    status: s.status || 'done',
    started_at: s.d + 'T18:00:00Z',
    finished_at: s.d + 'T22:00:00Z'
  })),
  sets: list.flatMap((s, i) =>
    s.sets.map((x, j) => ({
      id: 's' + i + ':' + x[0] + ':' + x[1],
      session_id: 's' + i,
      lift_id: x[0],
      set_index: x[1],
      weight_lb: x[2],
      reps: x[3],
      target_reps: x[5] || x[3],
      logged_at: new Date(Date.parse(s.d + 'T18:05:00Z') + (x[4] ?? j * 120) * 1000).toISOString(),
      deleted_at: x[6] || null
    }))
  ),
  results: list.flatMap((s, i) =>
    Object.entries(s.e || {}).map(([k, v]) => ({ session_id: 's' + i, lift_id: k, planned_lift_id: k, effort: v }))
  ),
  programs: [{ version: 1, status: 'active', body }],
  info: (id) => ({ id, name: id, equipment: eq[id] || 'bodyweight' }),
  dateOf: (t) => t.slice(0, 10),
  today: '2026-12-31',
  metres: () => 0,
  muscles: null,
  width: 350,
  trends: '',
  rules: '',
  ...extra
});
const bench = (w, r) => [0, 1, 2].map((j) => ['db-bench', j, w, Array.isArray(r) ? r[j] : r, undefined, 10]);
let m = M.model(
  mk([
    {
      d: '2026-12-30',
      sets: [
        ...bench(20, 10),
        ['plank', 0, 0, 30],
        ['plank', 1, 0, 0],
        ['new-thing', 0, 5, 10],
        ['db-bench', 9, 20, 10, undefined, 10, 'x']
      ]
    }
  ])
);
let l = M.load(m, m.sessions);
assert.equal(l.chest, 3);
assert.equal(l.triceps, 1.5);
assert.equal(l.shoulders, 1.5);
assert.equal(l.core, 1);
assert.equal(l.calves, 0);
assert.equal(M.muscles(m, 'new-thing'), null);
ok('full and half sets; a set at 0, a deleted set and an unknown exercise do not count');
m = M.model(
  mk([{ d: '2026-12-30', sets: [['new-thing', 0, 5, 10]] }], { muscles: { 'new-thing': 'calves|core', 'db-bench': '__proto__' } })
);
l = M.load(m, m.sessions);
assert.equal(l.calves, 1);
assert.equal(l.core, 0.5);
ok('setting:muscles adds an exercise');
assert.deepEqual([0, 0.5, 4.5, 5, 9.5, 10].map(M.level), [0, 1, 1, 2, 2, 3]);
for (const [k, v] of Object.entries(M.MUSCLES)) {
  const x = v.split('|');
  assert.equal(x.length, 2, k);
  const a = x.join(' ').trim().split(' ');
  assert(
    a.every((y) => M.NAMES[y]),
    k
  );
  assert.equal(new Set(a).size, a.length, k);
}
const need =
  fs.readFileSync(new URL('../src/seed.js', import.meta.url), 'utf8') +
  fs.readFileSync(new URL('../src/demo.js', import.meta.url), 'utf8');
const known = [...need.matchAll(/\['([a-z-]+)', '[^']+', '(machine|cable|dumbbell|barbell|carry|free|bodyweight)'/g)].map(
  (x) => x[1]
);
assert(known.length > 40);
assert.deepEqual(
  known.filter((k) => !M.MUSCLES[k]),
  []
);
ok('every exercise and swap of the plans and the demo has its muscles (' + known.length + ')');
const T4 = (list, id = 'db-bench') => {
  const x = M.series(M.model(mk(list)), id);
  return M.trend(x);
};
const d = (i) => '2026-12-' + String(10 + i * 2);
assert.equal(T4([0, 1, 2].map((i) => ({ d: d(i), sets: bench(20 + 5 * i, 10) }))), null);
assert.equal(T4([0, 1, 2, 3].map((i) => ({ d: d(i), low: i === 3, sets: bench(20, 10) }))), null);
ok('nothing is claimed before 4 full sessions; a short session is not one of them');
assert.deepEqual(T4([0, 1, 2, 3].map((i) => ({ d: d(i), sets: bench(20, 10), e: { 'db-bench': i < 3 ? 'hard' : 'easy' } }))), {
  since: d(0),
  dir: 1,
  text: 'Easier'
});
assert.equal(T4([0, 1, 2, 3].map((i) => ({ d: d(i), sets: bench(20, 10 + (i > 1 ? i - 1 : 0)) }))).text, '+2 reps');
assert.equal(T4([0, 1, 2, 3].map((i) => ({ d: d(i), sets: bench(i < 3 ? 20 : 25, i < 3 ? 12 : 10) }))).text, '+5 lb');
assert.equal(T4([0, 1, 2, 3].map((i) => ({ d: d(i), sets: bench(20, i ? 10 : [10, 10, 8]) }))).text, 'Every rep');
assert.deepEqual(T4([0, 1, 2, 3].map((i) => ({ d: d(i), sets: bench(20, i < 3 ? 10 : [10, 10, 9]) }))).text, 'Fewer reps');
assert.equal(T4([0, 1, 2, 3].map((i) => ({ d: d(i), sets: bench(20, 10), e: { 'db-bench': i < 3 ? 'easy' : 'hard' } }))).dir, 0);
assert.equal(
  T4([0, 1, 2, 3, 4].map((i) => ({ d: d(i), low: i === 4, sets: bench(i === 4 ? 20 : 20 + 5 * i, 10) }))).text,
  '+15 lb'
);
ok('weight first, then reps, then effort; a short last session does not look like a drop');
const x = M.series(M.model(mk([{ d: '2026-12-30', sets: bench(20, [10, 10, 8]) }])), 'db-bench');
assert.equal(x.text(x.pts[0]), '20 lb each × 10, 10, 8');
m = M.model(
  mk([
    { d: '2026-12-28', sets: bench(20, 10) },
    { d: '2026-12-30', status: 'in_progress', sets: bench(20, 10) }
  ])
);
assert.equal(m.sessions.length, 1);
assert.equal(m.sessions[0].min, 9);
ok('a workout still open waits; the time ends at the last tap, not at Finish');
// Time between sets
const g = (sets) => M.between(M.model(mk([{ d: '2026-12-30', sets }])));
const r = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.map((y) => y.sec)]));
assert.deepEqual(
  r(
    g([
      ['db-bench', 0, 20, 10, 0],
      ['db-bench', 1, 20, 10, 150],
      ['db-bench', 2, 20, 10, 290]
    ])
  ),
  { 'db-bench': [145] }
);
assert.deepEqual(
  r(
    g([
      ['db-bench', 0, 20, 10, 0],
      ['lateral-raise', 0, 5, 10, 100],
      ['db-bench', 1, 20, 10, 200],
      ['db-bench', 2, 20, 10, 205]
    ])
  ),
  {}
);
assert.deepEqual(
  r(
    g([
      ['lateral-raise', 0, 5, 10, 0],
      ['lateral-raise', 1, 5, 10, 90],
      ['plank', 0, 0, 30, 180],
      ['plank', 1, 0, 30, 260]
    ])
  ),
  {}
);
assert.deepEqual(
  r(
    g([
      ['lateral-raise', 0, 5, 10, 0],
      ['plank', 0, 0, 30, 55],
      ['lateral-raise', 1, 5, 10, 160],
      ['plank', 1, 0, 30, 215]
    ])
  ),
  { 'plank>lateral-raise': [105] }
);
ok('gaps: other exercise between, one go and a pair not alternated are left out');
