# Tabs: open the app, a chat and back, the four tabs

Last pass: 2026-12-29, emulator, the busy company of `scripts/e2e/smooth-company.mjs` (15 agents, 42 decisions,
700 messages and 70 photos in Dirección's chat), on `develop` at #528. **A measurement only: nothing was changed.**
Medians of five plays; load per core 0.03 to 0.34. The emulator drew with the computer's built-in graphics.

It was played as a **noise run**: the same build twice, in turns, ten plays at each speed. Every column came out
quiet, so this computer could have judged a change that day. The two halves' medians differ by at most 88 ms of
wait (opening on the slow phone, 1,238 against 1,150), 10 ms of JavaScript, 1 late frame and 1 MB.

| Step | Wait | Late frames | Frozen | JavaScript | Memory | Views | Requests | Network |
|---|---|---|---|---|---|---|---|---|
| Open from closed | 0.56 s | 4 | 0.05 s | 0.22 s | 129 MB | 276 | 27 | 116 KB |
| Open Dirección's chat | none | 1 | none | 0.49 s | 200 MB | 790 | 34 | 700 KB |
| Back to Equipo | none | 0 | none | 0.10 s | 200 MB | 276 | 18 | 101 KB |
| Scroll Equipo | none | 0 | none | 0.03 s | 185 MB | 276 | 0 | 0 |
| Plan | 0.09 s | 0 | none | 0.07 s | 188 MB | 312 | 18 | 102 KB |
| Empresa | none | 0 | none | 0.11 s | 194 MB | 415 | 16 | 91 KB |
| Scroll Empresa | none | 0 | none | 0.02 s | 194 MB | 415 | 0 | 0 |
| Decisiones | none | 0 | none | 0.11 s | 197 MB | 473 | 19 | 92 KB |

«Wait» is how long a spinner or the grey shapes stayed; «none» means the screen showed what the phone had kept and
no spinner came up. On the slow phone and on the slow network, where they differ from the above:

| Step | Slow phone | Slow network (300 ms a round trip, 1,600 kbit/s) |
|---|---|---|
| Open from closed, wait | 1.24 s | 0.54 s |
| Open Dirección's chat | 2 late frames, 0.48 s of JavaScript | no wait, 0.72 s of JavaScript, 34 requests, 371 to 700 KB |
| Plan, wait | 0.15 s | 0.08 s |

The slow network changes no wait in this flow: since the pieces of 2026-12-24 every one of these screens draws from
what the phone kept and reads again behind it. What the network costs is that reading: 16 to 19 requests and about
100 KB on **every** visit to a tab, 27 on opening, and 34 requests and 700 KB each time the long chat is opened
(2.6 MB and 36 requests the first time, when its photos are not on the phone yet). Two things in those bytes
are worth a look, under «What to fix first».

## What was wrong

Nothing a person waits for on a phone that has opened these screens before. Opening the long chat costs 0.49 s of
JavaScript; it was 1.15 s on the morning of 2026-12-24, before that day's chat pieces.

## What to fix first

1. **A chat nobody opened on that phone yet, on the slow network.** People's phones still wait there (below: 54% of
   a chat's openings showed a wait in the last four days, 10% for a second or more) and this flow cannot see it: the
   emulator has always opened Dirección's chat before. It needs a flow that signs in fresh, or opens a second
   agent's chat, with the slow-network row.
2. **The chat's photos are downloaded again every 50 minutes.** Of 74 openings of the chat that afternoon, the one
   that normally brings 700 KB brought 2.5 to 2.7 MB at 18:12, 19:02, 19:53 and 20:43, each time in two openings in a
   row, and in none of the other 66. That fits the 50 minutes a photo's link is kept (`lib/links.ts`): a new link
   is a new address, and whatever keeps the pictures does not know it is the same photo. Not confirmed in the code.
3. **The same 34 requests bring 371, 535 or 700 KB** from one opening to the next (at the computer's speed 700 in eight plays of ten and 535 in one; on the slow
   network 371 in five, 535 in three and 700 in two), steps of about 165 KB: it looks as if the whole page of 300
   messages comes one, two or three times. Not looked into.
4. **The 16 to 19 requests behind every visit to a tab.** Nobody waits for them, but on mobile data they are what
   the battery and the allowance pay. Not looked into: which could be asked for once, or only when something changed.

## Earlier

2026-12-24, three plays, the same company, another program on the graphics card: opening the long chat cost
1.15 s of JavaScript and 1,002 views; no step dropped more than 7 frames. 2026-12-23, with one agent, two decisions
and an empty chat: 0.21 s and 165 views.

## On people's phones

`pnpm smooth:where` (since 2026-12-29) reads the beta's usage events, read-only: how many openings of each screen
showed a spinner or its grey shapes (`screen_waited` over `screen_viewed`), how many of those waits lasted a second
or more, and `app_opened` as a row of its own. The beta has two people, the founders, so these are their phones and
browsers. The events carry no app version; the second column is the days since the 26 speed pieces of
[app-speed.md](../../plans/ongoing/app-speed.md) reached the beta.

| Screen | 21 days to 2026-12-29: openings, waited, a second or more | Last 4 days |
|---|---|---|
| An agent's chat | 319, 260 (82%), 65 (20%) | 52, 28 (54%), 5 (10%) |
| Opening the app | 174, 107 (61%), 32 (18%) | 50, 9 (18%), 1 (2%) |
| Decisiones | 283, 82 (29%), 18 (6%) | 26, 1 (4%), 0 |
| General | 317, 192 (61%), 8 (3%) | 19, 11 (58%), 0 |
| Equipo | 764, 164 (21%), 3 (0%); left before it showed, 34 | 97, 53 (55%), 1 (1%); left, 14 |

An agent's chat is where people wait most, before and after. A visit is counted once a minute per person and screen
and a wait every time, so a screen opened again and again can show more waits than openings.

## How it is measured since 2026-12-29

The test server is on the same computer as the emulator and answers at once, which is why the first measurements
saw nothing of the round trips that made the app slow. `network` in `.agents/smooth.config.json` puts a proxy
between the app and the local Supabase: every step has its **requests** and its bytes, and the flow is played a
third time with each answer held 300 ms (about twice the slow end of the 75–170 ms a round trip to the beta took
from a fast connection) and at most 1,600 kbit/s, what browsers' tools call a slow 4G. Android's own
`-netdelay` and `-netspeed` are not used: they shape the emulator's Ethernet and cellular side, and the app reaches
the test server through `adb reverse`, which goes through neither.

«Wait» is read from the line the app writes when a spinner or its shapes go (`[waits] … showed after`, written in
development and in the end-to-end build only). Each play starts the app again but keeps what the app stored on
the phone, as a person's phone does: only the first play of a sitting downloads the chat's photos.

On the slow network a step lasts until nothing has passed for a second (agent-skills#30, found on this app's first
play: cut at its four seconds, the chat's 2.6 MB had counted as 473 KB).
