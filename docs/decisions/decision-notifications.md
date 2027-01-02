# Notifications: an agent's reply and the decisions that wait reach a person without opening the app

**Summary:** Pushes carry names and an aviso's approved label, never agent text; an agent message pushes by its level (contesta, te_necesita, aviso; informa none) through push_outbox, to APNs/FCM.
**Binds:** apps/engine/src/notify.ts, apps/engine/src/push/**, apps/mobile/lib/push/**, supabase/migrations/20261126400000_notifications.sql, supabase/migrations/20261225700000_push_clears.sql

**Context.** Until Órdago's agents moved to our runner, Telegram was the only thing that told its founders an agent had answered, reported, opened a decision or failed. The day it went off, nothing would. The worst case is a runner agent, which takes minutes: you write, close the app and never learn it replied. Jaime asked for this on 2026-11-24, replacing [app-design.md](../plans/ongoing/app-design.md) decision 14 («one a day, plus a push only for a decision due today or money leaving»). Built in November 2026 (`20261126400000_notifications.sql`, `apps/engine/src/notify.ts`, `apps/engine/src/push/`, `apps/mobile/lib/push/`); settings added on 2026-12-10. Verified on the beta (Álvaro, 2026-12-12): `push_outbox` shows `reply` pushes sent to an iPhone and an Android on 2026-12-12 and the `daily` one sent to both on 2026-12-11 and 12, and they appeared on the phones. How it works today: [architecture.md](../architecture.md#how-a-push-reaches-a-phone).

**Decision (Jaime, 2026-11-24; settings Álvaro, 2026-12-10).** Two kinds of push: `reply`, when an agent message a person can see becomes `done` («Legal» · «Te ha contestado») or `failed` («No ha podido acabar»), and `daily`, once a day at the person's hour when decisions wait («3 decisiones te esperan»). A tap opens the chat or Decisiones, switching organisation.

## What a person gets

- **Only names leave**: the agent's and the organisation's. Never the message, the question or a card's label, neither on Apple's or Google's servers nor on a lock screen.
- **One push per thread on the screen**: pushes for the same thread replace each other (`apns-collapse-id` and FCM `collapse_key` set to the thread id, and on Android a tag with the organisation, the screen and the thread, `pushTag`), so five messages are one line, the latest.
- **Not while you look**: the app's foreground handler hides a `reply` for the chat on screen.
- **Gone once you look** (Álvaro, 2026-12-13): a screen on view takes the pushes that open it off the notification centre (`dismissRoute` in `pushClient.ts`), when it comes on screen and each time the app returns to the foreground on it; a chat clears its replies, Decisiones its daily one. Only those of the organisation on screen: every one has a General at the same route. On Android a push that came with the app closed keeps none of its data, so the app knows it by its tag (2026-12-25: until then those never went away).
- **Gone from your other phones too** (Álvaro, 2026-12-25): a chat read on the computer or another phone takes its push off the rest. Reading it (`mark_thread_read`) queues a `clear` when a push of that chat went out: a silent push that names the chat and shows nothing. It wakes the app, closed too, which takes that chat's push away (`clearReadPushes` in `pushClient.ts`), but never one newer than the reading. The phone it was read on is not told, and neither is an app that doesn't say it takes them (`device_tokens.clears`): it would show an empty notification. **An iPhone does it when it can**: Apple wakes an app a few times an hour, and never one the person swiped away; there the push stays until the chat is opened. Only chats: a decision's or a notice's push goes when its screen is opened on that phone.
- **Not when already read**: the sender compares `thread_reads.read_at` with the message's `finished_at` (its `created_at` when it was inserted finished), never `created_at` alone. An agent reply is inserted `working` and filled in later, so `created_at` would count a reply that came after you closed the app as read. `my_threads`' unread dot uses the same rule, so the dot and the push agree.
- **By the agent's level** (Álvaro, 2026-12-13, [agent-pings.md](../plans/ongoing/agent-pings.md); it replaces «every agent message pushes its followers»): the agent ends each message with `<nivel>…</nivel>`, which the database takes out and keeps (`messages.ping`). `contesta` («Te ha contestado») tells only whoever asked and whoever it @mentions; `te_necesita` («Te necesita») tells them and whoever follows the agent; `informa` tells nobody and is counted in the daily summary («Releaser: 12 novedades»). With none: `contesta` when it answers a person, `informa` otherwise. The Releaser's 2026-12-12 is why: 12 pushes in five hours, 3 of them needing someone.
- **Avisos** (Álvaro, 2026-12-13, [agent-pings.md](../plans/ongoing/agent-pings.md#avisos-decided-álvaro-2026-12-13)): a named notification of an agent's, such as the Releaser's «Release publicada», that a person asked for and confirmed from a card. The agent fires it by ending a message with `<aviso>clave</aviso>`, which the database takes out (`messages.aviso_id`, level `aviso`); whoever wants it among the agent's followers, its creator, whoever asked and whoever it @mentions gets «<agent> · <label>». **The label is the only text besides names that leaves**: it was fixed and approved when the aviso was made, never the agent's words. One push per person per message: the aviso's replaces the level's, and whoever asked but switched the aviso off still hears «Te ha contestado». **Sent at once, night or not**: a person asked for exactly this, as they asked for a reply.
- **A programme's new episode** (Álvaro, 2027-01-02, [escuchar.md](escuchar.md), decision 9): whoever turned on its bell gets «La Mesa · Episodio 8 ya disponible», the programme's name and its number, at once. The one switch that starts off.
- **No quiet hours for replies**: a reply follows something the person asked, Telegram had none, and every phone has Do Not Disturb ([notification-quiet-hours.md](../plans/ideas/notification-quiet-hours.md)). **What needs someone waits for the morning**: a `te_necesita`, a decision due within a day or three failures in a row, queued between 23:00 and the person's summary hour, goes out at that hour (`send_after`). The daily one fires only at the person's hour, once per person and local day, and is skipped when nothing waits and nothing was news.
- **Followers only, in a shared thread**: those who can read it and follow it, not everyone with access to the agent, or every reply in every shared thread buzzes every member. (Who follows an agent's chat was refined later: [agent-sheet.md](../plans/ongoing/agent-sheet.md).)
- **A failure tells only whoever was waiting**: «No ha podido acabar» reaches the person who asked; a run nobody asked for that fails goes into the summary, and the third such failure in a row of an agent tells its owners once («Ha fallado tres veces seguidas»).
- **A decision pushes only when it is due within a day** («<its agent> · Te necesita», once, to whoever follows its agent); the rest wait for the daily one. A run that opens one says so in its report in the chat.
- **OK cards count for owners only** in the daily one, since only an owner can approve them.
- **Default time zone Europe/Madrid**, for a phone that names none or one the database doesn't know.
- **The web gets no pushes**: `pushClient.web.ts` answers «unsupported».

## Asking permission (part 2)

Once, after the person sends their **first message to an agent**: a line of ours under it («¿Te aviso cuando te conteste?» · «Sí, avísame» / «Ahora no»), and only on «Sí» the phone's dialog. **Never at launch**: a prompt with no reason is declined, and iOS asks only once. «Ahora no» asks again after a week, at most three times (cultuvilla's `softAskPolicy`). Someone who already allowed notifications is never asked.

## How it is sent

- **Approach A: a database trigger fills an outbox; the engine drains it.** When an agent message becomes `done` or `failed`, `messages_notify` writes one `push_outbox` row per person to tell. The engine drains right after it writes a message, and when the app calls it after a person writes in General (the chat with no agent, whose messages the app writes itself), and the five-minute tick drains as the safety net and queues the daily one. Every path that writes agent messages, today's (about ten) and tomorrow's, is covered without remembering to call anything, and who is told is one SQL rule.
- **Straight to APNs and FCM from our engine**, not Expo's push service, which would add a third company with no stated region (invariant 2). Expo documents this route.

## Settings (Álvaro, 2026-12-10)

Álvaro asked for notifications he can switch exactly, «for every agent, every company». His six picks:

1. **Where:** Empresa → Tu cuenta → «Notificaciones» (everything off, the summary's hour, how many questions a day where a space limits them, then each space, opening to its switches, its agents and its programmes' bells), and a «Notificaciones» row in each agent's Ajustes that changes the same switches.
2. **How fine:** everything off (`push_preferences.paused`); per space: the whole space (`all`), its daily summary (`daily`), its General (`general`, a company's only); per agent: «Cuando te contesta» (`reply`) and «Cuando no puede acabar» (`failed`) apart. A future kind joins the same list.
3. **Defaults:** everything starts on but a programme's bell (`program_bells`, on only for who asked); only what is off is stored (`push_mutes`), so an agent added later follows its space's switch.
4. **The summary's hour** is the person's (`push_preferences.daily_hour`, 9 by default, 6:00 to 23:00 offered), one for every space since the summary is one push summing them; it may go out up to three hours late, never past midnight.
5. **No quiet hours** for now.
6. **Secretaría changes them too** (AGENTS.md rule 6): `settings_read_notifications` reads the asker's switches, `settings_notifications` proposes a change the asker approves themselves (`decider: 'requester'`), with «Deshacer». Never without a person who asked: they are that person's.

**The check sits where a push is queued**, in `wants_push` (called by `messages_notify` and `daily_push_candidates`), so a push switched off is never written and every later kind passes the same check. A row queued before a switch went off still goes out (at most one, within seconds).

## Rejected

- **(B) Calling `notify()` from each place that closes a message**: ten places, and every new one must remember; a missed path is a reply nobody hears about.
- **(C) Only the tick**, scanning unread agent messages: up to five minutes late, too slow for «te ha contestado».
- **Expo's push service**: a third company holding tokens, no stated region.
- **Asking at launch**, and **quiet hours** (see above).

## What this binds

- No text of a message, decision or card in any push payload.
- A `clear` shows nothing and carries only the chat's id and when it left, so it has no switch.
- Every other new push kind goes through `push_outbox` and `wants_push`, and gets a switch in «Notificaciones» that Secretaría can change too. `te_necesita` is not a new kind: it is a `reply`, under the agent's «Cuando te contesta» switch. An aviso is a `reply` too, with a switch of its own per aviso (`push_mutes` kind `aviso`, `wants_aviso`), in the agent's «Notificaciones» and Secretaría's `settings_notifications`.
- No push carries text an agent wrote: names, our fixed words, and an aviso's label approved by a person.
- An agent message pushes only as `contesta` or `te_necesita`; a new path that writes agent messages gets its level from the database, never by calling anything.
- `pushClient.ts` is the only file that imports `expo-notifications`.
- A token is deleted only on APNs' or FCM's «dead» answers, never on a transient failure.

## Revisit when

- People ask for quiet hours, or a push wakes someone at night (the idea above).
- A new kind is wanted («vence hoy», money leaving, an @person): same sender, same check.
- The web app needs notifications (Web Push), or a store's privacy review asks about the device token.
