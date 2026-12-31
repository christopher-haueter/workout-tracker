import assert from 'assert';
import fs from 'fs';
const { start } = await import('./support/app.mjs');
const c = await start('2026-12-31T18:00:00Z');
await c.sync([
  {
    table: 'session',
    row: {
      id: 's1',
      program_version: 2,
      day_id: 'a',
      status: 'done',
      started_at: '2026-12-30T01:00:00Z',
      finished_at: '2026-12-30T02:00:00Z',
      updated_at: '2026-12-30T02:00:00.000Z'
    }
  },
  {
    table: 'set_log',
    row: {
      id: 's1:leg-press:0',
      session_id: 's1',
      lift_id: 'leg-press',
      set_index: 0,
      weight_lb: 50,
      target_reps: 10,
      reps: 10,
      logged_at: '2026-12-30T01:05:00Z',
      updated_at: '2026-12-30T01:05:00.000Z'
    }
  }
]);
await c.db.prepare("INSERT INTO cal_event VALUES ('e1','2027-01-02','2027-01-02T11:00:00-06:00','Gym: Workout B')").run();
await c.db.prepare("INSERT INTO server_state VALUES ('gcal_refresh','x')").run();
const snap = async () => {
  const o = {};
  for (const t of ['session', 'set_log', 'lift_result', 'program', 'lift', 'cal_event'])
    o[t] = JSON.stringify((await c.db.prepare('select * from ' + t).all()).results);
  o.e = JSON.stringify((await c.db.prepare("select * from entry where kind not like 'aim%'").all()).results);
  o.g = JSON.stringify((await c.db.prepare("select * from server_state where key like 'gcal%'").all()).results);
  return o;
};
const a = await snap();
const r = await c.tool('suggest_goal', { type: 'goal', text: 'Made up' });
await c.put(
  'aimlog:' + r.id + ':v-base',
  'aimlog',
  '2026-12-31',
  { by: 'me', at: '2026-12-31T18:01:00.000Z', yes: true },
  '2026-12-31T18:01:00.000Z'
);
await c.tool('suggest_goal', { id: r.id, state: 'done' });
await c.tool('get_goals');
assert.deepEqual(await snap(), a);
console.log('ok goals never touch sets, plan, other entries or the calendar link');
await c.mf.dispose();
