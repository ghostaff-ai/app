# 2026-12-22: voice notes refused while Supabase was down

## What happened

Between about 06:16 and 06:42 UTC the beta's Supabase stopped answering now and then (`522: Connection timed out`).
Seven attempts to store a voice note in General, from one iPhone, waited about 20 seconds each and failed: four with
500, and three with 401, because the engine took «Supabase didn't answer whose token this is» for «the token is bad».
The app took each note out of the chat, showed a red line with «Escuchar», «Enviar» and «Descartar» (for a 401, that
the sign-in had ended, which wasn't true) and didn't let another be recorded in that chat until the person decided.

Storing a note and transcribing it were already two separate calls: the transcription had nothing to do with it.

## Scope

Beta, one person, two notes. One (3:40) went at the fourth try. The other (3:06) failed four times and never reached
the engine; whether it is still on that phone isn't known. No other outage like it in the 14 days before.

## Recovery

None needed in the engine: Supabase came back by itself.

## Fixes

- A note stays in its chat and is tried again by itself until the engine has it, with the mic free meanwhile
  (`apps/mobile/lib/sendQueue.ts`; [voice.md](../plans/ongoing/voice.md), «Sending»).
- The phone makes the note's id, so one stored without the phone hearing of it isn't stored twice. An error writing
  the message no longer deletes the audio of a message that was in fact written (`voiceNotes.ts`).
- A failed store doesn't count towards the 30 notes an hour.
- When Supabase can't say who is asking, the engine answers 503, never 401 (`signedIn.ts`).
