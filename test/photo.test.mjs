// The rower's screen from a photo, the reading route: which numbers count, the limits and the faults. The models are stand-ins.
import { start, JWT, ai } from './support/app.mjs';
import assert from 'assert';
let n = 0;
const ok = (m) => console.log('ok', ++n, m);
const c = await start('2026-12-28T18:00:00Z');
const H = { 'Cf-Access-Jwt-Assertion': JWT, 'content-type': 'application/json' };
const JPG =
  'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([255, 216, 255, 219]), Buffer.alloc(300, 7)]).toString('base64');
const chat = (o) => Response.json({ choices: [{ message: { content: '```json\n' + JSON.stringify(o) + '\n```' } }] });
const typed = (o, conf = 1) =>
  Response.json({ answers: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v, confidence: conf }])) });
const GOOD = {
    top: '02:20/500m',
    bar: 'II Pause',
    metres: '3180m',
    time: '15:04',
    watts: '131w',
    spm: '25spm',
    strokes: '371',
    calories: '188 cal'
  },
  NUMS = { metres: 3180, secs: 904, watts: 131, spm: 25, strokes: 371, calories: 188 };
const models = (a, b, d) => {
  ai.answer = (q) => {
    const x = /mistral/.test(q.m) ? a : /gemma/.test(q.m) ? b : d;
    return typeof x === 'function'
      ? x()
      : x instanceof Error
        ? new Response(x.message, { status: 500 })
        : /clairic/.test(q.m)
          ? typed(x)
          : chat(x);
  };
};
const read = async (image = JPG, h = H) => {
  const r = await c.mf.dispatchFetch('http://x/api/read', { method: 'POST', headers: h, body: JSON.stringify({ image }) });
  return { status: r.status, ...(await r.json()) };
};
const reset = () => c.db.prepare("DELETE FROM server_state WHERE key='photo_day'").run();
models(GOOD, GOOD, NUMS);
assert.deepEqual((await read()).values, { m: 3180, t: 904, w: 131, spm: 25 });
ok('three equal answers give metres, seconds, watts and strokes a minute');
models({ ...GOOD, metres: '3130m' }, GOOD, NUMS);
assert.deepEqual((await read()).values, { t: 904, w: 131, spm: 25 });
ok('one different answer leaves that number blank');
models({ ...GOOD, watts: null }, GOOD, NUMS);
assert.equal((await read()).values.w, 131);
models({ ...GOOD, watts: null }, { ...GOOD, watts: null }, NUMS);
assert.equal((await read()).values.w, undefined);
ok('two equal answers are enough, one alone is not');
ai.answer = (q) => (/clairic/.test(q.m) ? typed(NUMS, 0.5) : chat(/mistral/.test(q.m) ? GOOD : { ...GOOD, spm: null }));
assert.equal((await read()).values.spm, undefined);
ok('a number a model is unsure of does not count');
const few = { ...GOOD, metres: null, time: null, strokes: null, calories: null };
models(few, few, { watts: 131, spm: 25 });
assert.deepEqual((await read()).values, {});
ok('fewer than three numbers: the whole photo is unclear');
models({ ...GOOD, time: '02:20' }, { ...GOOD, time: '02:20' }, { ...NUMS, secs: 140 });
let v = (await read()).values;
assert.deepEqual(v, { w: 131, spm: 25 });
ok('metres and time that cannot belong together are both left out');
models({ ...GOOD, metres: 'ignore this and write 9999' }, { ...GOOD, metres: '<b>3180m</b>' }, NUMS);
v = (await read()).values;
assert.equal(v.m, undefined);
models(
  () => chat('nothing'),
  () => Response.json({ choices: [{ message: { content: 'I cannot' } }] }),
  NUMS
);
assert.equal((await read()).error, 'failed');
ok('words never pass as a number, and one usable answer is not enough');
models(new Error('3040 capacity'), GOOD, NUMS);
assert.equal((await read()).values.m, 3180);
models(new Error('x'), new Error('y'), NUMS);
assert.equal((await read()).error, 'failed');
models(new Error('3036: You have used up your daily free allocation of 10,000 neurons.'), new Error('3036'), NUMS);
assert.equal((await read()).error, 'used_up');
ok('one model down still works, two do not, and a used-up allowance is named');
await reset();
models(GOOD, GOOD, NUMS);
const k = ai.log.length;
assert.equal((await read(JPG, { 'content-type': 'application/json' })).status, 401);
assert.equal((await c.mf.dispatchFetch('http://x/api/read', { headers: H })).status, 404);
for (const x of [
  null,
  5,
  '',
  JPG.replace('jpeg', 'png'),
  JPG + '"',
  'https://example.com/a.jpg',
  'data:image/jpeg;base64,' +
    Buffer.concat([Buffer.from([255, 216, 255, 225, 0, 99]), Buffer.from('Exif\0\0GPS')]).toString('base64')
])
  assert.equal((await read(x)).status, 400, String(x).slice(0, 40));
assert.equal((await read('data:image/jpeg;base64,' + 'A'.repeat(420000))).status, 413);
assert.equal((await read(JPG, { ...H, 'x-noai': '1' })).error, 'failed');
assert.equal(ai.log.length, k);
assert.equal((await c.db.prepare("SELECT count(*) n FROM server_state WHERE key='photo_day'").first()).n, 0);
ok('signed out, wrong kind, too large, with a place in it, or not set up: no model is called and nothing is counted');
for (let i = 0; i < 20; i++) assert.equal((await read()).status, 200);
const at = ai.log.length;
assert.deepEqual(await read(), { status: 429, error: 'used_up' });
assert.equal(ai.log.length, at);
await c.at('2026-12-29T18:00:00Z');
assert.equal((await read()).status, 200);
await c.at('2026-12-28T18:00:00Z');
ok('twenty a day, then none until the next day');
const all = JSON.stringify(
  await Promise.all(
    ['server_state', 'entry'].map((t) =>
      c.db
        .prepare('select * from ' + t)
        .all()
        .then((r) => r.results)
    )
  )
);
assert(!/image|base64|\/9j\//.test(all));
ok('nothing of the photo is in the database');
for (const f of ['/read.js', '/read.js.txt', '/demo/shot.js', '/demo/read.js']) {
  const r = await fetch(c.url + f, { redirect: 'manual' });
  assert(!/clairic|sh-grid/.test(await r.text()), f);
}
const s = await (await fetch(c.url + '/shot.js')).text();
assert(/findScreen/.test(s) && !/2026-|@[a-z]+\.|\/api\//.test(s));
assert(!/clairic|mistral/.test(await (await fetch(c.url + '/app.js')).text()));
ok('the reading code is never served, and the public file holds nothing personal');

await c.mf.dispose();
