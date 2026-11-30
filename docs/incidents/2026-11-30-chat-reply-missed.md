# An agent's reply that never showed in the chat (2026-11-30)

## What happened

The end-to-end flow `team-chat.yaml` («An owner writes to Dirección and sees her answer arrive») failed 8 times in
about 100 CI runs between 2026-11-25 and 2026-11-29, and passed on a re-run. Each time the reply was written to the
database (`scripts/agent-reply.js` returned 201) and the app never showed it: the chat held only the person's message.

The app shows an agent's reply only through Realtime's `postgres_changes`. It reads the chat once when it opens, and
again each time the subscription says it is live; after that, an event that doesn't arrive is lost until the chat is
opened again. In these runs the channel was healthy: no error, close or timeout reached `keepSubscribed`'s log
(`packages/shared/src/services/index.ts`).

Not found: why Realtime didn't deliver that one event. Nine runs of the flow on a local emulator all passed, and so did
a database test that writes a reply the moment the subscription is live. One mechanism was seen and ruled out as the
cause here: right after Realtime starts, `SUBSCRIBED` comes about 2.4 s before the server streams the table's changes,
but in these runs the reply came 10 s after the chat opened. Supabase doesn't promise delivery for `postgres_changes`
either way.

The same days, nine other end-to-end failures were the app dying at launch, a separate cause:
[2026-11-30-android-launch-crash.md](2026-11-30-android-launch-crash.md).

## Scope

For people: a reply that doesn't show until they leave the chat and come back. How often is unknown. For CI: a re-run of
the slowest lane on about one PR in twelve.

## Fix

After the person writes (a message, a file, a voice note, «Preguntar» on a decision, or the first message that opens a
chat), `useThread` reads the chat's messages again at 2, 5, 10, 20, 40 and 80 s (`CATCH_UP_MS` in
`apps/mobile/lib/hooks/useChat.ts`). A lost event now costs seconds. Realtime still delivers the reply as it is written.
Test: `apps/mobile/__tests__/useThreadCatchUp.test.tsx`.

If the flow still fails this way, the next step is to log the channel's events in the e2e build and find which side
drops the event.
