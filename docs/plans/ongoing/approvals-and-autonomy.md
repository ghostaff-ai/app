# A person's OK that a customer's system can trust, and how much each agent decides alone

**Priority:** high — Álvaro (2026-12-12): a veto given in Ghostaff never reached Órdago's reels publisher; «what is the clean option long term? I'm okay with developing new infrastructure… okay also giving autonomy to the agent», then «go with all»
**Gate:** none
**Next:** PR 2, autonomy as a setting; then PR 3, Órdago's publisher asking Ghostaff with a read key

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

1. **Until PR 3 lands, the agent carries the OK** (the stopgap, done 2026-12-12): Órdago's Ghostaff account
   (`org-77026864c2194c55a7d71986@ghostaff-tenants-beta`) holds `roles/storage.objectAdmin` on
   `gs://ordago-prod-reels-publicacion/aprobaciones.json` alone, by an IAM condition titled
   `aprobaciones-desde-ghostaff`. PR 3 removes it.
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

1. **The record of answers, and the key to read it** (done). `answers` (`20261212600000_answers_record.sql`):
   a row per answer given in the app, to a decision (its id and record id) or a tray item (the tray's name and
   the item's id in its file), with who, when, the action or option and the note; written by `answer_decision`
   and `answer_tray_item` in the same call, marked `undone_at` by their undo, never touched by the sync;
   backfilled from the answers on their rows that day. Members read their organisation's, of agents they may see.
   `answer_keys` holds an owner's read keys by sha-256 only (`create_answer_key` returns the plain key once,
   `revoke_answer_key`, `list_answer_keys`; never the agent's, rule 6). The engine's `GET /answers`
   (`apps/engine/src/answers.ts`) reads with one, within its scope, by `agent`, `tray`, `item`, `since`,
   `limit`. The app: Conexiones › «Claves de lectura», for owners. pgTAP `answers.test.sql`,
   `answers.db.test.ts`.
2. **Autonomy as a setting.** `agent_autonomy (agent_id, kind, level)`, `set_agent_autonomy` (owners), a
   `settings_agent_autonomy` tool, a line on the sheet; the kinds an agent has come from its trays and its decision
   kinds. Dirección's weekly review (agent-sheet.md slice 3) proposes a step up from the streak.
3. **Órdago's publisher asks Ghostaff** (`ordago-app/ordago-reels`): before publishing a piece that needs an OK, it
   reads the answer from Ghostaff with Órdago's read key, stored in `ordago-prod`'s Secret Manager; a series «unless
   vetoed» checks for a veto the same way. Then the IAM condition of decision 1 goes, and `organico-ghostaff.py`
   stops writing `aprobaciones.json`.
