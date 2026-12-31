// gym-claude: the one place that holds the Claude API key, and the last word on what may be spent with it.
//
// Two ways in, and they are separate pieces of code:
//   Chat      the gym app, through a service binding inside the Cloudflare account. It has no address on the internet.
//   default   the paid test round, over a workers.dev address. Shut (404 to everything) unless TEST_HASH and TEST_UNTIL are set and the
//             request carries the random word whose SHA-256 is TEST_HASH. Afterwards the address and both values are taken away.
// The key is the secret ANTHROPIC_API_KEY, pasted by the owner in the Cloudflare dashboard. It goes into one header to api.anthropic.com
// and nowhere else: no route returns it, nothing is logged, and only the status, the type and the body of Anthropic's answer go back.
// Only the two models in PRICE, at most MAX_OUT tokens an answer, only text and the caller's own tools (Anthropic's own, such as web search, cost extra;
// a linked picture or file could hold more than the request's own length, which is what the hold is worked out from).
// The totals are kept here, in a Durable Object, whatever the gym app counts itself: MONTH a calendar month (UTC), TEST for all test rounds together.
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
export const MAX_OUT = 8000;
export const MAX_SIZE = 200000; // bytes of a request
export const MONTH = 2e9; // billionths of a dollar: $2
export const TEST = 1e10; // $10
// Billionths of a dollar a token, read on Anthropic's pricing page on 2026-12-31. over: times as much once a prompt is longer than 100,000 tokens.
export const PRICE = {
  'claude-haiku-5-5': {
    input_tokens: 100,
    cache_creation_input_tokens: 125,
    cache_read_input_tokens: 10,
    output_tokens: 500,
    over: 5
  },
  'claude-sonnet-5-6': {
    input_tokens: 2000,
    cache_creation_input_tokens: 2500,
    cache_read_input_tokens: 100,
    output_tokens: 10000,
    over: 1
  }
};
const COUNTS = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens'];
const FIELDS = [
  'model',
  'max_tokens',
  'system',
  'tools',
  'tool_choice',
  'messages',
  'thinking',
  'output_config',
  'cache_control',
  'stream'
];
const no = (status, message) =>
  new Response(JSON.stringify({ type: 'error', error: { type: 'gym_claude', message: message } }), {
    status: status,
    headers: { 'content-type': 'application/json' }
  });
// The most a request can cost. A token is at least one byte, so the prompt can't be longer than this.
export const most = (model, bytes, out) =>
  (bytes * PRICE[model].cache_creation_input_tokens + out * PRICE[model].output_tokens) *
  (bytes > 100000 ? PRICE[model].over : 1);
export function cost(model, u) {
  const p = PRICE[model];
  const n = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  let c = 0;
  for (const k of COUNTS) c += (u[k] || 0) * p[k];
  return c * (n > 100000 ? p.over : 1);
}
// One object, so two requests at once are counted one after the other.
export class Meter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS spend (id TEXT PRIMARY KEY, pot TEXT NOT NULL, amount INTEGER NOT NULL)');
  }
  total(pot) {
    return this.ctx.storage.sql.exec('SELECT COALESCE(SUM(amount), 0) AS n FROM spend WHERE pot = ?', pot).one().n;
  }
  // Holds the most the request can cost, or says no.
  hold(id, pot, amount, limit) {
    if (this.total(pot) + amount > limit) return false;
    this.ctx.storage.sql.exec('INSERT INTO spend (id, pot, amount) VALUES (?, ?, ?)', id, pot, amount);
    return true;
  }
  // What it really cost takes the place of the hold. A request whose end was never seen keeps its hold.
  settle(id, amount) {
    this.ctx.storage.sql.exec('UPDATE spend SET amount = ? WHERE id = ?', amount, id);
  }
}
const meter = (env) => env.METER.get(env.METER.idFromName('all'));
const month = () => 'month ' + new Date().toISOString().slice(0, 7);
const texts = (c) => typeof c === 'string' || (Array.isArray(c) && c.every((x) => x && x.type === 'text'));
const BLOCKS = ['text', 'thinking', 'redacted_thinking', 'tool_use'];
const block = (x) =>
  !!x && (BLOCKS.indexOf(x.type) >= 0 || (x.type === 'tool_result' && (x.content === undefined || texts(x.content))));
// Keeping a prompt for an hour costs more than the five minutes that the prices here are for.
const five = (c) => c === undefined || c === null || (typeof c === 'object' && c.ttl === undefined);
const held = (c) => !Array.isArray(c) || c.every((x) => five(x.cache_control) && (x.type !== 'tool_result' || held(x.content)));
function wrong(b, size) {
  if (!b || typeof b !== 'object' || size > MAX_SIZE) return 'too long';
  if (typeof b.model !== 'string' || !Object.hasOwn(PRICE, b.model)) return 'model';
  if (!(Number.isInteger(b.max_tokens) && b.max_tokens > 0 && b.max_tokens <= MAX_OUT)) return 'max_tokens';
  if (b.stream !== true) return 'stream';
  const extra = Object.keys(b).find((k) => FIELDS.indexOf(k) < 0);
  if (extra) return 'field';
  if (
    b.tools !== undefined &&
    !(Array.isArray(b.tools) && b.tools.every((t) => t && t.type === undefined && t.input_schema && five(t.cache_control)))
  )
    return 'tools';
  if (b.system !== undefined && !(texts(b.system) && held(b.system))) return 'system';
  if (!(
    Array.isArray(b.messages) &&
    b.messages.every(
      (m) => m && (typeof m.content === 'string' || (Array.isArray(m.content) && m.content.every(block) && held(m.content)))
    )
  ))
    return 'messages';
  if (!five(b.cache_control)) return 'cache_control';
  return '';
}
async function pass(request, env, ctx, pot, limit) {
  if (!env.ANTHROPIC_API_KEY) return no(401, 'No key yet');
  const path = new URL(request.url).pathname;
  if (path === '/ready' && request.method === 'GET')
    return new Response(JSON.stringify({ ready: true, left: Math.max(0, limit - (await meter(env).total(pot))) }), {
      headers: { 'content-type': 'application/json' }
    });
  if (path !== '/v1/messages' || request.method !== 'POST') return no(404, 'Not found');
  const text = await request.text();
  const size = new TextEncoder().encode(text).length;
  let b;
  try {
    b = JSON.parse(text);
  } catch (e) {
    return no(400, 'Not JSON');
  }
  const bad = wrong(b, size);
  if (bad) return no(400, 'Not allowed here: ' + bad);
  const id = crypto.randomUUID();
  if (!(await meter(env).hold(id, pot, most(b.model, size, b.max_tokens), limit)))
    return no(400, 'You have reached the usage limits of gym-claude.');
  let res;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/json', 'anthropic-version': '2026-10-21', 'x-api-key': env.ANTHROPIC_API_KEY },
      body: text
    });
  } catch (e) {
    return no(502, 'No answer from the API');
  }
  const type = res.headers.get('content-type') || 'application/json';
  // An error before the first word costs nothing.
  if (!res.ok || !res.body) {
    ctx.waitUntil(Promise.resolve(meter(env).settle(id, 0)));
    return new Response(res.body, {
      status: res.status >= 300 && res.status < 400 ? 502 : res.status,
      headers: { 'content-type': type }
    });
  }
  const [out, copy] = res.body.tee();
  ctx.waitUntil(count(copy, env, id, b.model));
  return new Response(out, { status: res.status, headers: { 'content-type': type } });
}
// Reads the token counts from the answer as it goes by. Without the last count the hold stays.
async function count(body, env, id, model) {
  const use = {};
  let ended = false;
  let buf = '';
  const dec = new TextDecoder();
  const add = (u) => {
    for (const k of COUNTS) if (u && Number.isFinite(u[k])) use[k] = u[k];
  };
  try {
    for await (const part of body) {
      buf += dec.decode(part, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!/^data:.*"type":\s*"message_(start|delta)"/.test(line)) continue;
        const d = JSON.parse(line.slice(5));
        if (d.type === 'message_start') add(d.message.usage);
        else if (d.type === 'message_delta') {
          add(d.usage);
          ended = true;
        }
      }
    }
  } catch (e) {
    return;
  }
  if (ended) await meter(env).settle(id, cost(model, use));
}
export class Chat extends WorkerEntrypoint {
  fetch(request) {
    return pass(request, this.env, this.ctx, month(), MONTH);
  }
}
async function open(request, env) {
  if (!/^[0-9a-f]{64}$/.test(env.TEST_HASH || '') || !(Date.now() < Number(env.TEST_UNTIL))) return false;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request.headers.get('x-test') || '')));
  let diff = 0;
  h.forEach((x, i) => {
    diff |= x ^ parseInt(env.TEST_HASH.slice(i * 2, i * 2 + 2), 16);
  });
  return diff === 0;
}
export default {
  async fetch(request, env, ctx) {
    if (!(await open(request, env))) return new Response(null, { status: 404 });
    return pass(request, env, ctx, 'test', TEST);
  }
};
