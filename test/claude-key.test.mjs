// gym-claude, the holder of the key: who gets in, what goes through, what it counts. A stand-in for api.anthropic.com, no key and no cost.
import { Miniflare } from 'miniflare';
import { standin } from './support/claude.mjs';
import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../workers/claude.js'), 'utf8');
let n = 0;
const ok = (m) => console.log('ok', ++n, m);
const KEY = 'made-up-key-' + crypto.randomUUID();
const WORD = crypto.randomBytes(32).toString('hex');
const HASH = crypto.createHash('sha256').update(WORD).digest('hex');
const app = 'export default { fetch(r, env) { return env.CLAUDE.fetch(r); } };';
const up = [];
const s = standin(() => ({ say: 'Yes.' }));
let answer = null;
const make = async (vars) => {
  const mf = new Miniflare({
    port: 0,
    workers: [
      {
        name: 'app',
        compatibilityDate: '2026-06-01',
        serviceBindings: { CLAUDE: { name: 'gym-claude', entrypoint: 'Chat' } },
        modules: [{ type: 'ESModule', path: 'a.js', contents: app }]
      },
      {
        name: 'gym-claude',
        compatibilityDate: '2026-06-01',
        bindings: vars,
        durableObjects: { METER: { className: 'Meter', useSQLite: true } },
        outboundService: async (r) => {
          const t = await r.clone().text();
          up.push({ url: r.url, headers: Object.fromEntries(r.headers), body: t });
          return answer ? answer(r) : s.fetch(r);
        },
        modules: [{ type: 'ESModule', path: 'worker.js', contents: code }]
      }
    ]
  });
  await mf.ready;
  return mf;
};
const body = (o) =>
  JSON.stringify(
    Object.assign(
      {
        model: 'claude-haiku-5-5',
        max_tokens: 8000,
        system: 'x',
        tools: [{ name: 't', description: 'd', input_schema: { type: 'object', properties: {} } }],
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }],
        output_config: { effort: 'high' },
        stream: true
      },
      o
    )
  );
const post = (b, h = {}) => [
  'https://claude.internal/v1/messages',
  { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: b }
];
const logs = [];
for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
  const f = console[k].bind(console);
  if (k === 'log') {
    console.log = (...a) => {
      if (!String(a[0]).startsWith('ok')) logs.push(a);
      f(...a);
    };
  } else
    console[k] = (...a) => {
      if (!/ExperimentalWarning/.test(a[0])) logs.push(a);
    };
}
const settle = () => new Promise((o) => setTimeout(o, 60));
// the app's way
let mf = await make({ ANTHROPIC_API_KEY: KEY });
let r = await mf.dispatchFetch(...post(body()));
let t = await r.text();
assert.equal(r.status, 200);
assert.match(t, /Yes\./);
assert.equal(up[0].url, 'https://api.anthropic.com/v1/messages');
assert.equal(up[0].headers['x-api-key'], KEY);
await settle();
const left = async () => (await (await mf.dispatchFetch('https://claude.internal/ready')).json()).left;
const u = s.usage[0];
const real = u.input_tokens * 100 + u.cache_creation_input_tokens * 125 + u.cache_read_input_tokens * 10 + u.output_tokens * 500;
assert.equal(await left(), 2e9 - real);
ok('the gym app gets through its binding, and the real cost takes the place of the hold');
const pub = await mf.getWorker('gym-claude');
for (const [w, h] of [
  ['https://gym-claude.x.workers.dev/v1/messages', {}],
  ['https://gym-claude.x.workers.dev/ready', {}],
  ['https://claude.internal/v1/messages', {}],
  ['https://claude.internal/v1/messages', { 'x-test': '', 'cf-worker': 'app' }]
]) {
  const x = await pub.fetch(w, w.endsWith('ready') ? {} : { method: 'POST', headers: h, body: body() });
  assert.equal(x.status, 404);
  assert.equal(await x.text(), '');
}
assert.equal(up.length, 1);
ok('from the internet it answers 404 with nothing in it, whatever address or header is used');
for (const o of [
  { model: 'claude-opus-5-6' },
  { model: 'claude-sonnet-5-5' },
  { model: 'constructor' },
  { model: ['claude-haiku-5-5'] },
  { max_tokens: 8001 },
  { max_tokens: '8000' },
  { stream: false },
  { tools: [{ type: 'web_search_20260318', name: 'web_search' }] },
  { mcp_servers: [] },
  { service_tier: 'auto' },
  { speed: 'fast' },
  { inference_geo: 'us' },
  { container: {} },
  { messages: [{ role: 'user', content: 'x'.repeat(200001) }] },
  ...[
    { type: 'document', source: { type: 'url', url: 'https://x.example/a.pdf' } },
    { type: 'image', source: { type: 'url', url: 'https://x.example/a.png' } },
    {
      type: 'tool_result',
      tool_use_id: 'a',
      content: [{ type: 'image', source: { type: 'url', url: 'https://x.example/a.png' } }]
    },
    { type: 'text', text: 'a', cache_control: { type: 'ephemeral', ttl: '1h' } }
  ].map((b) => ({ messages: [{ role: 'user', content: [b] }] })),
  { cache_control: { type: 'ephemeral', ttl: '1h' } },
  { system: [{ type: 'text', text: 'a', cache_control: { type: 'ephemeral', ttl: '1h' } }] },
  { tools: [{ name: 't', input_schema: {}, cache_control: { type: 'ephemeral', ttl: '1h' } }] },
  { messages: undefined }
]) {
  const x = await mf.dispatchFetch(...post(body(o)));
  assert.equal(x.status, 400, JSON.stringify(o).slice(0, 60));
}
for (const [w, m] of [
  ['/v1/messages/batches', 'POST'],
  ['/v1/files', 'POST'],
  ['/v1/models', 'GET'],
  ['/', 'GET'],
  ['/v1/messages', 'GET']
])
  assert.equal((await mf.dispatchFetch('https://claude.internal' + w, { method: m })).status, 404);
assert.equal(up.length, 1);
ok('only the two models, at most 8,000 tokens an answer, only text, no paid extra tools, no other route');
{
  const a = await left();
  const q = await mf.dispatchFetch(...post(body({ model: 'claude-sonnet-5-6' })));
  await q.text();
  await settle();
  const v = s.usage[1];
  assert.equal(
    a - (await left()),
    v.input_tokens * 2000 + v.cache_creation_input_tokens * 2500 + v.cache_read_input_tokens * 100 + v.output_tokens * 10000
  );
  ok('Sonnet 5.6 goes through too, at its own price');
}
// the key
answer = () =>
  new Response('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}', {
    status: 401,
    headers: { 'content-type': 'application/json', 'x-echo': KEY, 'set-cookie': 'a=b' }
  });
const before = await left();
r = await mf.dispatchFetch(...post(body()));
t = await r.text();
assert.equal(r.status, 401);
assert.equal([...r.headers].length, 1);
await settle();
assert.equal(await left(), before);
answer = () => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } });
r = await mf.dispatchFetch(...post(body()));
assert.equal(r.status, 502);
assert(up.every((x) => x.url === 'https://api.anthropic.com/v1/messages'));
answer = null;
assert.deepEqual(logs, []);
assert(!/console\.|env\.ANTHROPIC_API_KEY[^)}]*\bResponse/.test(code));
assert.equal(code.split('env.ANTHROPIC_API_KEY').length - 1, 2);
ok('the key goes into one header to api.anthropic.com; no answer, header, redirect or log carries it');
// a cut answer, and the month
answer = async (q) => {
  const x = await s.fetch(q);
  const half = (await x.text()).split('event: message_delta')[0];
  return new Response(half, { headers: { 'content-type': 'text/event-stream' } });
};
const b0 = await left();
r = await mf.dispatchFetch(...post(body()));
await r.text();
await settle();
assert(b0 - (await left()) > 4e6);
answer = null;
ok('an answer whose end was never seen stays counted at the most it can cost');
let k = 0;
const big = body({ messages: [{ role: 'user', content: [{ type: 'text', text: 'x'.repeat(190000) }] }] });
answer = async (q) => {
  const x = await s.fetch(q);
  return new Response((await x.text()).split('event: message_delta')[0], { headers: { 'content-type': 'text/event-stream' } });
};
for (; ; k++) {
  const x = await mf.dispatchFetch(...post(big));
  const y = await x.text();
  if (x.status === 400) {
    assert.match(y, /usage limits/);
    break;
  }
  assert(k < 40);
}
const calls = up.length;
assert.equal((await mf.dispatchFetch(...post(big))).status, 400);
assert.equal(up.length, calls);
ok('at $2 in a month it stops by itself, after ' + k + ' of the dearest requests, and asks Anthropic nothing more');
const par = await make({ ANTHROPIC_API_KEY: KEY });
const rs = await Promise.all(
  Array.from({ length: 30 }, () =>
    par.dispatchFetch(...post(big)).then(async (x) => {
      await x.text();
      return x.status;
    })
  )
);
assert(rs.filter((x) => x === 200).length > 5 && rs.filter((x) => x === 200).length <= k, String(rs));
const l2 = (await (await par.dispatchFetch('https://claude.internal/ready')).json()).left;
assert(l2 >= 0);
ok('thirty at once can’t get past it either');
answer = null;
// the test door
const at = Date.now() + 3600000;
mf = await make({ ANTHROPIC_API_KEY: KEY, TEST_HASH: HASH, TEST_UNTIL: String(at) });
const door = await mf.getWorker('gym-claude');
const go = (w, b = body()) =>
  door.fetch('https://gym-claude.x.workers.dev/v1/messages', { method: 'POST', headers: w ? { 'x-test': w } : {}, body: b });
assert.equal((await go('')).status, 404);
assert.equal((await go(HASH)).status, 404);
assert.equal((await go(WORD.toUpperCase())).status, 404);
r = await go(WORD);
assert.equal(r.status, 200);
await r.text();
await settle();
assert.equal(await left(), 2e9);
ok('the test door opens only for the random word, and counts in its own pot');
answer = async (q) => {
  const x = await s.fetch(q);
  return new Response((await x.text()).split('event: message_delta')[0], { headers: { 'content-type': 'text/event-stream' } });
};
const dear = JSON.stringify({ ...JSON.parse(big), model: 'claude-sonnet-5-6' });
let j = 0;
for (; ; j++) {
  const x = await go(WORD, dear);
  await x.text();
  if (x.status === 400) break;
  assert(j < 40);
}
assert(j >= 15 && j <= 20, String(j));
assert.equal(await left(), 2e9);
answer = null;
ok('all test rounds together stop at $10, after ' + j + ' of the dearest Sonnet requests');
for (const v of [
  {},
  { TEST_HASH: HASH },
  { TEST_HASH: HASH, TEST_UNTIL: String(Date.now() - 1) },
  { TEST_HASH: '', TEST_UNTIL: String(at) },
  { TEST_HASH: crypto.createHash('sha256').update('').digest('hex').slice(0, 63), TEST_UNTIL: String(at) }
]) {
  const m = await make({ ANTHROPIC_API_KEY: KEY, ...v });
  assert.equal(
    (await (await m.getWorker('gym-claude')).fetch('https://gym-claude.x.workers.dev/ready', { headers: { 'x-test': WORD } }))
      .status,
    404
  );
}
ok('without the two values, or after the time, the door is shut also for the right word');
mf = await make({});
assert.equal((await mf.dispatchFetch('https://claude.internal/ready')).status, 401);
ok('without a key it says so');
process.exit(0);
