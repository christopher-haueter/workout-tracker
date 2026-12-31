// The alerts, without a browser: encryption, plan, calendar times, quiet hours, switches, late and repeated requests, dead devices.
import { start, push } from './support/app.mjs';
import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
let n = 0;
const ok = (m) => console.log('ok', ++n, m);
// 1 the example in RFC 8291, section 5 and appendix A, byte for byte
const src = fs
  .readFileSync(new URL('../workers/alerts.js', import.meta.url), 'utf8')
  .replace(/import \{ DurableObject \}.*\n/, 'class DurableObject{}\n');
const W = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
const S = crypto.webcrypto.subtle;
const pubB = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const p = W.unb64u(pubB);
const jwk = {
  kty: 'EC',
  crv: 'P-256',
  x: W.b64u(p.slice(1, 33)),
  y: W.b64u(p.slice(33)),
  d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'
};
const pair = {
  privateKey: await S.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']),
  publicKey: await S.importKey('raw', p, { name: 'ECDH', namedCurve: 'P-256' }, true, [])
};
assert.equal(
  W.b64u(
    await W.encrypt(
      'When I grow up, I want to be a watermelon',
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      'BTBZMqHH6r4Tts7J_aSIgg',
      W.unb64u('DGv6ra1nlYgDCS1FRnbzlw'),
      pair
    )
  ),
  'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
);
ok('the encryption gives the RFC 8291 example exactly');
// 2 quiet hours and reminder times
const at = (s) => Date.parse(s);
const TZ = 'America/Chicago';
const iso = (x) => x && new Date(x).toISOString();
assert.deepEqual(
  [
    '2027-01-05T04:59:59Z',
    '2027-01-05T05:00:00Z',
    '2027-01-05T12:59:59Z',
    '2027-01-05T13:00:00Z',
    '2027-07-05T03:59:59Z',
    '2027-07-05T04:00:00Z'
  ].map((x) => W.isQuiet(at(x), TZ)),
  [false, true, true, false, false, true]
);
assert.equal(iso(W.reminderAt(at('2027-01-05T01:00:00Z'), 60, TZ)), '2027-01-05T00:00:00.000Z');
assert.equal(iso(W.reminderAt(at('2027-01-05T13:30:00Z'), 60, TZ)), '2027-01-05T13:00:00.000Z');
assert.equal(W.reminderAt(at('2027-01-05T13:00:00Z'), 30, TZ), null);
assert.equal(W.reminderAt(at('2027-01-05T12:00:00Z'), 30, TZ), null);
ok('quiet from 23:00 to 07:00 in winter and summer time; an early session is reminded at 07:00, or not at all');
// the app on a copy, with a calendar stand-in
const cal = { events: {}, n: 0 };
const J = (o, s = 200) =>
  new Response(s === 204 ? null : JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
const google = async (req, u) => {
  if (u.hostname === 'oauth2.googleapis.com') return J({ access_token: 't', expires_in: 3600 });
  if (cal.down) return J({ error: { message: 'down' } }, 503);
  if (/watch$|channels/.test(u.pathname)) return J({ resourceId: 'r', expiration: String(Date.parse('2027-03-01')) });
  const id = u.pathname.split('/events/')[1];
  if (req.method === 'POST') {
    const b = await req.json();
    const e = { ...b, id: 'e' + ++cal.n, status: 'confirmed' };
    e.start = { dateTime: b.start.dateTime + '-06:00' };
    cal.events[e.id] = e;
    return J(e);
  }
  if (req.method === 'DELETE') {
    delete cal.events[id];
    return J({}, 204);
  }
  if (req.method === 'PATCH') {
    Object.assign(cal.events[id], await req.json());
    return J(cal.events[id]);
  }
  if (id) return cal.events[id] ? J(cal.events[id]) : J({}, 404);
  return J({ items: Object.values(cal.events) });
};
const c = await start('2027-01-04T15:00:00Z', undefined, google); // Monday 09:00
const U = '2027-01-04T15:00:00.000Z';
await c.put('setting:gym_time', 'setting', null, { value: '19:30' }, U);
await c.put('setting:gym_time_weekend', 'setting', null, { value: '13:00' }, U);
await c.put('setting:plan_days', 'setting', null, { days: { 3: [0, 2, 5] } }, U);
await c.put('week:2027-01-04', 'week', '2027-01-04', { low: false, target: 3, tz: TZ }, U);
const dev = (host = 'web.push.apple.com') => {
  const e = crypto.createECDH('prime256v1');
  e.generateKeys();
  const auth = crypto.randomBytes(16);
  return {
    e,
    auth,
    sub: {
      endpoint: `https://${host}/${crypto.randomBytes(8).toString('hex')}`,
      keys: { p256dh: e.getPublicKey().toString('base64url'), auth: auth.toString('base64url') }
    }
  };
};
// The device's side of RFC 8291: only its own key and secret open the message.
const hkdf = (salt, key, info, n) => Buffer.from(crypto.hkdfSync('sha256', key, salt, info, n));
const read = (m, d) => {
  const b = m.body,
    salt = b.subarray(0, 16),
    from = b.subarray(21, 21 + b[20]),
    sealed = b.subarray(21 + b[20]);
  const ikm = hkdf(
    d.auth,
    d.e.computeSecret(from),
    Buffer.concat([Buffer.from('WebPush: info\0'), d.e.getPublicKey(), from]),
    32
  );
  const open = crypto.createDecipheriv(
    'aes-128-gcm',
    hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16),
    hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12)
  );
  open.setAuthTag(sealed.subarray(-16));
  const text = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]).toString();
  return JSON.parse(text.slice(0, text.lastIndexOf('\x02')));
};
const jobs = async () => (await c.al.jobs()).map((j) => iso(j.at).slice(0, 16) + ' ' + j.title);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
assert.equal((await c.alerts('status', {}, { 'content-type': 'application/json' })).status, 401);
for (const x of ['on', 'prefs', 'rest', 'rest-off', 'test', 'off'])
  assert.equal((await c.alerts(x, {}, { 'content-type': 'application/json' })).status, 401);
ok('every alert request needs the sign-in');
let st = await c.alerts('status');
assert.deepEqual([st.gym, st.lead, st.rest, st.here, st.devices], [true, 60, true, false, 0]);
assert.equal(W.unb64u(st.key).length, 65);
assert.equal((await c.alerts('status')).key, st.key);
assert.deepEqual(Object.keys(st).sort(), ['devices', 'failed', 'gym', 'here', 'key', 'lead', 'rest', 'status']);
for (const bad of [
  'http://web.push.apple.com/x',
  'https://web.push.apple.com.evil.com/x',
  'https://127.0.0.1/x',
  'https://web.push.apple.com:8443/x',
  'x'
])
  assert.equal((await c.alerts('on', { sub: { ...dev().sub, endpoint: bad } })).status, 400);
assert.equal(
  (await c.alerts('on', { sub: { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'aa', auth: 'bb' } } })).status,
  400
);
ok('only real push services are accepted as a device');
const phone = dev();
st = await c.alerts('on', { sub: phone.sub });
assert(st.here);
await c.alerts('on', { sub: phone.sub });
assert.equal((await c.alerts('status', { endpoint: phone.sub.endpoint })).devices, 1);
assert.deepEqual(await jobs(), [
  '2027-01-05T00:30 Workout A at 19:30',
  '2027-01-07T00:30 Workout B at 19:30',
  '2027-01-09T18:00 Workout A at 13:00',
  '2027-01-12T00:30 Workout B at 19:30',
  '2027-01-14T00:30 Workout A at 19:30',
  '2027-01-16T18:00 Workout B at 13:00'
]);
ok('one reminder an hour before each planned session, at the usual times');
// 3 the calendar decides
await c.db.batch(
  ['client_id', 'client_secret', 'refresh'].map((k) =>
    c.db.prepare('INSERT INTO server_state VALUES (?1,?2)').bind('gcal_' + k, 'x')
  )
);
await c.db.prepare("INSERT INTO server_state VALUES ('gcal_origin','https://gym.example')").run();
await c.cron();
await wait(400);
assert.equal(Object.keys(cal.events).length, 6);
const mon = Object.values(cal.events).find((e) => e.start.dateTime.startsWith('2027-01-04'));
const before = await jobs();
mon.start = { dateTime: '2027-01-04T17:30:00-06:00' };
await c.cron();
await wait(400);
assert.equal((await jobs())[0], '2027-01-04T22:30 Workout A at 17:30');
assert.deepEqual((await jobs()).slice(1), before.slice(1));
ok('a session moved to 17:30 in the calendar is reminded at 16:30');
mon.start = { dateTime: '2027-01-05T18:00:00-05:00' };
await c.cron();
await wait(400);
assert.equal((await jobs())[0], '2027-01-05T22:00 Workout A at 17:00');
assert.equal((await jobs()).length, 6);
ok('dragged to Tuesday, and in another time zone: the reminder follows');
delete cal.events[mon.id];
await c.cron();
await wait(400);
assert.equal((await jobs())[0].slice(0, 10), '2027-01-07');
assert.equal((await jobs()).length, 5);
ok('deleted from the calendar: no reminder');
const wed = Object.values(cal.events).find((e) => e.start.dateTime.startsWith('2027-01-06'));
wed.start = { dateTime: '2027-01-06T07:30:00-06:00' };
await c.cron();
await wait(400);
assert.equal((await jobs())[0], '2027-01-06T13:00 Workout A at 07:30');
wed.start = { dateTime: '2027-01-06T18:00:00-06:00' };
await c.cron();
await wait(400);
cal.down = true;
await c.cron();
await wait(400);
assert.equal((await jobs())[0], '2027-01-06T23:00 Workout A at 18:00');
cal.down = false;
ok('Google out of reach: the last known time is kept');
// 4 sending
push.log.length = 0;
await c.at('2027-01-06T22:59:00Z');
await c.al.run();
assert.equal(push.log.length, 0);
await c.at('2027-01-06T23:00:01Z');
await c.al.run();
await c.al.run();
await c.cron();
await wait(400);
await c.al.run();
assert.equal(push.log.length, 1);
let m = push.log[0];
let t = read(m, phone);
assert.equal(t.web_push, 8030);
assert.deepEqual(
  [t.notification.title, t.notification.body, t.notification.tag, t.notification.navigate],
  ['Workout A at 18:00', '7 exercises, starting with Leg press.', 'gym', 'https://gym.example/']
);
ok('sent once, one hour before: “' + t.notification.title + '. ' + t.notification.body + '”');
assert.equal(m.url, phone.sub.endpoint);
assert.equal(m.headers.ttl, String(3599));
assert.equal(m.headers.urgency, 'high');
assert.match(m.headers.topic, /^[\w-]{1,32}$/);
assert.equal(m.headers['content-encoding'], 'aes128gcm');
const [, tok, k] = m.headers.authorization.match(/^vapid t=(\S+), k=(\S+)$/);
assert.equal(k, st.key);
const [h, b, s] = tok.split('.');
const cl = JSON.parse(Buffer.from(b, 'base64url'));
assert.equal(cl.aud, 'https://web.push.apple.com');
assert(cl.exp * 1000 - at('2027-01-06T23:00:00Z') < 86400000 && cl.exp * 1000 > at('2027-01-06T23:00:00Z'));
assert.match(cl.sub, /^https:/);
const raw = W.unb64u(k);
const pk = crypto.createPublicKey({
  format: 'jwk',
  key: { kty: 'EC', crv: 'P-256', x: W.b64u(raw.slice(1, 33)), y: W.b64u(raw.slice(33)) }
});
assert(crypto.verify('sha256', Buffer.from(h + '.' + b), { key: pk, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
assert(m.body.length < 4096);
assert.equal(JSON.parse(Buffer.from(h, 'base64url')).alg, 'ES256');
ok('signed and labelled the way Apple asks');
// moved later the same day: the new time gets its own reminder
wed.start = { dateTime: '2027-01-06T20:30:00-06:00' };
await c.cron();
await wait(400);
assert.equal((await jobs())[0], '2027-01-07T01:30 Workout A at 20:30');
// started: no reminder
const S1 = (x) => ({
  id: 's1',
  program_version: 2,
  day_id: 'a',
  status: 'in_progress',
  planned_start: null,
  calendar_event_id: null,
  started_at: '2027-01-06T23:30:00.000Z',
  finished_at: null,
  updated_at: '2027-01-06T23:30:00.000Z',
  ...x
});
await c.at('2027-01-06T23:30:00Z');
await c.sync([{ table: 'session', row: S1() }], 1e9);
await wait(600);
assert(!(await jobs())[0].startsWith('2027-01-06') && !(await jobs())[0].startsWith('2027-01-07T01'));
ok('no reminder once the workout has started');
await c.sync(
  [
    {
      table: 'session',
      row: S1({ status: 'done', finished_at: '2027-01-07T00:30:00.000Z', updated_at: '2027-01-07T00:30:00.000Z' })
    }
  ],
  1e9
);
await wait(600);
assert.equal((await jobs())[0], '2027-01-09T18:00 Workout B at 13:00');
ok('a finished workout has none, and the next one names the right workout');
// 5 switches
st = await c.alerts('prefs', { lead: 120, endpoint: phone.sub.endpoint });
assert.deepEqual([st.lead, st.here], [120, true]);
assert.equal((await jobs())[0], '2027-01-09T17:00 Workout B at 13:00');
await c.alerts('prefs', { lead: 7 });
assert.equal((await c.alerts('status')).lead, 120);
await c.alerts('prefs', { gym: false });
assert.deepEqual(await jobs(), []);
await c.cron();
await wait(300);
assert.deepEqual(await jobs(), []);
await c.alerts('prefs', { gym: true, lead: 60 });
assert.equal((await jobs()).length, await c.al.jobs().then((x) => x.length));
assert((await jobs()).length >= 4);
ok('the reminder’s switch and time choice work, and stay off when off');
// 6 rest
push.log.length = 0;
await c.at('2027-01-09T21:00:00Z');
const N = at('2027-01-09T21:00:00Z');
const rest = (n, ms, title = 'Leg press, set 2 of 3') => c.alerts('rest', { n, ms, title, body: 'Rest is over. 120 lb × 10.' });
const R = async () => (await c.al.jobs()).filter((j) => j.id === 'rest');
await rest(N, 90000);
await rest(N + 5, 90000, 'Leg press, set 3 of 3');
await rest(N + 5 - 3, 60000, 'old');
assert.deepEqual(
  (await R()).map((j) => j.title),
  ['Leg press, set 3 of 3']
);
await c.at('2027-01-09T21:01:31Z');
await c.al.run();
await c.al.run();
await wait(100);
assert.equal(push.log.length, 1);
t = read(push.log[0], phone);
assert.deepEqual(
  [t.notification.title, t.notification.body, t.notification.tag],
  ['Leg press, set 3 of 3', 'Rest is over. 120 lb × 10.', 'rest']
);
assert(Number(push.log[0].headers.ttl) <= 20);
ok('two quick sets give one rest alert, for the later one; an old request arriving late is ignored');
await rest(N + 100000, 60000);
await c.alerts('rest-off', { n: N + 100001 });
assert.equal((await R()).length, 0);
assert.equal((await rest(N + 100000, 60000)).ok, false);
assert.equal((await R()).length, 0);
ok('Skip calls it off, and a late start can’t bring it back');
await rest(N + 100010, 60000);
await c.at('2027-01-09T21:05:00Z');
await c.al.run();
await wait(100);
assert.equal(push.log.length, 1);
ok('an alert more than 20 seconds late is dropped');
await c.alerts('prefs', { rest: false });
await rest(N + 300000, 60000);
assert.equal((await R()).length, 0);
await c.alerts('prefs', { rest: true });
await rest(N + 300001, 60000);
await c.alerts('prefs', { rest: false });
assert.equal((await R()).length, 0);
await c.alerts('prefs', { rest: true });
for (const ms of [0, -5, 2000, 1e7, NaN, null]) await rest(N + 300010, ms);
assert.equal((await R()).length, 0);
ok('the rest switch stops one that is already running; odd lengths are refused');
await c.at('2027-01-10T05:00:30Z');
await rest(at('2027-01-10T05:00:30Z'), 60000);
await c.at('2027-01-10T05:01:31Z');
await c.al.run();
await wait(100);
assert.equal(push.log.length, 1);
ok('nothing goes out after 23:00');
// 7 devices
await c.at('2027-01-10T20:00:00Z');
const watch2 = dev('fcm.googleapis.com');
await c.alerts('on', { sub: watch2.sub });
push.answer = (r) => (r.url === phone.sub.endpoint ? 410 : 201);
push.log.length = 0;
await rest(at('2027-01-10T20:00:00Z'), 5000);
await c.at('2027-01-10T20:00:06Z');
await c.al.run();
await wait(200);
assert.equal(push.log.length, 2);
assert.equal((await c.alerts('status', { endpoint: phone.sub.endpoint })).here, false);
assert.equal((await c.alerts('status')).devices, 1);
ok('a device whose subscription ended is forgotten; the other still gets the alert');
push.answer = (r, k) => (k < 2 ? 503 : 201);
push.log.length = 0;
await c.alerts('test', { endpoint: watch2.sub.endpoint });
assert.equal(push.log.length, 2);
assert.equal((await c.alerts('status')).failed, null);
push.answer = () => 403;
push.log.length = 0;
st = await c.alerts('test', { endpoint: watch2.sub.endpoint });
assert.equal(push.log.length, 1);
assert.equal(st.failed.code, 403);
assert(st.here);
push.answer = () => 201;
push.log.length = 0;
await c.alerts('test', { endpoint: phone.sub.endpoint });
assert.equal(push.log.length, 0);
ok('a busy push service is tried again, a refusal is not and is shown; a test goes only to the phone that asked');
for (let i = 0; i < 7; i++) await c.alerts('on', { sub: dev().sub });
assert.equal((await c.alerts('status')).devices, 5);
// 9 the stored data
const tb = (await c.db.prepare("select name from sqlite_master where type='table'").all()).results.map((x) => x.name).join();
const dump =
  JSON.stringify((await c.db.prepare('select * from server_state').all()).results) +
  JSON.stringify((await c.db.prepare('select * from entry').all()).results);
assert(!dump.includes(st.key) && !dump.includes('push.apple'));
ok('nothing about alerts is kept in the app’s own database');
await c.mf.dispose();
