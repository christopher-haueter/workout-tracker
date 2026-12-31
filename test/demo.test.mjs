// The demo says that its three answers are real, and that the app's own rule leaves the watts blank. Both are checked here.
import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import { fromText, fromTyped, agree } from '../src/read.js';
import { READS, LOGGED, sample } from '../src/demo.js';
import { photo } from '../src/screen.js';

const answers = JSON.parse(fs.readFileSync(new URL('./support/rower-answers.json', import.meta.url), 'utf8'));
const reads = answers.chat.map((x) => fromText(JSON.stringify(x.answer))).concat(fromTyped(answers.typed.answers));
for (const k of Object.keys(READS))
  assert.deepEqual(
    reads.map((r) => r[k]),
    READS[k],
    k
  );
assert.deepEqual(agree(reads), LOGGED);
console.log('ok 1 the app’s rule makes the same of the answers: no watts');

const picture = crypto.createHash('sha256').update(photo().data).digest('hex');
assert(answers.picture === picture);
console.log('ok 2 the picture on screen is the one that was read');

for (let day = 0; day < 400; day++) {
  const log = sample(+new Date(2027, 0, 1 + day, (day * 7) % 24, 30));
  assert.equal(Object.keys(log.program).length, 1);
  const rows = Object.values(log.entry)
    .filter((e) => e.kind === 'row')
    .map((e) => JSON.parse(e.data));
  assert(rows.length > 20 && rows.every((x) => x.m > 2300 && x.m < LOGGED.m && x.w > 100 && x.w < 186), String(day));
}
console.log('ok 3 the made-up log holds together on 400 opening days');
