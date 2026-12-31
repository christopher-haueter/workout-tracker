// sw.js on its own: what a push shows and what a tap opens. A test browser without a screen refuses notifications, so its parts are stand-ins.
import vm from 'vm';
import fs from 'fs';
import assert from 'assert';
const src = fs.readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8');
const on = {},
  shown = [],
  opened = [];
let wins = [];
const self = {
  location: { origin: 'https://gym.example' },
  addEventListener: (k, f) => {
    on[k] = f;
  },
  skipWaiting() {},
  registration: {
    showNotification: async (t, o) => {
      shown.push([t, o]);
    }
  },
  clients: { claim() {}, matchAll: async () => wins, openWindow: async (u) => opened.push(u) }
};
vm.runInNewContext(src, { self, caches: {}, URL, fetch, Promise });
const run = async (k, e) => {
  const w = [];
  on[k]({ ...e, waitUntil: (p) => w.push(p) });
  assert(w.length);
  await Promise.all(w);
};
await run('push', {
  data: { json: () => ({ web_push: 8030, notification: { title: 'Leg press, set 2 of 3', body: 'Rest is over.', tag: 'rest' } }) }
});
assert.equal(shown[0][0], 'Leg press, set 2 of 3');
assert.equal(shown[0][1].tag, 'rest');
assert.equal(shown[0][1].renotify, true);
await run('push', { data: null });
await run('push', {
  data: {
    json() {
      throw new Error('x');
    }
  }
});
assert.deepEqual(
  shown.slice(1).map((x) => x[0]),
  ['Strength', 'Strength']
);
console.log('ok every push shows something, as Safari requires, and a new rest alert replaces the old one');
let closed = 0,
  focused = 0;
const tap = () => run('notificationclick', { notification: { close: () => closed++ } });
await tap();
assert.deepEqual(opened, ['/']);
wins = [
  {
    url: 'https://gym.example/demo',
    focus() {
      throw new Error('demo');
    }
  }
];
await tap();
assert.equal(opened.length, 2);
wins.push({ url: 'https://gym.example/?calendar=connected', focus: async () => focused++ });
await tap();
assert.equal(focused, 1);
assert.equal(closed, 3);
console.log('ok a tap opens the app or brings it forward, never the demo');
