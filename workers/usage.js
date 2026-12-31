// gym-demo-usage: keeps one row for each visit to the gym app's guest demo. It has no public address; only the gym app's Worker calls it.
// It holds no name, cookie or IP address, and it is separate from the gym app's database.
import { DurableObject } from 'cloudflare:workers';
const NUMS = ['sec', 'sets', 'done', 'meals', 'plan', 'today', 'workout', 'lift', 'food', 'progress', 'checkin'];
const PER_MINUTE = 12; // writes from one sender
const NEW_PER_DAY = 150; // new visits
const UPDATES = 60; // for each visit
const KEEP = 5000; // rows
export function clean(text) {
  let o = null;
  try {
    o = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!o || typeof o !== 'object' || !/^[0-9a-f]{24}$/.test(String(o.id))) return null;
  const v = {
    id: String(o.id),
    link: /^[a-z0-9-]{1,32}$/.test(String(o.from)) ? String(o.from) : '',
    ref: o.ref === 'sign-in page' || /^[a-z0-9.-]{1,60}$/i.test(String(o.ref)) ? String(o.ref) : ''
  };
  for (const k of NUMS) {
    const n = o[k];
    if (!Number.isInteger(n) || n < 0) return null;
    v[k] = Math.min(n, k === 'sec' ? 14400 : 999);
  }
  return v;
}
export class DemoUsage extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.minute = 0;
    this.seen = new Map();
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS visit (id TEXT PRIMARY KEY, first_at INTEGER NOT NULL, last_at INTEGER NOT NULL, link TEXT NOT NULL, ref TEXT NOT NULL, updates INTEGER NOT NULL, ' +
        NUMS.map((k) => k + ' INTEGER NOT NULL').join(', ') +
        ') WITHOUT ROWID'
    );
    this.sql.exec('CREATE TABLE IF NOT EXISTS day (day TEXT PRIMARY KEY, visits INTEGER NOT NULL) WITHOUT ROWID');
  }
  // sender is a code that changes every minute. It stays in memory, only to limit how often one sender writes.
  count(sender, text) {
    const now = Date.now();
    const m = Math.floor(now / 60000);
    if (m !== this.minute) {
      this.minute = m;
      this.seen.clear();
    }
    const n = (this.seen.get(sender) || 0) + 1;
    if (n > PER_MINUTE || this.seen.size > 2000) return false;
    this.seen.set(sender, n);
    const v = clean(text);
    if (!v) return false;
    // Totals only grow, so a late or repeated message changes nothing.
    const up = this.sql
      .exec(
        'UPDATE visit SET last_at = ?, updates = updates + 1, ' +
          NUMS.map((k) => k + ' = MAX(' + k + ', ?)').join(', ') +
          ' WHERE id = ? AND updates < ' +
          UPDATES +
          ' RETURNING id',
        now,
        ...NUMS.map((k) => v[k]),
        v.id
      )
      .toArray();
    if (up.length) return true;
    if (this.sql.exec('SELECT id FROM visit WHERE id = ?', v.id).toArray().length) return false;
    const day = new Date(now).toISOString().slice(0, 10);
    const room = this.sql
      .exec(
        'INSERT INTO day VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET visits = visits + 1 WHERE visits < ' +
          NEW_PER_DAY +
          ' RETURNING visits',
        day
      )
      .toArray();
    if (!room.length) return false;
    if (room[0].visits === 1)
      this.sql.exec('DELETE FROM visit WHERE id NOT IN (SELECT id FROM visit ORDER BY first_at DESC LIMIT ' + KEEP + ')');
    this.sql.exec(
      'INSERT INTO visit (id, first_at, last_at, link, ref, updates, ' +
        NUMS.join(', ') +
        ') VALUES (?, ?, ?, ?, ?, 0, ' +
        NUMS.map(() => '?').join(', ') +
        ')',
      v.id,
      now,
      now,
      v.link,
      v.ref,
      ...NUMS.map((k) => v[k])
    );
    return true;
  }
  list() {
    return this.sql.exec('SELECT * FROM visit ORDER BY first_at DESC LIMIT 200').toArray();
  }
}
export default {
  fetch() {
    return new Response('Not found', { status: 404 });
  }
};
