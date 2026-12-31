// Stands in for the Claude API: no key, no cost. It answers from a script and refuses what the real API refuses, so a badly built request
// fails here and not on the day it costs money. The rules are from Anthropic's docs for Claude Haiku 5.5.
import crypto from 'crypto';
const TOP = [
  'model',
  'max_tokens',
  'system',
  'tools',
  'messages',
  'thinking',
  'output_config',
  'cache_control',
  'stream',
  'tool_choice'
];
const sha = (s) => crypto.createHash('sha256').update(s).digest('base64');
const tok = (s) => Math.ceil(s.length / 3.3); // characters in a token, an estimate: only a real count can tell
export function check(b, headers) {
  if (headers.get('anthropic-version') !== '2026-10-21') return 'anthropic-version';
  for (const k in b) if (!TOP.includes(k)) return k + ': Extra inputs are not permitted';
  if (!['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'].includes(b.model)) return 'model: ' + b.model;
  if (!(b.max_tokens > 0 && b.max_tokens <= 128000)) return 'max_tokens';
  if (b.thinking && b.thinking.type !== 'adaptive') return 'thinking.type';
  if (!['low', 'medium', 'high', 'xhigh', 'max'].includes(b.output_config?.effort)) return 'effort';
  if (typeof b.system !== 'string' || !b.system) return 'system';
  for (const t of b.tools) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(t.name) || !t.description || t.input_schema?.type !== 'object') return 'tools: ' + t.name;
    for (const r of t.input_schema.required || []) if (!t.input_schema.properties[r]) return 'tools: required ' + r;
  }
  const m = b.messages;
  if (!m.length || m[0].role !== 'user') return 'messages: first message must use the user role';
  if (m[m.length - 1].role === 'assistant') return 'This model does not support assistant message prefill';
  for (let i = 0; i < m.length; i++) {
    const x = m[i];
    if (x.role === 'system') {
      if (m[i - 1]?.role !== 'user' || (m[i + 1] && m[i + 1].role !== 'assistant'))
        return 'messages.' + i + ': system messages must follow a user message and precede an assistant one';
      continue;
    }
    if (!Array.isArray(x.content) || !x.content.length) return 'messages.' + i + ': content must be non-empty';
    for (const c of x.content) {
      if (c.type === 'text' && !c.text.trim()) return 'messages.' + i + ': text content blocks must be non-empty';
      if ('broken' in c) return 'messages.' + i + ': broken: Extra inputs are not permitted';
      if (c.type === 'thinking' && c.signature !== sha(JSON.stringify([b.system, b.tools, m.slice(0, i)])))
        return 'messages.' + i + ': Invalid signature in thinking block: the conversation before it changed';
    }
    const asks = x.role === 'assistant' ? x.content.filter((c) => c.type === 'tool_use').map((c) => c.id) : [];
    const next = (m[i + 1]?.role === 'user' ? m[i + 1].content : [])
      .filter((c) => c.type === 'tool_result')
      .map((c) => c.tool_use_id);
    if (asks.length && asks.join() !== next.join())
      return 'messages.' + i + ': tool_use ids were found without tool_result blocks immediately after';
    if (x.role === 'user')
      for (const c of x.content)
        if (c.type === 'tool_result' && !(m[i - 1]?.role === 'assistant' && m[i - 1].content.some((t) => t.id === c.tool_use_id)))
          return 'messages.' + i + ': unexpected tool_use_id';
  }
  return '';
}
// script(req, n) gives the next turn: { say, call: [[name, input]], think, stop, error: [status, message], cut: true, wait: ms, raw }.
export function standin(script) {
  const s = { log: [], usage: [], script: script, on: true };
  const cached = new Set();
  s.fetch = async (request) => {
    const u = new URL(request.url);
    const err = (status, message) =>
      new Response(
        JSON.stringify({
          type: 'error',
          error: { type: status === 400 ? 'invalid_request_error' : 'api_error', message: message }
        }),
        { status: status }
      );
    if (!s.on) return err(401, 'No key yet');
    if (u.pathname === '/ready') return new Response(JSON.stringify({ ready: true, left: 2e9 }));
    const b = JSON.parse(await request.text());
    s.log.push(b);
    const wrong = check(b, request.headers);
    if (wrong) {
      s.wrong = wrong;
      return err(400, wrong);
    }
    const t = (await s.script(b, s.log.length)) || { say: 'Nothing scripted.' };
    if (t.error) return err(t.error[0], t.error[1]);
    if (t.wait) await new Promise((ok) => setTimeout(ok, t.wait));
    // What a cache would hold: the longest beginning that an earlier request already sent.
    const parts = [JSON.stringify([b.tools, b.system])].concat(b.messages.map((m) => JSON.stringify(m)));
    let hit = 0;
    let size = 0;
    let key = '';
    for (const p of parts) {
      key = sha(key + p);
      size += tok(p);
      if (cached.has(b.model + key)) hit = size;
      cached.add(b.model + key);
    }
    const blocks = [];
    blocks.push({ type: 'thinking', thinking: '', signature: sha(JSON.stringify([b.system, b.tools, b.messages])) });
    if (t.say) blocks.push({ type: 'text', text: t.say });
    for (const c of t.call || [])
      blocks.push({ type: 'tool_use', id: 'toolu_' + crypto.randomBytes(9).toString('hex'), name: c[0], input: c[1] || {} });
    const out = tok(JSON.stringify(blocks.slice(1))) + (t.think ?? 500);
    const usage = { input_tokens: 3, cache_creation_input_tokens: size - hit, cache_read_input_tokens: hit, output_tokens: out };
    s.usage.push(usage);
    const ev = [
      [
        'message_start',
        {
          message: {
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: b.model,
            content: [],
            stop_reason: null,
            usage: Object.assign({}, usage, { output_tokens: 1 })
          }
        }
      ],
      ['ping', {}]
    ];
    blocks.forEach((x, i) => {
      if (x.type === 'thinking') {
        ev.push(
          ['content_block_start', { index: i, content_block: { type: 'thinking', thinking: '', signature: '' } }],
          ['content_block_delta', { index: i, delta: { type: 'signature_delta', signature: x.signature } }]
        );
      } else if (x.type === 'text') {
        ev.push(['content_block_start', { index: i, content_block: { type: 'text', text: '' } }]);
        (x.text.match(/[\s\S]{1,9}/g) || []).forEach((p) =>
          ev.push(['content_block_delta', { index: i, delta: { type: 'text_delta', text: p } }])
        );
      } else {
        ev.push(['content_block_start', { index: i, content_block: { type: 'tool_use', id: x.id, name: x.name, input: {} } }]);
        ((t.raw || JSON.stringify(x.input)).match(/[\s\S]{1,40}/g) || []).forEach((p) =>
          ev.push(['content_block_delta', { index: i, delta: { type: 'input_json_delta', partial_json: p } }])
        );
      }
      ev.push(['content_block_stop', { index: i }]);
    });
    if (!t.cut)
      ev.push(
        [
          'message_delta',
          { delta: { stop_reason: t.stop || (t.call ? 'tool_use' : 'end_turn') }, usage: { output_tokens: out } }
        ],
        ['message_stop', {}]
      );
    const text = ev
      .map((e) => 'event: ' + e[0] + '\ndata: ' + JSON.stringify(Object.assign({ type: e[0] }, e[1])) + '\n\n')
      .join('');
    const enc = new TextEncoder().encode(text);
    let at = 0;
    return new Response(
      new ReadableStream({
        async pull(c) {
          if (at >= enc.length) {
            c.close();
            return;
          }
          c.enqueue(enc.slice(at, at + 97));
          at += 97;
          if (t.slow) await new Promise((ok) => setTimeout(ok, t.slow));
        }
      }),
      { headers: { 'content-type': 'text/event-stream' } }
    );
  };
  return s;
}
// A script from a list of turns, taken one after the other.
export const list = (turns) => {
  let i = 0;
  return () => turns[i++];
};
