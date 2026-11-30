# Every scheduled run failed on a subscription Anthropic refused, with a second one free

**When:** 2026-11-30, 01:00 to 09:00 UTC, on the beta.
**Fix:** branch `fix/runner-refused-failover` (runs move to the next subscription; the refused one is marked).

## What happened

Órdago has two Claude subscriptions. Anthropic started refusing the first one's token with HTTP 403,
`oauth_not_allowed_for_organization` («Your organization has disabled Claude subscription access for Claude Code»).
Every run on our runner got that token, because the engine always handed a run the first subscription in the
owner's order (`runner.ts` `pickSubscription`). Claude Code stopped on its first request, the run reported that
text as its summary and failed: 11 runs in a row. The engine never tried the second subscription, and never marked
the first one: its connection stayed `status: 'ok'`, so Conexiones showed it working.

The chat already did this right (`chat.ts` `writeReply` fails over, `recordAiUse` marks the account `failing` /
`refused`); runs had failover only for a limit reached (`runResume.ts`), not for a refusal.

## Scope

Scheduled runs of Órdago's agents on our runner, for eight hours: nothing done, a failure posted each time. No data
lost. The connection the runs used was later removed, so those runs show no `connection_id`.

## Recovery and fix

The runner now reports `refused` when Claude Code's result is a 401 or 403 (`apps/runner/src/lib.ts`
`accountRefused`). The engine marks that subscription `failing` / `refused` and, when the run did nothing yet, starts
it again at once on the next subscription, as a run at its limit does (`runResume.ts` `pauseAtLimit`). Runs skip a
subscription refused in the last hour and try it again after that (`chatStore.ts` `refusedLately`,
`REFUSED_RETRY_MS`); the chat tries it last. With no subscription left, the run says so in Spanish (`ACCOUNTS_REFUSED`).
