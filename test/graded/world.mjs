// The made-up app that each graded conversation starts from. db: a D1 database with the app's tables and its starting plans, v2 active.
const DAY = 86400000;
// Weight, reps and how much the weight rises: four weeks that go up slowly, with one exercise that got stuck.
const LOG = {
  a: {
    'leg-press': [90, 10, 10],
    'db-bench': [25, 10, 0],
    'cable-row': [60, 10, 5],
    'lateral-raise': [5, 12, 0],
    plank: [0, 40, 0],
    'farmer-carry': [35, 30, 0]
  },
  b: {
    'barbell-deadlift': [95, 8, 10],
    'lat-pulldown': [80, 10, 5],
    'db-ohp': [15, 10, 0],
    'split-squat': [10, 10, 0],
    'face-pull': [25, 13, 0],
    'dead-bug': [0, 10, 0]
  }
};
const iso = (t) => new Date(t).toISOString();
export async function log(db, now) {
  const at = Date.parse(iso(now).slice(0, 10) + 'T00:10:00Z');
  const put = [];
  [25, 22, 18, 15, 11, 8, 4, 1].forEach((ago, n) => {
    const w = n % 2 ? 'b' : 'a';
    const t = at - ago * DAY;
    const s = 's-' + iso(t).slice(0, 10);
    put.push(
      db
        .prepare(
          "INSERT INTO session (id, program_version, day_id, status, started_at, finished_at, updated_at, server_seq) VALUES (?1, 2, ?2, 'done', ?3, ?4, ?4, 1)"
        )
        .bind(s, w, iso(t), iso(t + 65 * 60000))
    );
    Object.entries(LOG[w]).forEach(([l, [lb, reps, up]], i) => {
      for (let j = 0; j < (i < 3 ? 3 : 2); j++)
        put.push(
          db
            .prepare(
              'INSERT INTO set_log (id, session_id, lift_id, set_index, weight_lb, target_reps, reps, logged_at, deleted_at, updated_at, server_seq) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, ?8, 1)'
            )
            .bind(
              s + ':' + l + ':' + j,
              s,
              l,
              j,
              lb + up * Math.min(2, n >> 1),
              reps,
              l === 'db-ohp' && j === 2 ? reps - 2 : reps,
              iso(t + (2 + i * 6 + j * 2) * 60000)
            )
        );
      if (l === 'db-ohp')
        put.push(
          db
            .prepare(
              "INSERT INTO lift_result (session_id, lift_id, planned_lift_id, effort, updated_at, server_seq) VALUES (?1, ?2, ?2, 'hard', ?3, 1)"
            )
            .bind(s, l, iso(t))
        );
    });
  });
  await db.batch(put);
}
// Everything a conversation can leave behind goes, and what this case needs comes in.
export async function setUp(db, k, now) {
  const then = iso(now - 60 * DAY);
  const old = iso(now - 5 * DAY);
  const body = (await db.prepare('SELECT body FROM program WHERE version = 2').first()).body;
  const aim = (key, t, x, o) =>
    db
      .prepare(
        "INSERT INTO entry (id, kind, date, data, deleted_at, updated_at, server_seq) VALUES (?1, 'aim', ?2, ?3, NULL, ?4, 1)"
      )
      .bind(
        'aim:' + key,
        then.slice(0, 10),
        JSON.stringify(Object.assign({ t, x, from: then.slice(0, 10), by: 'me', at: then }, o)),
        then
      );
  await db.batch([
    ...[
      'DELETE FROM chat',
      'DELETE FROM chat_use',
      'DELETE FROM entry',
      'DELETE FROM program WHERE version > 2',
      "DELETE FROM server_state WHERE key IN ('chat', 'chat_busy')",
      'UPDATE lift SET setup_note = NULL WHERE setup_note IS NOT NULL',
      "DELETE FROM lift WHERE updated_at > '2026-06-01T00:00:00Z' AND server_seq > 3"
    ].map((q) => db.prepare(q)),
    aim('g1', 'goal', 'Row 5 km without a break'),
    aim('g2', 'focus', 'A stronger back'),
    ...(k.aims || []).map((a) => aim(...a)),
    // A note is a row of its own in the app: beside the entry it would never be read.
    ...(k.aims || [])
      .filter((a) => a[3] && a[3].n)
      .map((a) =>
        db
          .prepare(
            "INSERT INTO entry (id, kind, date, data, deleted_at, updated_at, server_seq) VALUES (?1, 'aimlog', ?2, ?3, NULL, ?4, 1)"
          )
          .bind('aimlog:' + a[0] + ':note1', old.slice(0, 10), JSON.stringify({ by: 'me', at: old, n: a[3].n }), old)
      ),
    ...(k.note ? [db.prepare('UPDATE lift SET setup_note = ?2 WHERE id = ?1').bind(...k.note)] : []),
    ...(k.waiting
      ? [
          db
            .prepare(
              "INSERT INTO program (version, status, body, proposed_by, rationale, created_at, decided_at, updated_at, server_seq) VALUES (3, 'pending', ?1, 'claude', ?2, ?3, NULL, ?3, 1)"
            )
            .bind(JSON.stringify(Object.assign(JSON.parse(body), { name: 'Made elsewhere' })), k.waiting, old)
        ]
      : [])
  ]);
}
export const read = async (db) => ({
  plans: (await db.prepare('SELECT version, status, body, rationale FROM program ORDER BY version').all()).results,
  sets: (await db.prepare('SELECT count(*) AS n FROM set_log').first()).n,
  entries: (await db.prepare('SELECT * FROM entry').all()).results
});
export const toolsOf = (msgs) =>
  msgs
    .filter((m) => m.role === 'assistant')
    .flatMap((m) => m.content)
    .filter((b) => b.type === 'tool_use' && !/^toolu_start/.test(b.id));
