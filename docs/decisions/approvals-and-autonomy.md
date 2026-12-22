# A person's OK that a customer's system can trust, and how much each agent decides alone

**Summary:** Every answer is kept in Ghostaff and a customer's system reads it with its own key; each agent's autonomy is an owner-set instruction per kind, not a lock.
**Binds:** apps/engine/src/answers.ts, apps/engine/src/autonomy.ts, apps/engine/src/workProposals.ts

**Decision (Álvaro, 2026-12-12, «go with all»; built and live by 2026-12-13).** The proof of a person's answer lives in Ghostaff and a customer's system asks for it; how much an agent decides alone is a setting an owner chooses. How both work today is in [architecture.md](../architecture.md) («People's answers, read from outside» and «How much an agent decides alone»).

## Context

Orgánico leaves pieces in its tray «Piezas» for an OK («Que salga» / «Que no salga»). No OK or veto given in Ghostaff reached Órdago's reels publisher, so a veto on a series that goes out unless vetoed would not have stopped it. Two ways out were rejected:

- **The agent writes the OK.** It then means only that the agent behaved: nothing outside it stops it from approving its own piece. It was the stopgap for one day, by a write grant on `aprobaciones.json`, now gone.
- **Ghostaff writes into the customer's bucket.** Ghostaff would learn every customer's file formats; it doesn't grow.

## PR 1: the record of answers, and the key to read it

Every answer given in the app is kept for good in `answers`, with who, when and what, never rewritten by the sync. A customer's system reads them at `GET /answers` with a read-only key of its own, scoped to one organisation and the trays or decisions it names. The agent never holds that key, and neither does the main agent (rule 6 of `AGENTS.md`).

Órdago's publisher (`ordago-app/ordago-reels` #7) asks before it publishes or announces a piece. An OK counts for the version of the piece the person saw (its hash is in the item's id), a veto for every version; when it can't know, the piece waits. An OK given in Órdago's panel or by Telegram carries no version, so it counts for any.

## PR 2: autonomy as a setting

- **Three levels per agent and kind of thing**: «Me pregunta antes», «Lo hace y puedo vetarlo», «Lo hace solo». A kind is one of its trays or a class of decision it opens. No level is nobody's choice, and nothing changes for that agent.
- **An instruction, not a lock.** The agent is told its levels, and nothing stops one that ignores them: where an OK is required, the customer's system checks it (PR 1). A legacy agent (`ordago_job`) hears them only when a person writes to it.
- **Limits at any level:** a rule (`decision:regla`) is always a person's to sign; a decision of high importance waits for a person (the agent marks the importance itself, so this too is an instruction); the main agent never proposes its own level; an owner approves every change.
- **A tray that goes takes its «veto» or «alone» with it**, so one that comes back by that name starts unset. An «asks» stays: caution outlives the tray.

## Dirección proposes the next step from a streak

The weekly review of the team ([agent-sheet.md](../plans/ongoing/agent-sheet.md), slice 3) is told which kinds had their last 10 answers (`AUTONOMY_STREAK`) all a plain OK, and may propose the next level there: unset or «asks» to «veto», «veto» to «alone». The engine refuses any other raise in a turn nobody asked for: the daily review's or a scheduled task's too. Chosen while building (2026-12-13):

- **What a plain OK is.** In a decision, OK with no note. In a tray, its first action with no note: the file's format says the first action is the yes. The names of actions are the agent's, so Dirección is also given the words of the yes («Que salga») to say in its message. An action the tray no longer has breaks the streak. An agent that swapped its buttons' order could pass its noes for yeses; the cost is a proposal an owner reads, so it isn't guarded further.
- **Where it counts from.** Trays from `answers`, since their items go. Decisions from `decisions`, the source of the count on the card: the row stays, and it also has the answers given in Órdago's panel or by Telegram, whose noes `answers` would miss.
- **Each step is earned on its own.** Only answers since the level was chosen count, so ten OKs never buy two steps and an owner's fresh «Me pregunta antes» isn't argued with the next Monday. A tray that goes and comes back by the same name starts from nothing (`trays.created_at`).
- **What was turned down stays down for the 60 days of the reviews' memory**: a proposal waiting or rejected for that kind, whatever its level, and one approved whose level an owner then took back. **Known gap:** a level chosen outside the reviews and then taken back leaves no trace, so its old streak may be offered once more.
- **A review lowers a level only to «asks» or «unset»**, not from «alone» to «veto»; asked by a person, Dirección proposes any level.

## A standing rule an owner signs

Decided by Álvaro, 2026-12-22 ([company-runs-between-answers.md](../plans/ongoing/company-runs-between-answers.md), decision 2): Dirección's weekly review may propose the rule that frees the work an agent is waiting for, always as a decision an owner signs, never about money, people outside, privacy, publishing or how something looks. Chosen while building:

- **A closed list, worded by the engine.** A free text checked for forbidden topics would miss one some day; five rules none of which is about them can't. A sixth is a change of code and of the table's check.
- **Unlike a level, signing is a lock; following it is not.** The database refuses a signature that isn't an owner's, and only one given in the app counts. What the agent does with the rule is still an instruction, as its levels are.
- **The owner may edit the text they sign**, so what no rule covers is told to the agent again beside it, whatever the text says.

**Revisit when** owners turn most of these proposals down (the streak is too short), or a customer needs an OK enforced without a system of its own that can ask.
