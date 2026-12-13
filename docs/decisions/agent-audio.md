# Audio from an agent: an mp3 a run made, played in the agent's chat

**Summary:** An agent's files reach people only through ~/outbox/, which the runner (root) uploads after the run without following links; audio posts in the agent's chat.
**Binds:** apps/runner/src/outbox.ts, apps/engine/src/runOutbox.ts, apps/mobile/components/chat/AudioClip.tsx

**Context.** On Telegram, La Mesa sent its weekly episode (English and Spanish) and Productor its drafts as signed links to buckets, which Telegram played. Neither could leave Telegram without a way to make an audio in a run and have the people who work with the agent hear it in Ghostaff ([ordago-agents-in-ghostaff.md](../plans/ongoing/ordago-agents-in-ghostaff.md), item 5). Jaime took the design as proposed on 2026-11-26 («Sí, ambas»); it landed in PR 92 on 2026-11-27. On 2026-11-30 the same folder began taking images and PDFs ([phone-first-replies.md](../plans/ongoing/phone-first-replies.md)), so the code's names are `runOutbox.ts`, `POST /runs/:id/outbox` and `agent_runs.outbox`. Verified on the beta: La Mesa posted its EN and ES episodes into its chat on 2026-11-30 and 2026-12-07, heard on the phone. How it works today: [architecture.md](../architecture.md), the runner's step 5.

**Decision (Jaime, 2026-11-26).**

1. **The run hands the file over through a folder.** The agent leaves each audio in `~/outbox/`, named for its title. When Claude Code ends, the runner (root) reads the folder and uploads each file to the engine with its ID token and the run's nonce. The agent never holds the nonce or any credential, and calls nothing.
2. **Limits:** regular files only (**a symlink is skipped**: it could point at root's token files), `.mp3` or `.m4a`, at most **25 MB** each and **4** per run, in name order. A skipped or failed file is said in the run's report.
3. **It lands in the agent's chat**, one message from the agent per audio, after the report's text, so everyone whose level on the agent isn't `none` hears it.
4. **An audio is news:** a run with one is noteworthy even when its text is `SIN NOVEDAD`; then only the audio is posted.
5. **Between the upload and the report** the run keeps its files on `agent_runs` (never readable from the app, like `nonce_hash`); a run that dies without reporting has them removed by the tick.
6. **Storage is the voice notes' bucket `voice-notes`**, at the same `<org_id>/<thread_id>/<message_id>.<ext>`, so its read policy (`can_hear_voice_note`, by the message's thread) covers it unchanged. The bucket's limit went from 10 MB to 25 MB; voice notes keep their 10 MB in the engine. Kept as long as the message (La Mesa adds about 30 MB a week).
7. **The part is `AudioPart`** (`{ type: 'audio', path, mediaType, durationMs, title }` in `packages/shared/src/chat.ts`), **not a `VoicePart`**: it has a title and no transcript. The agent reads it as «(Audio: <title>)».
8. **`durationMs` is null on purpose**: the runner doesn't decode audio, and the player takes the length from the file once it loads («–:––» until then).
9. **One player**: `components/chat/AudioClip.tsx`, shared by voice notes (with the transcript) and the agent's audio (with the title).

## Rejected

- **An engine endpoint the agent calls itself**: it would need the nonce, which also fetches tokens and reports the run.
- **The engine fetching a signed link from the agent's text**: it would depend on each customer's bucket and make the engine fetch any URL it is given.
- **A bucket of its own**: a second read policy to keep in step, for the same rule as voice notes.
- **Decoding the length at upload**: nothing needs it before the first play.

## What this binds

- Nothing an agent makes reaches a person except through `~/outbox/`, read by root, without following links.
- An agent's audio is readable by exactly who can read the message's thread.
- La Mesa's and Productor's `AGENTS.md` in the record leave their audio in `~/outbox/` (La Mesa: `La Mesa <date> (EN|ES).mp3`, English first; no `publish.py`, bucket, signed link or Pub/Sub).

## Revisit when

- An agent needs more than 4 files or more than 25 MB a run.
- A player must show the length before the first play: the engine can read it at upload (an m4a's `mvhd` box; an mp3's Xing/VBRI header or its bitrate).
- Storage cost of kept episodes matters.
