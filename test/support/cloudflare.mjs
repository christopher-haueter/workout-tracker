// A small stand-in for the parts of Miniflare that app.mjs uses, so the server tests run with plain Node: D1 on node:sqlite,
// Workers as ES modules, Durable Objects with SQLite and an alarm. It is not workerd: CPU limits, real D1 limits and streaming over HTTP are not tested here.
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { pathToFileURL } from 'url';
const plain = (r) => (r ? Object.assign({}, r) : r);
const val = (v) =>
  v === undefined
    ? (() => {
        throw new Error('D1_TYPE_ERROR: undefined');
      })()
    : typeof v === 'boolean'
      ? Number(v)
      : v;
export const queries = { n: 0 };
class D1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
  }
  prepare(sql) {
    return new Stmt(this, sql, []);
  }
  async batch(list) {
    queries.calls = (queries.calls || 0) + 1;
    const out = [];
    this.db.exec('BEGIN');
    try {
      for (const s of list) out.push(s._go());
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return out;
  }
}
class Stmt {
  constructor(d, sql, args) {
    this.d = d;
    this.sql = sql;
    this.args = args;
  }
  bind(...a) {
    return new Stmt(this.d, this.sql, a.map(val));
  }
  _go() {
    queries.n += 1;
    let st;
    try {
      st = this.d.db.prepare(this.sql);
    } catch (e) {
      throw new Error('D1_ERROR: ' + e.message);
    }
    // ?1, ?2 are bound by their number
    const max = Math.max(0, ...[...this.sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])));
    if (max && max !== this.args.length && this.args.length < max)
      throw new Error('D1_ERROR: Wrong number of parameter bindings');
    let a = this.args;
    if (max) {
      const o = {};
      for (let i = 1; i <= max; i++) o['?' + i] = this.args[i - 1];
      a = [o];
    }
    try {
      if (st.columns().length) {
        const rows = st.all(...a).map(plain);
        return { results: rows, success: true, meta: { changes: 0 } };
      }
      const r = st.run(...a);
      return { results: [], success: true, meta: { changes: Number(r.changes) } };
    } catch (e) {
      throw new Error('D1_ERROR: ' + e.message);
    }
  }
  async run() {
    queries.calls = (queries.calls || 0) + 1;
    return this._go();
  }
  async all() {
    queries.calls = (queries.calls || 0) + 1;
    return this._go();
  }
  async first(c) {
    queries.calls = (queries.calls || 0) + 1;
    const r = this._go().results[0];
    return r ? (c ? r[c] : r) : null;
  }
}
let seq = 0;
async function load(mods, out) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf' + ++seq + '-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  // Each Worker's fetch goes to its own outbound service, handed to its modules like the clock.
  (globalThis.__mf || (globalThis.__mf = {}))[seq] = out
    ? async (u, i) => out(new Request(u, i))
    : async () => new Response('blocked', { status: 503 });
  fs.writeFileSync(path.join(dir, 'net.js'), 'const f = globalThis.__mf[' + seq + ']; export { f as fetch };');
  for (const m of mods) {
    if (m.type === 'Text')
      fs.writeFileSync(path.join(dir, m.path + '.mjs'), 'export default ' + JSON.stringify(m.contents) + ';');
    else if (m.path === 'shift.js')
      fs.writeFileSync(
        path.join(dir, m.path),
        'const D = globalThis.Date; const o = () => globalThis.__off || 0; class S extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + o()); } static now() { return D.now() + o(); } } export { S as Date };'
      );
    // All Workers share this process, so the shifted clock is handed to each module instead of replacing the global one.
    else
      fs.writeFileSync(
        path.join(dir, m.path),
        "import { fetch } from './net.js';" +
          (mods.some((x) => x.path === 'shift.js') ? "import { Date } from './shift.js';" : '') +
          m.contents.replace(/import '\.\/shift\.js';/, '').replace(/(from |import )'(\.\/[^']+\.(?:html|txt))'/g, "$1'$2.mjs'")
      );
  }
  return import(pathToFileURL(path.join(dir, mods[0].path)).href);
}
export class Miniflare {
  constructor(o) {
    this.o = o;
    this.w = {};
    this.ready = this.boot();
    this.jobs = new Set();
  }
  async boot() {
    for (const w of this.o.workers) {
      const x = (this.w[w.name] = { w: w, dbs: {}, objs: {} });
      x.mod = await load(w.modules, w.outboundService);
      (w.d1Databases || []).forEach((n) => {
        x.dbs[n] = new D1();
      });
    }
    for (const n in this.w) {
      const x = this.w[n];
      const env = Object.assign({}, x.w.bindings, x.dbs);
      for (const b in x.w.durableObjects || {}) env[b] = this.space(x.w.durableObjects[b], n);
      for (const b in x.w.serviceBindings || {}) {
        const f = x.w.serviceBindings[b];
        env[b] = {
          fetch: async (u, i) => {
            return typeof f === 'function'
              ? f(new Request(u, i))
              : f.entrypoint
                ? new this.w[f.name].mod[f.entrypoint](this.ctx(), this.w[f.name].env).fetch(new Request(u, i))
                : this.call(f, new Request(u, i));
          }
        };
      }
      x.env = env;
    }
    this.server = http.createServer(async (q, s) => {
      const parts = [];
      for await (const c of q) parts.push(c);
      const h = new Headers();
      for (const k in q.headers) h.set(k, String(q.headers[k]));
      const r = await this.dispatchFetch('http://' + q.headers.host + q.url, {
        method: q.method,
        headers: h,
        body: parts.length ? Buffer.concat(parts) : undefined
      });
      s.writeHead(r.status, Object.fromEntries(r.headers));
      if (r.body) for await (const c of r.body) s.write(c);
      s.end();
    });
    await new Promise((ok) => this.server.listen(0, '127.0.0.1', ok));
    return new URL('http://127.0.0.1:' + this.server.address().port);
  }
  space(cfg, me) {
    const at = cfg.scriptName || me;
    return {
      idFromName: (n) => n,
      get: (n) => {
        const x = this.w[at];
        const key = cfg.className + ':' + n;
        const make = () => {
          if (x.objs[key]) return x.objs[key];
          const db = new DatabaseSync(':memory:');
          let alarm = null;
          const ctx = {
            storage: {
              sql: {
                exec: (sql, ...a) => {
                  const st = db.prepare(sql);
                  if (/\?\d/.test(sql)) {
                    const o = {};
                    a.forEach((v, i) => {
                      if (sql.includes('?' + (i + 1))) o['?' + (i + 1)] = v;
                    });
                    a = [o];
                  }
                  const rows = st.columns().length ? st.all(...a).map(plain) : (st.run(...a), []);
                  return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() };
                }
              },
              setAlarm: (t) => {
                alarm = Number(t);
              },
              getAlarm: () => alarm,
              deleteAlarm: () => {
                alarm = null;
              },
              transactionSync: (f) => f()
            },
            blockConcurrencyWhile: (f) => f(),
            waitUntil: () => {}
          };
          return (x.objs[key] = new x.mod[cfg.className](ctx, x.env));
        };
        return new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : async (...a) => make()[k](...a)) });
      }
    };
  }
  async call(name, req) {
    const x = this.w[name];
    return x.mod.default.fetch(req, x.env, this.ctx());
  }
  ctx() {
    return {
      waitUntil: (p) => {
        const q = Promise.resolve(p)
          .catch(() => {})
          .finally(() => this.jobs.delete(q));
        this.jobs.add(q);
      },
      passThroughOnException() {}
    };
  }
  async dispatchFetch(u, i) {
    await this.ready;
    const name = this.o.workers[0].name;
    return this.call(name, new Request(u, i));
  }
  async settle() {
    while (this.jobs.size) await Promise.all([...this.jobs]);
  }
  async getD1Database(n, w) {
    await this.ready;
    return this.w[w || this.o.workers[0].name].dbs[n];
  }
  async getWorker(n) {
    await this.ready;
    const x = this.w[n];
    return {
      fetch: (u, i) => this.call(n, new Request(u, i)),
      scheduled: async (e) => {
        const c = [];
        await x.mod.default.scheduled(
          Object.assign({ scheduledTime: Date.now() }, e, e && e.scheduledTime ? { scheduledTime: Number(e.scheduledTime) } : {}),
          x.env,
          { waitUntil: (p) => c.push(p) }
        );
        await Promise.allSettled(c);
        return { outcome: 'ok' };
      }
    };
  }
  async getDurableObjectNamespace(b, w) {
    await this.ready;
    return this.space(this.w[w].w.durableObjects[b], w);
  }
  async dispose() {
    this.server.close();
    this.server.closeAllConnections();
  }
}
