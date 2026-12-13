# When an agent pings a person, and named avisos it fires

**Priority:** high — Álvaro (2026-12-13) finds «Te ha contestado» on every agent turn too noisy; the Releaser alone sent him 12 pushes in five hours on 2026-12-12
**Gate:** none; the first aviso (the Releaser's release) waits for [agents-run-ci.md](../ready/agents-run-ci.md)
**Next:** see slices 1 to 3 work on the beta (#284, #285, #286, deployed 2026-12-13): the first `te_necesita`, the first summary with news, a «Pendiente de ti» answered with «Hecho», an aviso made from its card and fired. Open for a founder: whether a scheduled task's answer pushes its creator like a reply (proposed: yes; today it counts as `informa`, so Jaime's «Vigilar Nvidia» no longer pings). No fresh-eyes review of the three PRs has been done. Then the Releaser's «Release publicada», and avisos fired by an outside event

## Why

Today every agent message a follower can see pushes «<agent> · Te ha contestado» ([decision-notifications.md](../../decisions/decision-notifications.md)), whether it answers a person or is the agent's own report at 3 a.m. Álvaro's beta week, 2026-12-06 to 13, read from `push_outbox`: 68 pushes sent to him, of which 39 were agents' «Te ha contestado».

- **Releaser, 2026-12-12:** 12 pushes between 15:37 and 20:22, one per turn. Three of those messages needed a person (decide who carries the fix; rebuild the release; test by hand on a phone). The rest were status («sigue parada»), one even said «no hace falta que hagáis nada». The push could not tell them apart.
- **Night reports:** Desarrollo at 02:02, 02:14, 03:52 and 04:40 UTC on 2026-12-13; Producto at 00:30 and 03:38. Nobody had asked for any of them.
- **What did need someone waited:** Orgánico's decision on the Sunday viral expired on 2026-12-12 with no answer, and the viral was skipped. A decision with no run behind it only reaches a person through the next day's summary.
- **Leaks:** messages that were meant to be silent got through and pushed: «Already dated today. Done; the finding doesn't change any pending decision. SIN NOVEDAD» (Producto, 2026-12-12 00:30), «No he podido acabar. SIN NOVEDAD» (Producto, 2026-12-09).

Álvaro's ask: the agent should know about this and choose when to call a person. And «needs a person» is wider than «has a decision»: a question in the chat, or something only a person can do, needs them too.

## Avisos (decided, Álvaro 2026-12-13)

An aviso is a named notification that belongs to an agent, e.g. the Releaser's «Release publicada». The agent fires it with a tool when the moment comes, and the platform always delivers it.

1. **How it fires:** the agent calls a tool (`avisar`, name to settle) with the aviso's key. Later, an outside event can fire one with no model involved (a GitHub release published), on the same event sources as [agent-wake-ups.md](../ongoing/agent-wake-ups.md).
2. **What the push says:** the aviso's fixed label, approved when it was made: «Releaser · Release publicada». Never text the agent wrote; the details are in the chat, where a tap goes. This keeps decision-notifications' rule.
3. **Where:** a row per aviso in the agent's Ajustes → Notificaciones, under «Cuando te contesta» and «Cuando no puede acabar», with its switch and «Eliminar»; the same rows in Tu cuenta → Notificaciones, by space and agent.
4. **How one is made:** the person asks («avísame cuando publiques una release»), the agent proposes it and the person confirms from a card (AGENTS.md rule 6). There is no «Nuevo aviso» form until someone asks for one.
5. **Who gets it:** whoever follows the agent, on by default; each person switches it off for themselves; its creator or an owner deletes it.
6. **With the rest:** a person can turn off «Cuando te contesta» for the Releaser and keep «Release publicada».

Built on `push_outbox` (a `reply` row with the aviso's label) and `wants_push`, as every push kind must be. Settled while building (2026-12-13): the agent fires one with a line `<aviso>clave</aviso>` taken out by the database, as `<nivel>` is, rather than a tool call, so a run on our runner needs no tool wired for it; and an aviso is sent at once, never held for the night, since a person asked for exactly it.

## When an agent pings (decided, Álvaro 2026-12-13: «go to ur decisions»)

Each agent message carries one level, which the agent picks and the platform enforces:

- **Contesta:** it answers something a person asked. Pushes that person, «Te ha contestado», as today.
- **Te necesita:** a question, a decision, or something only a person can do. Pushes «<agent> · Te necesita», and opens a card in Decisiones so nothing that needs someone is left only in a chat.
- **Informa:** status, a report, progress. No push: the chat's unread dot, and a count in the daily summary («Releaser: 12 novedades»).
- **Aviso:** one of its avisos, above.

Decided, every pick as proposed:

1. **The rule:** the four levels above. Rejected: today's push on every message (the noise), and pushing only decisions (misses a question in the chat or a step only a person can take, like the Releaser's hand test on a phone).
2. **«Te necesita» is also a card in Decisiones:** a decision when there are options, else a «Pendiente de ti» card with «Hecho». Decisiones becomes «what is yours to do», not only «what is yours to choose». Build the push first, the card second.
3. **A decision due within a day pushes at once** as «Te necesita»; the rest wait for the daily summary, as today.
4. **Night:** «Te necesita» sent between 23:00 and the person's summary hour is held until then (the «hold» of [notification-quiet-hours.md](notification-quiet-hours.md)); «Contesta» always goes, since the person is waiting for it.
5. **Failures:** «No ha podido acabar» pushes only when a person was waiting; an unattended run's failure goes into the summary, and pushes owners when it fails three times in a row.
6. **Default when the agent picks nothing:** «Contesta» for a turn a person started, «Informa» for one the clock or an event started. The agents' instructions (`composePrompt` and the chat's system prompt) explain the levels, with the Releaser's day as the example of what not to do.
7. **The SIN NOVEDAD leak** is fixed on its own, as a bug, before the levels.

## Order

1. **Slice 1, the levels.** *Built (2026-12-13, migration `20261213950000_agent_ping_levels.sql`, `apps/engine/src/ping.ts`):* the agent ends its message with `<nivel>…</nivel>`, which `messages_take_ping` takes out on every write and keeps in `messages.ping`, with the defaults of decision 6; `messages_notify` by level; `push_outbox.send_after` and `push_hold_until` for the night; `agent_runs_fail_streak`; `queue_due_decisions` from the tick; the summary's news in `daily_push_candidates` and `planDaily`. `te_necesita` sits under the agent's «Cuando te contesta» switch (no new switch); a chat turn's failure nobody asked for has no run, so it never counts toward three in a row. What was asked: `messages_notify` pushes only Contesta (to the person waiting) and Te necesita; Informa pushes nobody and is counted in the daily summary; the wording follows the level; Te necesita between 23:00 and the person's summary hour is held; failures as decision 5; a decision due within a day pushes at once; the defaults and the agents' instructions as decision 6. The previous app keeps working: an unknown level reads as today's behaviour.
2. **The SIN NOVEDAD leak**, alongside slice 1: a message whose text ends in or carries the marker with other text must not post or push.
3. **Slice 2, «Pendiente de ti».** *Built (2026-12-13).* A decision with one button: `pendiente: true` in the record (ordago-app/business `por-decidir/README.md`, «Pendiente de ti»), `decisions.to_do` in the database (migration `20261214100000_decision_to_do.sql`, a check that it never carries options, stakes or a rule). The agent opens it with `pedir_decision` and `pendiente: true` (a runner agent writes the field in its file; `decisionGuide` tells both); `recomienda` is its button, «Hecho» by default. The card reads «<agent> te pide», with «Hecho» alone on the bar (a swipe right gives it, as any pick) and «Cuando esté hecho» for `con_si`; the person marks it done or answers in words (`nota`). It wakes the agent through the decision wake path, which tells it «Pedí a una persona: …; hecho, según Álvaro». No push of its own: the message that opened it is `te_necesita` (slice 1), and `PING_LINE` tells the agent to open the card for a need. Kept as a decision rather than a table of its own, so the deck, the chat's card, «Más tarde», answers in words, the record and the wake all hold it unchanged; an app from before it reads it as yes or no with «Hecho» on the OK, and its «No» is a valid answer, «no lo haré».
4. **Slice 3, avisos.** *Built (2026-12-13, migration `20261214200000_agent_avisos.sql`):* `agent_avisos` (key unique per agent, ten at most, read by whoever sees the agent); `create_agent_aviso` (whoever talks to the agent) and `delete_agent_aviso` (its creator or an owner); a person's switch as `push_mutes` kind `aviso` (`set_aviso_switch`, `wants_aviso`; a silenced chat silences its avisos); `messages_take_ping` finds `<aviso>clave</aviso>` in the agent's own chat and `messages_notify` tells with the label. Every agent has `settings_read_avisos`, `settings_create_aviso` (the asker approves) and `settings_delete_aviso` (its creator approves, else an owner) for its own, the main agent for any; `settings_notifications` switches one per person. Each agent is told its avisos in its chat's system prompt and every run's (`avisosLine`). The rows are in the agent's «Notificaciones», reached from its Ajustes and from Tu cuenta › Notificaciones › the space › the agent. Left: an outside event firing one with no model in between (a GitHub release published), on the event sources of [agent-wake-ups.md](agent-wake-ups.md); the Releaser's «Release publicada» once it runs on our runner.
