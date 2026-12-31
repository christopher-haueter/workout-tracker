// The whole app on a local server: made-up data only, a clock that can be moved and no outside calls.
import { Miniflare } from 'miniflare';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import path from 'path';
const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, '../../src');
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const sign = (claims, key = privateKey, h = { alg: 'RS256', kid: 'k1' }) => {
  const t = b(h) + '.' + b(claims);
  return t + '.' + crypto.sign('RSA-SHA256', Buffer.from(t), key).toString('base64url');
};
export const JWT = sign({ aud: ['aud'], email: 't@example.com', exp: 4e9 });
// access: Cloudflare Access signing somebody in for the connector.
export const access = { email: 't@example.com' };
const TOK = 'testtoken';
const SCHEMA = fs
  .readFileSync(path.join(here, '../../schema.sql'), 'utf8')
  .replace(/^--.*$/gm, '')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);
// push: the devices' push services, which only record what reaches them. google: a stand-in for Google Calendar, or nothing.
// ai: a stand-in for Workers AI. answer gets { m: model, i: input } and gives a Response.
export const ai = { log: [], answer: () => new Response('down', { status: 500 }) };
// claude: a stand-in for the gym-claude Worker, see claude.mjs. Without one the chat is off.
export const claude = { fetch: async () => new Response('{}', { status: 401 }) };
export const push = { log: [], answer: () => 201 };
export async function start(when, src = SRC, google = null) {
  const R = (f) => fs.readFileSync(path.join(src, f), 'utf8');
  const es = (p, c) => ({ type: 'ESModule', path: p, contents: c }),
    tx = (p, c) => ({ type: 'Text', path: p, contents: c });
  const out = async (req) => {
    const u = new URL(req.url);
    if (u.hostname === 'ai.test') {
      const q = JSON.parse(await req.text());
      ai.log.push(q);
      return ai.answer(q);
    }
    if (google && /googleapis\.com$/.test(u.hostname)) return google(req, u);
    if (u.pathname.endsWith('/token')) return Response.json({ id_token: sign({ aud: ['a'], email: access.email, exp: 4e9 }) });
    if (/\/(certs|jwks)$/.test(u.pathname))
      return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'content-type': 'application/json' } });
    return new Response('blocked', { status: 503 });
  };
  const has = (f) => fs.existsSync(path.join(src, f));
  const usage = {
    name: 'gym-demo-usage',
    compatibilityDate: '2026-06-01',
    durableObjects: { SELF: { className: 'DemoUsage', useSQLite: true } },
    modules: [es('worker.js', fs.readFileSync(path.join(here, '../../workers/usage.js'), 'utf8'))]
  };
  const SHIFT =
    'const D=Date;const o=()=>globalThis.__off||0;globalThis.Date=class extends D{constructor(...a){if(a.length)super(...a);else super(D.now()+o())}static now(){return D.now()+o()}};';
  // The test's own subclass shifts the clock, runs the alarm by hand and shows the job list. The alarm the runtime keeps is set in real time.
  const alerts = {
    name: 'gym-alerts',
    compatibilityDate: '2026-06-01',
    durableObjects: { SELF: { className: 'TestAlerts', useSQLite: true } },
    outboundService: async (req) => {
      const n = push.log.push({
        url: req.url,
        method: req.method,
        headers: Object.fromEntries(req.headers),
        body: Buffer.from(await req.arrayBuffer())
      });
      return new Response(null, { status: push.answer(push.log[n - 1], n) });
    },
    modules: [
      es(
        't.js',
        "import './shift.js';import w,{GymAlerts} from './worker.js';export default w;export class TestAlerts extends GymAlerts{constructor(c,e){super(c,e);const s=c.storage.setAlarm.bind(c.storage);c.storage.setAlarm=(t)=>s(Number(t)-(globalThis.__off||0));}clock(o){globalThis.__off=o;}jobs(){return this.sql.exec('SELECT id,at,title,body,tag FROM job ORDER BY at').toArray();}run(){return this.alarm();}pub(){return this.keys().then(k=>k.pub);}wipe(){this.sql.exec('DELETE FROM device');}alarmAt(){return this.ctx.storage.getAlarm();}}"
      ),
      es('shift.js', SHIFT),
      es('worker.js', fs.readFileSync(path.join(here, '../../workers/alerts.js'), 'utf8'))
    ]
  };
  const DO = {};
  if (has('usage.js')) DO.USAGE = { className: 'DemoUsage', scriptName: 'gym-demo-usage', useSQLite: true };
  if (has('alerts.js')) DO.ALERTS = { className: 'TestAlerts', scriptName: 'gym-alerts', useSQLite: true };
  const mf = new Miniflare({
    port: 0,
    workers: [
      {
        name: 'app',
        durableObjects: DO,
        compatibilityDate: '2026-06-01',
        d1Databases: ['DB'],
        bindings: {
          TEAM_DOMAIN: 'https://team.example',
          API_AUD: 'aud',
          ALLOWED_EMAIL: 't@example.com',
          ACCESS_CLIENT_ID: 'a',
          ACCESS_CLIENT_SECRET: 'b',
          CHAT_WAIT: 5
        },
        serviceBindings: has('chat.js') ? { CLAUDE: (r) => claude.fetch(r) } : {},
        outboundService: out,
        modules: [
          es(
            'entry.js',
            "import './shift.js'; import w from './worker.js'; export default {async fetch(r,e,c){const o=r.headers.get('x-off');if(o)globalThis.__off=Number(o); if(new URL(r.url).pathname==='/__off')return new Response('ok');return w.fetch(r,r.headers.get('x-noai')?e:{...e,AI:{run:async(m,i)=>{const a=await fetch('https://ai.test/run',{method:'POST',body:JSON.stringify({m,i})});if(!a.ok)throw new Error(await a.text());return a.json()}}},c)},async scheduled(a,e,c){return w.scheduled(a,e,c)}};"
          ),
          es('shift.js', SHIFT),
          ...['worker', 'oauth', 'mcp', 'store', 'gcal', 'rules', 'seed', 'usage', 'alerts', 'uselog', 'read', 'chat']
            .filter((f) => fs.existsSync(path.join(src, f + '.js')))
            .map((f) => es(f + '.js', R(f + '.js'))),
          tx('app.html', R('app.html')),
          tx('app.js.txt', R('app.js')),
          tx('rules.js.txt', R('rules.js')),
          tx('sw.js.txt', R('sw.js')),
          tx('icon.b64.txt', R('icon.b64.txt')),
          ...(has('demo.js') ? [tx('demo.js.txt', R('demo.js'))] : []),
          ...(has('screen.js') ? [tx('screen.js.txt', R('screen.js'))] : []),
          ...(has('map.js') ? [tx('map.js.txt', R('map.js'))] : []),
          ...(has('talk.js') ? [tx('talk.js.txt', R('talk.js'))] : []),
          ...(has('shot.js') ? [tx('shot.js.txt', R('shot.js'))] : [])
        ]
      },
      usage,
      alerts
    ]
  });
  const db = await mf.getD1Database('DB', 'app');
  for (const s of SCHEMA) await db.prepare(s).run();
  const hash = crypto.createHash('sha256').update(TOK).digest();
  for (const h of [hash.toString('hex'), hash.toString('base64url'), hash.toString('base64')])
    await db
      .prepare('INSERT OR IGNORE INTO oauth_kv VALUES (?,?,?)')
      .bind('at:' + h, JSON.stringify({ email: 't@example.com' }), 4e9)
      .run();
  const url = (await mf.ready).origin;
  const H = { 'Cf-Access-Jwt-Assertion': JWT, 'content-type': 'application/json' };
  const al = await mf.getDurableObjectNamespace('SELF', 'gym-alerts').then((n) => n.get(n.idFromName('owner')));
  const c = {
    mf,
    db,
    url,
    al,
    H,
    async at(iso) {
      const o = Date.parse(iso) - Date.now();
      await al.clock(o);
      await mf.dispatchFetch('http://x/__off', { headers: { 'x-off': String(o) } });
    },
    async cron() {
      await (await mf.getWorker('app')).scheduled({ cron: '*/15 * * * *' });
    },
    async alerts(p, b = {}, h = H) {
      const r = await mf.dispatchFetch('http://x/api/alerts/' + p, { method: 'POST', headers: h, body: JSON.stringify(b) });
      return { status: r.status, ...(await r.json()) };
    },
    async sync(changes = [], cursor = 0) {
      return (
        await mf.dispatchFetch('http://x/api/sync', { method: 'POST', headers: H, body: JSON.stringify({ cursor, changes }) })
      ).json();
    },
    async put(id, kind, date, data, updated_at, deleted_at = null) {
      return c.sync([{ table: 'entry', row: { id, kind, date, data: JSON.stringify(data), deleted_at, updated_at } }], 1e9);
    },
    async tool(name, args = {}) {
      const r = await (
        await mf.dispatchFetch('http://x/mcp', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + TOK, 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
        })
      ).json();
      if (!r.result) throw new Error(JSON.stringify(r));
      const t = r.result.content[0].text;
      return r.result.isError ? { error: t } : t[0] === '{' ? JSON.parse(t) : t;
    },
    async rows(like) {
      return (await db.prepare('select id,data,deleted_at from entry where id like ? order by id').bind(like).all()).results;
    }
  };
  await c.at(when);
  await c.sync();
  await mf.dispatchFetch('http://x/api/program/2/decision', {
    method: 'POST',
    headers: H,
    body: JSON.stringify({ decision: 'approve' })
  });
  await c.put('setting:protein_target', 'setting', null, { value: 120 }, '2026-01-06T00:00:00.000Z');
  await c.put(
    'week:2026-12-28',
    'week',
    '2026-12-28',
    { low: false, target: 3, tz: 'America/Chicago' },
    '2026-12-28T00:00:00.000Z'
  );
  const ST = JSON.parse(fs.readFileSync(path.join(here, 'settings.json'), 'utf8'));
  for (const k in ST) await c.put(k, 'setting', null, ST[k], '2026-01-06T00:00:00.000Z');
  return c;
}
