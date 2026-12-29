# The app feels fast: measured, then fixed where it waits

**Priority:** high — Álvaro (2026-12-18): «the app feels slow in many points … the chat messages take too much time to load»
**Gate:** none — technical; agents decide
**Next:** from 2026-12-28 make the beta readings listed there and retire this plan

## What was measured (2026-12-18)

On the local Supabase, as a signed-in member (row-level security on), 13 chats of 1000 messages each:

| Read | Before | After PR 1 |
|---|---|---|
| A chat's latest 300 messages | 181 ms (0.1 ms without the policy) | 5 ms |
| The chat list (`my_threads`), a member who never opened those chats | 2 276 ms | 99 ms |
| One agent's chat row (`my_threads(org, agent)`), read before its messages | 190 ms | 13 ms |

On beta, from a fast connection: a round trip to Supabase is 75–170 ms; General's 300 latest messages are 400 KB of
JSON (105 KB gzipped). Opening an agent's chat waits for two round trips in a row (its chat row, then its messages,
read twice: once at once, once when the live channel connects), beside some fifteen other reads, and every screen
starts empty and reads everything again, on every visit.

## Why it waited

1. **The chat policies ran four functions per row** (`is_member`, `thread_level` → `thread_level_for` →
   `agent_level_for`); none is inlined, so 300 rows cost 300 × four lookups. `follows_thread`, which the chat list
   asks for every chat, reads every message of the chat through that policy.
2. **Nothing is kept on the device.** Each screen's hook reads from scratch on mount, with an empty list until the
   network answers; leaving a chat and coming back reads it all again. The org-wide lists (agents, members, levels,
   chats) are read again by every screen that shows them.
3. **Reads that wait for each other.** An agent's chat reads its chat row (`my_threads`) before its messages.

## Steps

1. **PR 1, the database (this one).** The chat policies look each row up in `readable_threads()`, asked once per
   query; same rule, pgTAP-tested (`fast_chat_policies.test.sql`).
2. **PR 2, the app keeps what it read.** A shared stale-while-revalidate cache for the hooks (in memory, and on the
   device for the next launch, per signed-in person, wiped on sign-out): a screen shows what it had at once and
   refreshes underneath. A chat opens with its last messages from the device and the agent's chat id remembered,
   so its messages are read without waiting for the chat row.
3. **PR 4, timings in the app.** Every spinner times itself (`Loading` in `components/ui.tsx`, and since step 7 `Skeleton`, `lib/waits.ts`) and
   records a `screen_waited` usage event: the screen, and the wait in steps a person feels (`under_300ms` …
   `over_10s`, or `left` when they went elsewhere first). A screen that showed what it had at once records nothing,
   so the share of a screen's visits that waited is `screen_waited` over `screen_viewed`. `app_opened` records how
   long a launch took to reach the person's screens (not one where they signed in, or did a first step, on the way),
   and, since 2026-12-23, which step took longest (`step`) and how long that one took (`step_wait`), and, since 2026-12-25, what it was
   opened on (`platform`: `ios`, `android` or `web`, a phone's browser included). In development the
   exact milliseconds are logged (`[waits]`). Read them on the beta with
   `bash scripts/db-admin.sh beta GET '/rest/v1/product_events?name=in.(screen_waited,app_opened)&select=name,attrs,at'`,
   or in BigQuery with the rest of the usage data. The same PR shows a list's pull-to-refresh spinner only for a
   pull, not over what the cache showed at once.
4. **PR 3, the way in and the rest of the hooks.** Opening the app waited for three reads in a row behind a
   spinner (the session, then the profile and organisations, then the organisation's connections for the AI gate).
   They are kept too, so a launch goes straight to the last screen; with nothing kept (a first sign-in, or someone
   without a profile or organisation yet) it still waits, and a failed refresh leaves what was kept on screen. The
   decisions (the deck, with what was put aside, and Registro), the trays, Escuchar's programmes, routines and the
   memory screens moved onto the cache. Left out on purpose: who is at work (it changes by the minute) and the waiting counts (a nicety).
5. **The follow check (2026-12-24, #494).** `follows_thread` read every message of a chat a person never opened, for a
   `following` column in the chat list that no screen used. The column is gone; notifications still ask the function.
6. **The slow launches (2026-12-23).** From 2026-12-18 to 23, 13 of beta's 116 `app_opened` took over 3 s. Ten of
   them are two accounts of «Prueba Salida», a company made that day to try leaving a space, slow on every one of
   their launches; what they ran on isn't recorded, so why isn't known. Of the other three, one was a first
   launch, one came after a night away and one a minute after the last. Without that company, 17 of the 46 launches
   about an hour or more after the person's last one took 1–3 s, against 6 of the 58 sooner than that. The code has a wait
   that fits: supabase-js renews a token over an hour old before saying there is a session, and the way in waited
   for it although all it needs is kept. With a renewal made to take 1.5 s, a relaunch on the web in development
   went from 1602 ms to 121 ms (median of 5). Fixed, each a wait the code proves needless:
   - the session kept on the device opens the app while the token is renewed. Offline too, where the app used to ask
     to sign in; and no request goes out as nobody meanwhile (`lib/auth/asThePerson.ts`), or an empty answer would
     replace what is kept;
   - the session is read while the headings' font loads, not after;
   - who isn't an owner doesn't wait for the connections, which only decide the owner's AI gate.

   Over-the-air updates don't hold a launch (`fallbackToCacheTimeout: 0`). `app_opened` also counted a sign-in under
   a minute as a slow launch; it no longer does. Still not seen: the time before the app's code runs. Whether a
   launch was on the web or a phone is recorded since 2026-12-25 (`platform`).
7. **Shapes instead of a spinner (Jaime, 2026-12-23).** Equipo, Decisiones, General and an agent's chat draw the
   shapes of what is coming where it will be (`components/Skeleton.tsx`), after 300 ms, as most waits are over by
   then. They time the wait as `Loading` does, so `screen_waited` means what it did. Decisiones draws the shape of
   «Nada que decidir», what a wait there most often ends in: kept cards and trays show without waiting. Other
   screens keep the spinner.
8. **Twenty-six pieces at once (2026-12-24, approved by Álvaro).** No «after» here is from a phone or from
   beta: they come from local stacks, simulations and tests, before landing, on a busy machine and mostly on the web.

   | What | Before | After |
   |---|---|---|
   | **Chats** | | |
   | A covered 700-message chat on the web: messages still drawn; memory after six chats (#505, `@legendapp/list` 3.10.0) | 700; 308–387 MB | 11; 73–78 MB |
   | A long chat opening on the Android emulator, JavaScript time (#509: reads 300 messages, lists the latest 40) | 630 ms | 435 ms |
   | First opening of a chat, first message drawn (#504) | 424 ms | 257 ms |
   | Messages asked for: opening a chat; after one send (#493) | 900; 1,800 | 380; 240 |
   | React time per word of a growing 4,020-character reply (ce9fbf3a) | 8.5 ms | 2.0–4.6 ms |
   | The agent's page behind its chat: reads on opening; decision cards drawn (#499) | 57; 588 | 38; 84 |
   | **Screens** | | |
   | A plan task's change shows, with the engine held 5.8 s (#496) | 5.9 s | 3–7 ms |
   | A decision's question, on later visits (#506; Registro, memory, Archivos and Preguntas no longer wait then) | 133–201 ms | 18–51 ms |
   | An agent's sheet, first visit: last moment of the spinner (#495) | 423 ms | none |
   | A face, after the first text on reopening (#498) | 416–441 ms | 26–58 ms |
   | An equal answer read again: messages redrawn, of 20 (#502) | 20 | 0 |
   | First visit on the web: Empresa; a chat (ab16a5f4) | 344; 375 ms | 74; 105 ms |
   | Opening a chat from Equipo, requests (564216ba) | 57 | 50 |
   | A 12 MP photo attached on the web; ten of them (#490) | 1.3–1.8 s; 13.7 s | 0.2–0.3 s; about 2 s |
   | Launch: reads of the saved session; last request after the first draw, simulated (#489) | 37; 297 ms | 5; 174 ms |
   | The web's fonts on a reload, emulated 4G (ghostaff-ai/web#19, live) | 420 ms | 167 ms |
   | **Behind them** | | |
   | Chat list; one folder of Cerebro, database time (#494) | 72; 115 ms | 6; 2 ms |
   | From a message to asking the model, 40 ms added per call (#503) | 1,048 ms | 404 ms |
   | A plan change, calls in a row: GitHub; Forgejo (#501) | 20.6; 18.1 | 13.5; 11.1 |
   | Record sync of seven organisations, fake host (#487) | 28 s | 4.5 s |
   | From answering a decision to its agent being woken (#507; beta before, local after) | 161 s median | 33–41 s |
   | A new cover, 1400×1400 (#492: JPEG for photos and illustrations, PNG for text, logos and transparency) | 2.7–3.0 MB | 0.26–0.48 MB |

   Also landed: a person's message in General is pushed at once, not at the 5-minute round (#488; 134 s median on beta
   before); a deploy that leaves the runner unchanged doesn't replace its image, 16 of the last 40 replayed (#491);
   and opening the app from another space's notification no longer jumps back to the old space (#486).
   Undoing an answered decision now ends 30 seconds after answering. The web's packages are in a file of their own
   (#497, switched on by ghostaff-ai/web#20, live since 2026-12-25): a first visit after a deploy should download
   about 244 KB of JavaScript instead of 744. Still to check: that `__vendor-*.js` keeps its name in the next deploy.

   **Not landed:**
   - *Holding the opening picture until the first screen is ready.* On Android it changed nothing: `expo-splash-screen` has
     no options in `app.config.ts`, so the native side isn't connected and JavaScript can't hold the picture. It needs
     a new build and a choice of picture, background and dark mode, which is a founder's. The JavaScript half is a
     local commit (32ac7081, `perf/splash-until-ready`).
   - *Reading only 40 messages* (193 KB to 26 KB a read): on a slow network, scrolling up stopped at message 40.

   **Declined with the approval:**
   - *Picked photos shown while they are prepared*: not yet. #490 may leave no wait worth it, and it adds care around
     sending, removing or changing chat meanwhile. Only if ten photos on a phone still wait over half a second.
   - *«Nada que decidir» at launch from what was last read*: it could say there is nothing and then bring a card. It
     waits for the server once per launch and person, and no longer on every return (#506).

   **To read on beta, from 2026-12-28:**
   - ~~`screen_waited` over `screen_viewed` for Decisiones, General and a chat, and `app_opened`.~~ Read on 2026-12-29 with
     `pnpm smooth:where --days 4` ([tabs.md](../../ops/smoothness/tabs.md), «On people's phones»). Waits of a second or
     more in those four days: none of 1 in Decisiones, none of 11 in General, 5 of 28 in a chat, and 1 of 50 launches.
     On 2026-12-22: 15 of 67, 7 of 127 and 13 of 132. The people of «Quién lo ve» and «Responde ante» still count as waits.
   - `push_outbox`, created to sent, for people's messages in General (134 s median, 264 s p90 before).
   - An answered decision to its agent woken (161 s and 298 s before; about 45 s expected).
   - A person's message stored to the reply's row (1,185 ms median before).
   - Median time of the plan's `PATCH` (5.8 s before), `/records/sync` (14–15 s) and `/cron` (about 60 s). The tick may
     now make 24 reads at once of our record store, which wasn't load-tested.
   - After a deploy that says «Already on this image: left alone», the next run's created to started (73 s and 93 s
     after a new image, 16–28 s otherwise).
   - After the first JPEG an agent generates, the log line `engine.images.jpeg.refused`.

   **Found on the way.** Fixed on 2026-12-25: a read running across a sign-out and a sign-in was kept under the second
   person's name (#511); and in #512, the stack lock's two files, images with only an OpenAI key, a guide's photo drawn
   twice, and message deletes that read all of `agent_runs` and `decisions`. Left as it is: the desktop sidebar reads the
   decisions on every move, since its number is always in view and an OK given in a chat tells nobody. Still to check
   before the first production release: that its API doesn't expose `private` ([environments.md](environments.md)). On
   2026-12-25 `ghostaff-prod`'s address didn't resolve, so it couldn't be asked; beta doesn't expose it.
