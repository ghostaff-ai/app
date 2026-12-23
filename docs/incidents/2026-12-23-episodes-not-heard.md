# Episodes a run published were listed and could not be played

**When:** noticed 2026-12-23, 15:55 (Jaime, on the web, beta). Possible since 2026-12-18, when episodes shipped (#340).
**Fix:** `supabase/migrations/20261224110000_episode_audio_heard.sql`.

## What happened

Jaime pressed play on «La semana de la ley» (La Mesa) and on the first draft of «Transformando el Mus», again and
again, and nothing sounded. Storage answered each play's link with `400 Object not found`, though both files were there.

The `voice-notes` bucket's read rule, `can_hear_voice_note`, let a person hear a file only through the chat message it
is named after. When a run leaves an episode, the engine publishes its audios and does not post them as messages
(`publishEpisodes` in `apps/engine/src/runOutbox.ts`), so that message never exists. The rule hid the file, and Storage
says a hidden file and a missing one the same way.

## Why nothing caught it

- `docs/decisions/escuchar.md` listed the rule as a known limit, but only for a message deleted later.
- The end-to-end flow plays an episode, but its script named the audio after a message it had just posted, which the
  engine doesn't do.
- The database and engine tests checked who reads an episode's row, never who hears its audio.
- CI's database lane started Supabase without Storage, so no test there could ask for a file as a person does.
- Checks made with the service-role key skip the rule, so the links worked.

## The fix

Whoever may see an episode hears its audios; a chat's audio keeps its own rule. Episodes already published are heard
without publishing them again.

What stops it coming back: `apps/engine/test/episodes.db.test.ts` publishes through the run's outbox and downloads each
language as a person (CI's database lane now starts Storage for it), `supabase/tests/database/episode_audio.test.sql` says who hears and who doesn't, and the
end-to-end script names its audio as a run does.
