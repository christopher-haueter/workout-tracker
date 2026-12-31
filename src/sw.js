// Raise the CACHE number when app.js needs something new from rules.js, so both files change together.
// The guest demo under /demo is not in this list, so it always comes from the network and never mixes with the app's shell.
// Keeps the app shell available offline. It never touches /api, /mcp or the sign-in endpoints, and it leaves
// other apps on this address and their caches alone.
const CACHE = 'shell-v20';
const FILES = ['/', '/app.js', '/rules.js', '/map.js', '/shot.js', '/talk.js', '/manifest.webmanifest', '/icon.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || FILES.indexOf(u.pathname) < 0) return;
  e.respondWith(
    caches.open(CACHE).then((c) =>
      c.match(u.pathname).then((hit) => {
        const fresh = fetch(u.pathname, { cache: 'no-store' }).then((r) => {
          if (r.ok) c.put(u.pathname, r.clone());
          return r;
        });
        if (!hit) return fresh;
        fresh.catch(() => {});
        return hit;
      })
    )
  );
});
// Alerts from the server. Safari can also show them without this code; what is shown here replaces that with the same text.
self.addEventListener('push', (e) => {
  let n = {};
  try {
    n = e.data.json().notification || {};
  } catch (err) {
    /* shown with the app's name only */
  }
  e.waitUntil(
    self.registration.showNotification(n.title || 'Strength', {
      body: n.body || '',
      tag: n.tag || 'gym',
      renotify: true,
      icon: '/icon.png'
    })
  );
});
// A tap opens the app, or brings it forward when it is already open. The guest demo is left alone.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
      const c = cs.find((x) => new URL(x.url).pathname === '/');
      return c ? c.focus() : self.clients.openWindow('/');
    })
  );
});
