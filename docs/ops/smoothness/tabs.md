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
