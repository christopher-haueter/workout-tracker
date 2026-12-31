// npm start: the whole app on this computer, with a made-up log. Everything is in memory, and nothing leaves the computer.
// You are signed in as t@example.com. Claude, the photo models, Google Calendar and push services are not connected.
import http from 'node:http';
import { start, JWT } from '../test/support/app.mjs';
import { fill } from '../test/support/log.mjs';

const now = new Date().toISOString();
const app = await start(now);
await fill(app, 24, now.slice(0, 10), { metres: 4 });

const PORT = Number(process.env.PORT) || 8788;
const server = http.createServer(async (req, res) => {
  try {
    const parts = [];
    for await (const part of req) parts.push(part);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) headers.set(name, String(value));
    // What Cloudflare Access adds for somebody who is signed in.
    headers.set('Cf-Access-Jwt-Assertion', JWT);
    const answer = await app.mf.dispatchFetch('http://' + req.headers.host + req.url, {
      method: req.method,
      headers,
      body: parts.length ? Buffer.concat(parts) : undefined,
      redirect: 'manual'
    });
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    if (answer.body) for await (const part of answer.body) res.write(part);
    res.end();
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('The app:  http://localhost:' + PORT + '/');
  console.log('The demo: http://localhost:' + PORT + '/demo');
});
