# Tabs: open the app, a chat and back, the four tabs

Last pass: 2026-12-24, emulator, the busy company of `scripts/e2e/smooth-company.mjs`
(15 agents, 42 decisions, 700 messages and 70 photos in Dirección's chat). **A
measurement only: nothing was changed.** Medians of three plays, load per core 0.1 to
0.3. Another program was using the whole graphics card, so late frames can only be
fewer than these.

| Step | Late frames | Longest freeze | JavaScript work | Memory | Views |
|---|---|---|---|---|---|
| Open from closed | 5 | 0.03 s | 0.23 s | 141 MB | 260 |
| Open Dirección's chat | 7 | 0.02 s | 1.15 s | 217 MB | 1002 |
| Back to Equipo | 0 | none | 0.11 s | 218 MB | 876 |
| Scroll Equipo | 0 | none | 0.02 s | 212 MB | 260 |
| Plan | 0 | none | 0.09 s | 199 MB | 273 |
| Empresa | 0 | none | 0.10 s | 203 MB | 376 |
| Scroll Empresa | 0 | none | 0.02 s | 198 MB | 376 |
| Decisiones | 0 | none | 0.13 s | 207 MB | 434 |

With one agent, two decisions and an empty chat (2026-12-23), opening the chat cost
0.21 s of JavaScript and 165 views, and no step dropped more than 5 frames.

## What was wrong

One thing: opening a long chat costs 1.15 s of JavaScript, five times an empty one,
the same in the three plays. The other tabs hardly notice the bigger company.

## What to fix first

Opening a long chat. Not looked into: which part of that second is reading the 300
newest messages and which is drawing them ([long-chat.md](long-chat.md) has what
drawing one costs).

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

The test server is on the same computer as the emulator and answers at once, which is why the first measurement
above saw nothing of the round trips that made the app slow. `network` in `.agents/smooth.config.json` now puts a
proxy between the app and the local Supabase: every step has its **requests** and **net KB**, and the flow is played
a third time, «(slow network)», with each answer held 300 ms (about twice the slow end of the 75–170 ms a round
trip to the beta took from a fast connection) and at most 1,600 kbit/s, what browsers' tools call a slow 4G.

«wait ms» is read from the line the app writes when a spinner or its shapes go (`[waits] … showed after`, written in
development and in the end-to-end build only). A step with «–» showed what it had kept and made nobody wait.
