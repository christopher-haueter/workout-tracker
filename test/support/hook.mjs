// Loaded before every test (node --import): hands over the stand-ins for Cloudflare's parts, so nothing has to be installed.
import { registerHooks } from 'node:module';
registerHooks({
  resolve(s, c, next) {
    if (s === 'miniflare') return { url: new URL('./cloudflare.mjs', import.meta.url).href, shortCircuit: true };
    if (s === 'cloudflare:workers')
      return {
        url: 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }',
        shortCircuit: true
      };
    return next(s, c);
  }
});
