# Decisions: stale facts, one report that isn't a decision, rules nothing checks

**Priority:** low — no decision contradicts how the code behaves; a few facts drifted and three "update X with Y" rules rely on memory
**Gate:** none
**Next:** fix the stale facts below in one Markdown commit, then decide the two checks under *Rules with no check*

**From** the first decisions audit (2026-12-13). Keep each decision's `**Summary:**` and
`**Binds:**` in step and run `node ~/githubs/agent-skills/scripts/decisions-index.js` after.

## Contradicts the code

- `agent-audio` — Decision item 2 still says the outbox takes `.mp3` or `.m4a` only; `apps/engine/src/runOutbox.ts` (`OUTBOX_TYPES`) also takes PNG, JPEG and PDF, into a second bucket (`FILES_BUCKET`). The Context says so; the Decision and "What this binds" don't.

## Stale facts

- `jaime-record-on-github` — names the GitHub App installation as part of the space's setup; `record_installation` was dropped (`20261208300000_drop_record_installation.sql`). Say where the installation comes from now.
- `decision-deck` — mostly an experiment log (research notes, round tables, deck links), not a rule that binds anything. Cut it to the findings and the retirement, or move it out of `docs/decisions/`.

## Merge candidates

- None.

## Triggers that fired

- `jaime-record-on-github` ("the door for people to Forgejo exists") — not fired: `ordago-record-flip.md` is paused and no door is built.
- `e2e-seeded-record-and-scripted-reply` ("the e2e job can host the engine with a stand-in model") — unknown; no plan tracks it.
- `memory-note-over-limit`, `decision-notifications`, `agent-audio`, `approvals-and-autonomy` — not fired as far as the plans show (`notification-quiet-hours.md` still an idea).

## Rules with no check

- `e2e-seeded-record-and-scripted-reply` — "a change to how the engine finishes a reply (`apps/engine/src/chatStore.ts`) updates `.maestro/scripts/agent-reply.js`", and a `por-decidir/` format change updates the fixture record and `seed.sh`: memory only. The decision names the cost: the e2e test keeps proving a shape the engine no longer writes. A shared fixture or a unit test that runs `agent-reply.js`'s row through the engine's reader would catch it.
- `decision-notifications` — "`pushClient.ts` is the only file that imports `expo-notifications`": no lint rule (`no-restricted-imports`) enforces it. (The no-text-in-payload rule is covered: `apps/engine/test/notify.test.ts` asserts the exact payloads.)
