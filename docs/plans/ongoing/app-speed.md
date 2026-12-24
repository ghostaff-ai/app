# The app feels fast: measured, then fixed where it waits

**Priority:** high — Álvaro (2026-12-18): «the app feels slow in many points … the chat messages take too much time to load»
**Gate:** none — technical; agents decide
**Next:** a few days after the programmes are kept too (2026-12-23), read `screen_waited` for Decisiones again and retire this plan. Read on 2026-12-22: 15 of Decisiones' 67 waits since 2026-12-18 took over a second, 13 of a chat's 132 and 7 of General's 127. Decisiones waited because its trays and programmes were read from scratch on every visit; both are kept now, and it waits for the decisions and the trays only when it has nothing to show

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
   and, since 2026-12-23, which step took longest (`step`) and how long that one took (`step_wait`). In development the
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
5. **Later, if step 3 shows it:** `follows_thread`'s mention check still reads every message of a chat a person
   never opened (99 ms above); a column kept by the writing functions would make it a lookup.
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
   a minute as a slow launch; it no longer does. Still not seen: the time before the app's code runs, and whether a
   launch was on the web or a phone.
7. **Shapes instead of a spinner (Jaime, 2026-12-23).** Equipo, Decisiones, General and an agent's chat draw the
   shapes of what is coming where it will be (`components/Skeleton.tsx`), after 300 ms, as most waits are over by
   then. They time the wait as `Loading` does, so `screen_waited` means what it did. Decisiones draws the shape of
   «Nada que decidir», what a wait there most often ends in: kept cards and trays show without waiting. Other
   screens keep the spinner.
