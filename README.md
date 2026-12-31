# Workout tracker

It's the gym app I use. It plans each session, works without a signal, follows my Google Calendar and connects to Claude.

[Try the demo](https://gym.christopherhaueter.com/demo?from=github) or read [how it works](https://christopherhaueter.com/workout-tracker/?from=github). The demo runs in your browser with a made-up log. No AI runs there: it replays what three models really answered to a drawn picture.

## What's interesting in it

- **The rower's screen from a photo:** three AI models each read the numbers. One counts only if two agree and none differs. Otherwise it stays blank and I type it in. The demo opens on one where a reflection hides the watts. ([src/read.js](src/read.js))
- **A calendar that works both ways:** the calendar decides when, the app decides what. Drag a gym event to another day and the session moves with it. ([src/gcal.js](src/gcal.js))
- **Claude can read the log and suggest a plan:** in the Claude app through a connector, or in the gym app through a chat. Neither has a way to switch a plan on. ([src/mcp.js](src/mcp.js), [src/chat.js](src/chat.js))
- **The chat was tested first:** 30 made-up conversations, three times each, with Claude Haiku 5.5. It ignored every order hidden in a note. Two of the 90 missed: one plan was cut off, and one answer ran two words too long. ([test/graded](test/graded))
- **It works offline:** every tap is saved on the phone first and synced later. ([src/app.js](src/app.js))
- **A strength map:** it shows which muscles the last weeks trained, and which lifts are going up. ([src/map.js](src/map.js))

Claude can write a plan, but fixed rules in [src/rules.js](src/rules.js) turn it into the day's weights. The phone and the server use the same file.

**Made up:** the starting plan, the log and everyone in the tests. This is a copy of the code behind my app, without my own details and settings.

**Who did what:** AI coding agents suggested much of the approach and wrote the code and the tests. I set what the app had to do: work offline, follow my calendar both ways, read my rower's screen, and talk the plan through. I chose the chat's model and its limit of $2 a month, and I decide what goes live.

## Run it

Needs Node 22.18 or later. There is nothing to install.

```
npm test
npm start
```

`npm start` opens the whole app at `http://localhost:8788` with a made-up log, and the demo at `/demo`. Everything stays in memory. Claude, the photo models, Google Calendar and notifications aren't connected there.

It runs on Cloudflare: a Worker, a D1 database and three small Workers beside it. [ARCHITECTURE.md](ARCHITECTURE.md) has the parts, the settings and how sign-in works.

## What it doesn't do

- It's built for one person. There are no accounts.
- It has no food screen. Claude can still log what I eat through the connector, so the code for that is on the server and in the shared rules.
- The server checks that a plan is well formed, not that it's good training.
- The rules see reps, effort and days off. They can't judge form.
- The photo reader has been tried on three real photos of one kind of rower.
- The tests here use small stand-ins for Cloudflare, Google and Claude. The browser tests need more tools and aren't included.
- There's no script to deploy it.
