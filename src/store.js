// Database helpers shared by the API and the Claude connector.
import { SEED } from './seed.js';
// entry holds the small dated records: kind checkin (weekly), day (extra activity), setting, feedback (a note to Claude, written by the app) and fbstatus (Claude's mark on it, written by the connector).
export const TABLES = {
  session: {
    pk: ['id'],
    cols: [
      'id',
      'program_version',
      'day_id',
      'status',
      'planned_start',
      'calendar_event_id',
      'started_at',
      'finished_at',
      'updated_at'
    ]
  },
  lift_result: { pk: ['session_id', 'lift_id'], cols: ['session_id', 'lift_id', 'planned_lift_id', 'effort', 'updated_at'] },
  set_log: {
    pk: ['id'],
    cols: [
      'id',
      'session_id',
      'lift_id',
      'set_index',
      'weight_lb',
      'target_reps',
      'reps',
      'logged_at',
      'deleted_at',
      'updated_at'
    ]
  },
  entry: { pk: ['id'], cols: ['id', 'kind', 'date', 'data', 'deleted_at', 'updated_at'] },
  lift: { pk: ['id'], cols: ['id', 'name', 'equipment', 'setup_note', 'updated_at'], noteOnly: true },
  program: {
    pk: ['version'],
    cols: ['version', 'status', 'body', 'proposed_by', 'rationale', 'created_at', 'decided_at', 'updated_at'],
    readOnly: true
  }
};
// Every write bumps the counter and stamps its rows inside one batch, so a reader never sees a gap.
export const BUMP = "UPDATE server_state SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'seq'";
export const SEQ = "(SELECT CAST(value AS INTEGER) FROM server_state WHERE key = 'seq')";
// The rows of entry that belong to this app. The table can hold kinds and settings of another app on the same database: a phone may still
// send such a row and it is saved, but this app doesn't read or hand them out, and never deletes them. A new kind or setting goes in here first.
const KINDS = ['checkin', 'day', 'week', 'setting', 'aim', 'aimlog', 'feedback', 'fbstatus', 'row'];
const SETTINGS = [
  'photo_note',
  'weight_goal',
  'low_mode',
  'week_target',
  'gym_time',
  'gym_time_weekend',
  'plan_days',
  'demos',
  'daily',
  'holds',
  'muscles'
];
export function ours(e) {
  return KINDS.includes(e.kind) && (e.kind !== 'setting' || SETTINGS.includes(String(e.id).slice(8)));
}
export function nowIso() {
  return new Date().toISOString();
}
// Adds the starting plan, the proposed next plan and the exercise names. Runs once for each SEED.rev.
export async function ensureSeed(env) {
  const cur = await env.DB.prepare("SELECT value FROM server_state WHERE key = 'seed_rev'").first();
  if (cur && Number(cur.value) >= SEED.rev) return;
  const stmts = [env.DB.prepare(BUMP)];
  for (const p of [SEED.program, SEED.proposal]) {
    // A seeded plan is skipped when that version, or a later one, is already stored.
    stmts.push(
      env.DB.prepare(
        'INSERT OR IGNORE INTO program (version, status, body, proposed_by, rationale, created_at, decided_at, updated_at, server_seq) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ' +
          SEQ +
          ' WHERE NOT EXISTS (SELECT 1 FROM program WHERE version >= ?1)'
      ).bind(p.version, p.status, JSON.stringify(p.body), p.proposed_by, p.rationale, p.created_at, p.decided_at, p.updated_at)
    );
  }
  for (const l of SEED.lifts)
    stmts.push(
      env.DB.prepare(
        'INSERT OR IGNORE INTO lift (id, name, equipment, setup_note, updated_at, server_seq) VALUES (?1, ?2, ?3, NULL, ?4, ' +
          SEQ +
          ')'
      ).bind(l[0], l[1], l[2], SEED.program.updated_at)
    );
  stmts.push(env.DB.prepare("INSERT OR REPLACE INTO server_state (key, value) VALUES ('seed_rev', ?1)").bind(String(SEED.rev)));
  await env.DB.batch(stmts);
}
export async function loadData(env) {
  const all = await Promise.all(
    ['session', 'set_log', 'lift_result', 'lift', 'program', 'entry'].map((t) => env.DB.prepare('SELECT * FROM ' + t).all())
  );
  return {
    sessions: all[0].results,
    sets: all[1].results,
    results: all[2].results,
    lifts: all[3].results,
    programs: all[4].results,
    entries: all[5].results.filter(ours)
  };
}
export function activeProgram(programs) {
  return programs.filter((p) => p.status === 'active').sort((a, b) => b.version - a.version)[0] || null;
}
export function pendingProgram(programs) {
  return programs.filter((p) => p.status === 'pending').sort((a, b) => b.version - a.version)[0] || null;
}
