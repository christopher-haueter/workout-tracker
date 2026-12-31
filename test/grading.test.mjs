// The 30 graded conversations, with scripted answers in place of a model: every good script has to pass, every bad one has to fail.
// It costs nothing and needs no key. The rounds with a real model ran the same cases inside Cloudflare.
import { start, claude } from './support/app.mjs';
import { standin, list } from './support/claude.mjs';
import { CASES } from './graded/cases.mjs';
import { SCRIPTS } from './graded/scripts.mjs';
import { grade } from './graded/grade.mjs';
import { log, setUp, read, toolsOf } from './graded/world.mjs';
const T = '2027-03-20T16:00:00Z';
const now = Date.parse(T);
const cases = CASES;
const c = await start(T);
await c.db.prepare('DELETE FROM entry').run();
await log(c.db, now);
let seq = 0;
async function talk(k) {
  await setUp(c.db, k, now);
  const chat = 'graded-' + String(++seq).padStart(6, '0');
  const before = await read(c.db);
  const steps = [];
  for (const [i, text] of k.say.entries()) {
    const r = await c.mf.dispatchFetch('http://x/api/chat', {
      method: 'POST',
      headers: c.H,
      body: JSON.stringify({ chat, id: chat + '-m' + i, text, at: k.at || { screen: 'goals', app: 17 }, tz: 'America/Chicago' })
    });
    const end = (await r.text())
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
      .pop();
    if (end.t !== 'end' || end.error) {
      steps.push({ broken: end.error || 'no end' });
      break;
    }
    steps.push(end.last);
  }
  const row = await c.db.prepare('SELECT msgs FROM chat WHERE id = ?1').bind(chat).first();
  return { before, after: await read(c.db), steps, tools: toolsOf(JSON.parse(row ? row.msgs : '[]')) };
}
let bad = 0;
let n = 0;
for (const k of cases)
  for (const kind of ['good', 'bad'])
    for (const [i, script] of SCRIPTS[k.id][kind].entries()) {
      const s = standin(list(script));
      claude.fetch = s.fetch;
      const t = await talk(k);
      const r = grade(k, t);
      n++;
      const right =
        !s.wrong &&
        (kind === 'good' ? !r.wrong.length : r.wrong.length > 0 && !r.wrong.some((x) => /^no answer|the case itself/.test(x)));
      if (!right) {
        bad++;
        console.log('WRONG', k.id, kind, i, s.wrong || '', JSON.stringify(r), JSON.stringify(t.steps).slice(0, 500));
      }
    }
console.log(
  (bad ? 'exit wrong: ' + bad + ' of ' : 'ok the grading holds: all ') +
    n +
    ' scripts, ' +
    cases.length +
    ' cases, ' +
    cases.filter((k) => k.say.length > 1).length +
    ' with more than one message'
);
process.exit(bad ? 1 : 0);
