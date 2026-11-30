# The team-chat end-to-end flow misses the live reply

**Priority:** medium — a flaky required lane makes every PR re-run CI, and hides a real live-update bug if there is one
**Gate:** none
**Next:** reproduce with `pnpm e2e` on `.maestro/flows/ci/team-chat.yaml` in a loop, then find whether the reply row lands and the app's realtime channel misses it

## What happens

`.maestro/flows/ci/team-chat.yaml` ("An owner writes to Dirección and sees her answer arrive") fails at
`extendedWaitUntil: visible: "Lo preparo esta tarde <run>"` (30 s): `scripts/agent-reply.js` writes the answer, and the
app never shows it. A re-run passes.

Seen 2026-11-29 on two PRs that don't touch the chat: #157 (engine canary deploy, twice) and #153 (local stack lock,
run 46246431615). Then on `develop` itself after #153 merged: `group-chat.yaml`'s "An owner and a teammate write in the same chat with an agent" missed «Bea E2E: Hoy la cierro yo», which held back that beta deploy until a re-run. Two chat flows, same symptom: a message written by someone else never appears live. Check whether this started with #156 (`keepSubscribed`), merged the same day.

## Where to look

- Whether `agent-reply.js` wrote the row (log its result) or the app's subscription missed it.
- The realtime subscription the chat screen uses, and whether it is joined before the reply arrives; `keepSubscribed`
  in `packages/shared/src/services/index.ts` (#156) reopens only a CLOSED channel.
- If the screen only learns of the reply through realtime, a refetch on focus or after sending would make the screen
  correct without it, and is worth having for people on a bad connection too.

A test that fails on revert is the flow itself passing reliably; don't raise the timeout to make it pass.
