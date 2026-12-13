# When an agent pings a person, and named avisos it fires

**Priority:** high — Álvaro (2026-12-13) finds «Te ha contestado» on every agent turn too noisy; the Releaser alone sent him 12 pushes in five hours on 2026-12-12
**Gate:** the «when it pings» picks below wait for a founder's `go`; avisos are decided, and their first one (the Releaser's release) waits for [agents-run-ci.md](../ready/agents-run-ci.md)
**Next:** a founder's answer to the open picks below, then a design of the per-message level in the engine's tools and `messages_notify`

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

Built on `push_outbox` (a new kind or `notice` with the aviso's key) and `wants_push`, as every push kind must be.

## When an agent pings (proposed, waiting for a founder's `go`)

Each agent message carries one level, which the agent picks and the platform enforces:

- **Contesta:** it answers something a person asked. Pushes that person, «Te ha contestado», as today.
- **Te necesita:** a question, a decision, or something only a person can do. Pushes «<agent> · Te necesita», and opens a card in Decisiones so nothing that needs someone is left only in a chat.
- **Informa:** status, a report, progress. No push: the chat's unread dot, and a count in the daily summary («Releaser: 12 novedades»).
- **Aviso:** one of its avisos, above.

Open picks (the proposed answer first; rewrite this section with what a founder takes):

1. **The rule:** the four levels above. Rejected: today's push on every message (the noise), and pushing only decisions (misses a question in the chat or a step only a person can take, like the Releaser's hand test on a phone).
2. **«Te necesita» is also a card in Decisiones:** a decision when there are options, else a «Pendiente de ti» card with «Hecho». Decisiones becomes «what is yours to do», not only «what is yours to choose». Build the push first, the card second.
3. **A decision due within a day pushes at once** as «Te necesita»; the rest wait for the daily summary, as today.
4. **Night:** «Te necesita» sent between 23:00 and the person's summary hour is held until then (the «hold» of [notification-quiet-hours.md](notification-quiet-hours.md)); «Contesta» always goes, since the person is waiting for it.
5. **Failures:** «No ha podido acabar» pushes only when a person was waiting; an unattended run's failure goes into the summary, and pushes owners when it fails three times in a row.
6. **Default when the agent picks nothing:** «Contesta» for a turn a person started, «Informa» for one the clock or an event started. The agents' instructions (`composePrompt` and the chat's system prompt) explain the levels, with the Releaser's day as the example of what not to do.
