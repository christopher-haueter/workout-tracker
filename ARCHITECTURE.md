# How it's built

Plain JavaScript, no framework and no packages. The files in `src/` are what the phone and the server run.

## The parts

| Part | What it does |
|---|---|
| `src/worker.js` | The main Worker: serves the app, the demo, `/api` and the connector |
| `src/app.js`, `app.html`, `sw.js` | The app on the phone. It keeps its data in IndexedDB and opens without a signal |
| `src/rules.js` | Weights, weeks and planned days. Shared by the phone and the server. The food rules in it are only for the connector |
| `src/map.js`, `shot.js`, `talk.js` | The strength map, the rower photo and the chat. Each loads by itself, so a fault in one can't stop a workout |
| `src/mcp.js`, `oauth.js` | The Claude connector and its sign-in |
| `src/chat.js` | The chat inside the app: what Claude is told, its tools and the spending limit |
| `src/gcal.js`, `alerts.js` | The calendar link, and what to remind of |
| `src/read.js` | Reads the rower's screen from a photo |
| `src/uselog.js`, `usage.js` | How the app is used, and visits to the demo |
| `src/demo.js`, `screen.js` | The demo: its opening, the made-up log and the drawn rower's screen |
| `workers/claude.js` | Holds the Claude API key and has the last word on spending |
| `workers/alerts.js` | Sends the notifications (Web Push) and holds their keys |
| `workers/usage.js` | Counts demo visits, without names, cookies or IP addresses |

The three small Workers have no public address. Only the main one can call them. So the API key and the push keys never sit where the public site runs.

## How data moves

- **Sync:** each set, goal or setting is a row with its own time. The phone sends what changed and asks for what is newer than its last number. The newest change to a row wins.
- **Plans:** a plan is data: exercises, rep ranges, rests and steps. A plan from Claude is stored as pending. Only the app's Approve button makes it active, and neither the connector nor the chat can reach that route.
- **Calendar:** Google calls `/gcal/hook` when something changed. The call carries no detail, so it only starts a sync. A check every 15 minutes covers calls that never came.
- **Chat:** before a message goes out, the most it can cost is held back from the month's limit. The real cost replaces it afterwards. The key's own Worker counts again by itself.
- **Pain:** words that sound like an injury or an emergency are caught by the app's own list. An emergency gets a fixed answer before any model is asked.

## Who gets in

- **The app:** Cloudflare Access signs the owner in. The Worker checks the signature, the audience, the end time and the email itself on every `/api` call. A write must also be JSON and come from the app's own pages.
- **The connector:** its own small OAuth server in front of the same sign-in. It accepts only Claude's callback addresses and needs PKCE. Tokens are stored as hashes. Access lasts an hour and can be renewed for 30 days.
- **The calendar hook:** answers only to the secret of the current channel.
- **The demo:** the same app code under `/demo`, with its own storage. It never syncs, and its page may contact nothing but the visit counter.
- **Personal values:** they live in the database, never in a file that visitors can load.

## Running your own

This copy has no deploy script, and I haven't deployed it from here. The Worker needs:

| Name | What it is |
|---|---|
| `DB` | A D1 database made with `schema.sql` |
| `TEAM_DOMAIN`, `API_AUD`, `ALLOWED_EMAIL` | Cloudflare Access: the team's address, the audience of the application over `/api`, and the one email that may sign in |
| `ACCESS_CLIENT_ID`, `ACCESS_CLIENT_SECRET` | An OIDC application in Access, for the connector |
| `AI` | Workers AI, for the rower photo. Optional |
| `ALERTS`, `USAGE` | The Durable Objects of `workers/alerts.js` and `workers/usage.js` |
| `CLAUDE` | A service binding to `Chat` in `workers/claude.js`, which has the secret `ANTHROPIC_API_KEY` and the Durable Object `METER`. Optional |
| `CAL_PLACE`, `CAL_MINUTES` | Where a gym event takes place and how long it lasts. Optional |

`worker.js` imports the phone's files as text, as `app.js.txt` and so on, so a deploy uploads each one under both names. It also needs a cron trigger every 15 minutes. In `workers/alerts.js`, `SUBJECT` is the app's own address.

## Tests

`npm test` runs the server's tests on plain Node. `test/support/cloudflare.mjs` stands in for D1, Durable Objects and Workers, and `test/support/claude.mjs` for the Claude API. `test/graded` holds the 30 conversations and the grader. Here they run with scripted answers, good and bad ones, to check the grader itself.
