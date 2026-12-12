# A person's OK that a customer's system can trust, and how much each agent decides alone

**Priority:** high — Álvaro (2026-12-12): a veto given in Ghostaff never reached Órdago's reels publisher; «what is the clean option long term? I'm okay with developing new infrastructure… okay also giving autonomy to the agent», then «go with all»
**Gate:** none
**Next:** what is left of PR 2, Dirección's proposal from the streak; then retire this plan (PR 3 is live since 2026-12-13)

## Why

Orgánico leaves pieces in its tray «Piezas» for an OK («Que salga» / «Que no salga»). The answer is stored in
Ghostaff, and the agent's script (`organico-ghostaff.py`, sede-and-trays.md PR 5) copies it into
`aprobaciones.json` in the publisher's bucket. Órdago's account was granted that bucket *except* that file, the old
rule «only a person writes an OK» from when people approved in Órdago's panel: so no OK or veto given in Ghostaff
reached the publisher, and a veto on a series that goes out unless vetoed (Tú decides) would not have stopped it.

Two ways out, both wrong for the long term:

- **The agent writes the OK.** The OK then means only that the agent behaved: nothing outside it stops it from
  approving its own piece.
- **Ghostaff writes into the customer's bucket.** Ghostaff learns every customer's file formats; it doesn't grow.

## Decisions (Álvaro, 2026-12-12)

1. **Until PR 3 lands, the agent carries the OK** (the stopgap of 2026-12-12, removed 2026-12-13): Órdago's Ghostaff account
   (`org-77026864c2194c55a7d71986@ghostaff-tenants-beta`) held `roles/storage.objectAdmin` on
   `gs://ordago-prod-reels-publicacion/aprobaciones.json` alone, by an IAM condition titled
   `aprobaciones-desde-ghostaff`. PR 3 removed it.
2. **The proof of a person's answer lives in Ghostaff, and a customer's system asks for it.** Every answer a person
   gives (a decision, a tray item) is kept for good with who, when and what, never rewritten by the sync. A
   customer's system reads it with a key of its own, read-only, scoped to one organisation and to the trays or
   kinds it names: «did a person say yes to item X of Orgánico's tray `piezas`?». The agent never holds that key.
3. **How much an agent decides alone is a setting** per agent and per kind of thing it does: «Me pregunta antes»
   (nothing happens without a person's OK), «Lo hace y puedo vetarlo», «Lo hace solo». On the agent's sheet
   (agent-sheet.md), changed by an owner or proposed by Dirección (rule 6), for instance after the 10 OKs in a row
   that today only count inside decisions (`AUTONOMY_STREAK`). The agent reads its level for a kind; where a
   person's OK is required, the customer's system checks it (decision 2), not the agent.

## PRs

1. **The record of answers, and the key to read it** (done). `answers` (`20261212700000_answers_record.sql`):
   a row per answer given in the app, to a decision (its id and record id) or a tray item (the tray's name and
   the item's id in its file), with who, when, the action or option and the note; written by `answer_decision`
   and `answer_tray_item` in the same call, marked `undone_at` by their undo, never touched by the sync;
   backfilled from the answers on their rows that day. Members read their organisation's, of agents they may see.
   `answer_keys` holds an owner's read keys by sha-256 only (`create_answer_key` returns the plain key once,
   `revoke_answer_key`, `list_answer_keys`; never the agent's, rule 6). The engine's `GET /answers`
   (`apps/engine/src/answers.ts`) reads with one, within its scope, by `agent`, `tray`, `item`, `since`,
   `limit`; an `agent` or `tray` the key doesn't reach, or an agent that isn't there, is 403 `out_of_scope`, the same
   either way, so a client can tell «nobody answered» from «this key can't read that». The app: Conexiones › «Claves de lectura», for owners. pgTAP `answers.test.sql`,
   `answers.db.test.ts`.
2. **Autonomy as a setting** (the database, the main agent's tool and what the agent is told: done; two parts left).
   `agent_autonomy (agent_id, kind, level)` (`20261213000000_agent_autonomy.sql`): `asks`, `veto` or `alone`, per
   kind: `tray:<name>` for each of the agent's trays, `decision:<tipo>` for each class of decision it has opened.
   No row: nobody chose, and nothing changes for that agent. `decision:regla` is never a kind: a person always signs
   a rule. Owners choose and take back with `set_agent_autonomy`; `list_agent_autonomy` gives the kinds and levels
   of the agents one may see. The main agent reads them in `settings_read` (`decides_alone`) and proposes a change with
   `settings_agent_autonomy`, which an owner approves, never for itself.
   The agent is told its chosen levels (`apps/engine/src/autonomy.ts`) in each chat turn, at the start of each run
   and again when a paused run carries on (the levels then, which replace the ones it started with). The section
   wins over what its tools say of waiting: `pedir_decision`'s result and a saved tray's say not to wait for a kind
   at `veto` or `alone`, and the turn that wakes it with an answer says not to do again what it already did. Nobody
   choosing says nothing; the one exception is levels that can't be read, when every agent is told to leave for an OK
   what it usually does. **At any level, a decision of high importance (`importancia: alta`) waits for a person**
   (Álvaro, 2026-12-12): also only an instruction, since the agent marks the importance itself.
   A tray that goes takes its `veto` or `alone` with it (trigger `forget_tray_autonomy`), so one that comes back by
   that name starts unset; an `asks` stays, shown as gone, and only takes `unset`. **This is an instruction, not a
   lock**: nothing stops an agent that ignores it. A required OK is enforced by the customer's system asking
   `GET /answers` (PR 3). A legacy agent (`ordago_job`) hears it only when a person writes to it: Cloud Scheduler
   starts its timetable runs without the engine.
   **On the agent's sheet** (agent-sheet.md decision 7): the row «Qué decide solo», its levels in a few words
   (`autonomyLine`), opens `autonomia/[id]`: each kind by its tray's title and real name, or its `tipo`, with its
   level. An owner changes it there with `setAgentAutonomy`, the function the main agent's tool calls, the main
   agent's own level included (the main agent never proposes its own); anyone else who sees the agent reads it.
   The screen says a decision of high importance always waits for a person.
   **Left:**
   - Dirección's weekly review (agent-sheet.md slice 3) proposes a step up from the streak (`AUTONOMY_STREAK`).
3. **Órdago's publisher asks Ghostaff** (`ordago-app/ordago-reels` #7; done, live in `ordago-prod` since 2026-12-13):
   before publishing or announcing a piece it reads the answers of Orgánico's tray `piezas` with the read key
   «Publicador de reels», kept as `GHOSTAFF_ANSWERS_KEY` in `ordago-prod`'s Secret Manager. An OK counts for the
   version of the piece the person saw (its hash is in the item's id), a veto for every version; when it can't know,
   the piece waits. `organico-ghostaff.py` no longer writes `aprobaciones.json`, and the stopgap of decision 1 is gone.
   An OK given in Órdago's panel or by Telegram carries no version, so it still counts for any.
