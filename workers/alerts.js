// gym-alerts: sends the gym app's notifications to the owner's own devices (Web Push, RFC 8030, 8291 and 8292).
// It has no public address; only the gym app's Worker calls it. It keeps the push keys, the devices, the switches and the alerts still to come.
// The private key is made here on first use and never leaves this store.
import { DurableObject } from 'cloudflare:workers';
export const QUIET = { from: 23, to: 7 }; // no alerts from 23:00 to 07:00, local time
export const LEADS = [30, 60, 120]; // minutes before a session
const HOSTS =
  /^(web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const MAX_DEVICES = 5;
const REST_LATE = 20000; // a rest alert that is later than this is dropped
const SUBJECT = 'https://gym.example'; // the app's own address: push services see it, and a tapped alert opens it
const enc = new TextEncoder();
export const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: info }, key, len * 8));
}
// RFC 8291: the text is readable only by the device. salt and pair are given only by the test that checks the RFC's own example.
export async function encrypt(text, p256dh, auth, salt, pair) {
  const ua = unb64u(p256dh);
  const kp = pair || (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']));
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const peer = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, kp.privateKey, 256));
  const s = salt || crypto.getRandomValues(new Uint8Array(16));
  const ikm = await hkdf(unb64u(auth), shared, join(enc.encode('WebPush: info\0'), ua, as), 32);
  const cek = await hkdf(s, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(s, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(enc.encode(text), new Uint8Array([2])))
  );
  return join(s, new Uint8Array([0, 0, 16, 0, as.length]), as, body);
}
function localHour(ms, tz) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(ms)));
}
export function isQuiet(ms, tz) {
  const h = localHour(ms, tz);
  return h >= QUIET.from || h < QUIET.to;
}
// When the reminder for a session goes out: lead minutes before it. One that would fall in the quiet hours waits for their end,
// or is left out when the session starts before then.
export function reminderAt(start, lead, tz) {
  let at = start - lead * 60000;
  for (let i = 0; i < 40 && isQuiet(at, tz); i++) at = (Math.floor(at / 900000) + 1) * 900000;
  return at < start ? at : null;
}
const validZone = (tz) => {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return !!tz;
  } catch (e) {
    return false;
  }
};
const short = (s, n) =>
  String(s === null || s === undefined ? '' : s)
    .replace(/[\u0000-\u001f]+/g, ' ')
    .trim()
    .slice(0, n);
// The shape Safari can show without the app's own code (web_push 8030). Other browsers get the same text through sw.js.
export const message = (a) =>
  JSON.stringify({
    web_push: 8030,
    notification: { title: a.title, body: a.body, lang: 'en', tag: a.tag, navigate: SUBJECT + '/' }
  });

export class GymAlerts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID');
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS device (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, added INTEGER NOT NULL) WITHOUT ROWID'
    );
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS job (id TEXT PRIMARY KEY, at INTEGER NOT NULL, until INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, tag TEXT NOT NULL) WITHOUT ROWID'
    );
    this.sql.exec('CREATE TABLE IF NOT EXISTS sent (id TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID');
    this.tokens = new Map();
  }
  get(k, d) {
    const r = this.sql.exec('SELECT v FROM kv WHERE k = ?', k).toArray()[0];
    return r ? JSON.parse(r.v) : d;
  }
  put(k, v) {
    this.sql.exec('INSERT INTO kv VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v));
  }
  settings() {
    return Object.assign({ gym: true, lead: 60, rest: true }, this.get('prefs', {}));
  }
  devices() {
    return this.sql.exec('SELECT * FROM device ORDER BY added').toArray();
  }
  async keys() {
    if (!this.get('vapid')) {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const v = {
        pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)),
        jwk: await crypto.subtle.exportKey('jwk', kp.privateKey)
      };
      this.sql.exec('INSERT OR IGNORE INTO kv VALUES (?, ?)', 'vapid', JSON.stringify(v)); // the first of two calls wins
    }
    return this.get('vapid');
  }
  // What the app may know: the public key, the switches, and whether the asking device is on the list.
  async status(endpoint) {
    const p = this.settings();
    const has = !!endpoint && this.sql.exec('SELECT 1 FROM device WHERE endpoint = ?', String(endpoint)).toArray().length > 0;
    return {
      key: (await this.keys()).pub,
      gym: p.gym,
      lead: p.lead,
      rest: p.rest,
      here: has,
      devices: this.devices().length,
      failed: this.get('failed', null)
    };
  }
  async subscribe(sub) {
    let host = '';
    try {
      const u = new URL(sub.endpoint);
      if (u.protocol === 'https:' && !u.port && !u.username) host = u.hostname;
    } catch (e) {
      /* refused below */
    }
    const k = (sub && sub.keys) || {};
    let ok = HOSTS.test(host) && String(sub.endpoint).length <= 1000;
    try {
      ok = ok && unb64u(k.p256dh).length === 65 && unb64u(k.auth).length === 16;
    } catch (e) {
      ok = false;
    }
    if (!ok) return null;
    this.sql.exec(
      'INSERT INTO device VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth',
      String(sub.endpoint),
      k.p256dh,
      k.auth,
      Date.now()
    );
    this.sql.exec(
      'DELETE FROM device WHERE endpoint NOT IN (SELECT endpoint FROM device ORDER BY added DESC LIMIT ' + MAX_DEVICES + ')'
    );
    this.put('failed', null);
    return this.status(sub.endpoint);
  }
  async unsubscribe(endpoint) {
    this.sql.exec('DELETE FROM device WHERE endpoint = ?', String(endpoint));
    return this.status();
  }
  async prefs(p, endpoint) {
    const now = this.settings();
    if (typeof p.gym === 'boolean') now.gym = p.gym;
    if (typeof p.rest === 'boolean') now.rest = p.rest;
    if (LEADS.includes(p.lead)) now.lead = p.lead;
    this.put('prefs', now);
    if (!now.rest) this.sql.exec("DELETE FROM job WHERE tag = 'rest'");
    await this.schedule();
    return this.status(endpoint);
  }
  // The sessions still ahead, from the plan and the calendar. The list replaces the one before, so a session that was done, moved or removed drops out.
  async plan(tz, sessions) {
    const list = sessions
      .slice(0, 20)
      .filter((s) => Number.isFinite(s.start))
      .map((s) => ({ start: s.start, title: short(s.title, 80), body: short(s.body, 120) }));
    const next = { tz: validZone(tz) ? tz : 'UTC', list: list };
    if (JSON.stringify(next) === JSON.stringify(this.get('plan'))) return;
    this.put('plan', next);
    await this.schedule();
  }
  async schedule() {
    const now = Date.now();
    const p = this.settings();
    const plan = this.get('plan', { tz: 'UTC', list: [] });
    this.sql.exec("DELETE FROM job WHERE tag != 'rest'");
    this.sql.exec('DELETE FROM sent WHERE at < ?', now - 3 * 86400000);
    if (p.gym) {
      for (const s of plan.list) {
        const at = reminderAt(s.start, p.lead, plan.tz);
        // One reminder for each session time. One whose moment has passed is not sent late.
        if (at === null || at <= now || this.sql.exec('SELECT 1 FROM sent WHERE id = ?', String(s.start)).toArray().length)
          continue;
        this.sql.exec(
          'INSERT OR REPLACE INTO job VALUES (?, ?, ?, ?, ?, ?)',
          String(s.start),
          at,
          s.start,
          s.title,
          s.body,
          'gym'
        );
      }
    }
    await this.arm();
  }
  async arm() {
    const r = this.sql.exec('SELECT MIN(at) AS at FROM job').toArray()[0];
    if (r && r.at !== null) await this.ctx.storage.setAlarm(r.at);
    else await this.ctx.storage.deleteAlarm();
  }
  // The end of a rest or of a set in seconds. n is the time the phone asked, so an older request that arrives late changes nothing.
  // more holds the ends that follow, [{ ms, title, body }]: the phone's page stops when it is locked, so it says all of them up front.
  async rest(n, ms, title, body, more) {
    if (!this.newer(n)) return false;
    this.sql.exec("DELETE FROM job WHERE tag = 'rest'");
    const now = Date.now();
    const list = [{ ms: ms, title: title, body: body }].concat(Array.isArray(more) ? more.slice(0, 9) : []);
    if (this.settings().rest)
      list.forEach((x, i) => {
        const at = now + Number(x && x.ms);
        if (x && x.ms >= 3000 && x.ms <= 900000)
          this.sql.exec(
            "INSERT INTO job VALUES (?, ?, ?, ?, ?, 'rest')",
            i ? 'rest' + i : 'rest',
            at,
            at + REST_LATE,
            short(x.title, 80),
            short(x.body, 120)
          );
      });
    await this.arm();
    return true;
  }
  async restOff(n) {
    if (!this.newer(n)) return false;
    this.sql.exec("DELETE FROM job WHERE tag = 'rest'");
    await this.arm();
    return true;
  }
  newer(n) {
    const cap = Date.now() + 60000; // a phone whose clock runs far ahead can't lock out later requests
    const v = Math.min(Number(n) || 0, cap);
    const last = this.get('rest_n', 0);
    if (v < last && last <= cap) return false;
    this.put('rest_n', v);
    return true;
  }
  // A test goes out at once, also in the quiet hours, because the owner has just asked for it.
  async test(endpoint) {
    const d = this.devices().filter((x) => x.endpoint === endpoint);
    if (d.length)
      await this.send(
        { title: 'Alerts are on', body: 'Gym reminders and rest alerts look like this.', tag: 'test', until: Date.now() + 60000 },
        d
      );
    return this.status(endpoint);
  }
  async alarm() {
    const now = Date.now();
    const due = this.sql.exec('SELECT * FROM job WHERE at <= ?', now).toArray();
    // Taken off the list before sending: after a crash an alert may be missing, but it never comes twice.
    for (const j of due) {
      this.sql.exec('DELETE FROM job WHERE id = ?', j.id);
      if (j.tag !== 'rest') this.sql.exec('INSERT OR REPLACE INTO sent VALUES (?, ?)', j.id, now);
    }
    await this.arm();
    const p = this.settings();
    const tz = this.get('plan', { tz: 'UTC' }).tz;
    await Promise.all(
      due
        .filter((j) => j.until > now && !isQuiet(now, tz) && (j.tag === 'rest' ? p.rest : p.gym))
        .map((j) => this.send(j, this.devices()))
    );
  }
  async token(origin) {
    // Apple asks for a new token no more than once an hour.
    const had = this.tokens.get(origin);
    if (had && had.exp - Date.now() / 1000 > 3600) return had.t;
    const v = await this.keys();
    const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
    const text =
      b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) +
      '.' +
      b64u(enc.encode(JSON.stringify({ aud: origin, exp: exp, sub: SUBJECT })));
    const key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const t =
      'vapid t=' +
      text +
      '.' +
      b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(text))) +
      ', k=' +
      v.pub;
    this.tokens.set(origin, { t: t, exp: exp });
    return t;
  }
  async send(a, devices) {
    await Promise.all(
      devices.map(async (d) => {
        let code = 0;
        for (const wait of [0, 1500, 4000]) {
          if (wait) await new Promise((done) => setTimeout(done, wait));
          if (Date.now() >= a.until) break;
          try {
            const r = await fetch(d.endpoint, {
              method: 'POST',
              redirect: 'manual',
              headers: {
                Authorization: await this.token(new URL(d.endpoint).origin),
                TTL: String(Math.max(1, Math.round((a.until - Date.now()) / 1000))),
                Urgency: 'high',
                Topic: 'gym-' + a.tag,
                'Content-Encoding': 'aes128gcm',
                'Content-Type': 'application/octet-stream'
              },
              body: await encrypt(message(a), d.p256dh, d.auth)
            });
            code = r.status;
            await r.body?.cancel();
          } catch (e) {
            code = 0;
          }
          if (code && code !== 429 && code < 500) break;
        }
        // 404 and 410: the device ended its subscription, so it is forgotten. The app signs up again when it is next opened.
        if (code === 404 || code === 410) this.sql.exec('DELETE FROM device WHERE endpoint = ?', d.endpoint);
        this.put('failed', code >= 200 && code < 300 ? null : { code: code, at: Date.now() });
      })
    );
  }
}
export default {
  fetch() {
    return new Response('Not found', { status: 404 });
  }
};
