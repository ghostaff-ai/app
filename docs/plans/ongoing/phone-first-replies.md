# Phone-first replies: short text, and the rest as an image or a PDF in the chat

**Priority:** high — every agent's long answers are hard to read on a phone, the place people read them
**Gate:** blocked:a founder sees a run's PNG and PDF in an agent's chat on a phone, in a beta build with develop's fingerprint (recheck 2026-12-16)
**Next:** that check (the server side is checked; the share extension's build reached TestFlight on 2026-12-02); then retire this plan to docs/decisions/

Jaime, 2026-11-30, after Dirección answered a request for a team map with five long paragraphs and a path in the
record («le pido un html y me da un link a no sé dónde»): replies should be visual by default, for every agent of
every organisation, not just Órdago's. He took this design as proposed («Sí, plan y build»).

## Why it happens today

- **The prompts only say «corto».** `composePrompt` (runner.ts) asks for «corto y con las cifras que importen»;
  the chat's `systemPrompt` (chat.ts) for «breve y concreto… Usa listas solo si ayudan». Nothing says what short
  looks like, so a run's report comes back as five headed paragraphs.
- **An agent has no way to put anything visual in the chat.** `~/outbox/` takes only mp3 and m4a
  ([agent-audio.md](../../decisions/agent-audio.md)). An agent asked for an HTML writes it to the record and gives a path, which
  nobody can open from a phone.
- **What's missing is small.** The runner's image already has headless chromium (a page to PNG or PDF), and the app
  already draws a photo in its bubble and opens a PDF (`FileBubble`, chat-like-whatsapp.md phase 3). It only draws
  them for a person's message.

## Design

1. **One shape for every reply** (`apps/engine/src/replyShape.ts`, the only place it's written): who reads it does
   so on a phone. The conclusion first, in one sentence; then, only if needed, up to five one-line points with the
   figures that matter. No headings, tables or nested lists, and no file paths or record folders. The chat's
   `systemPrompt`, a chat routine's turn (`answerRoutine`) and each of `composePrompt`'s three endings (routine,
   brief, request) use it instead of their own «corto».
2. **What doesn't fit goes visual, on a run.** A run that sends a picture or a PDF says only the conclusion, in one or
   two sentences, and doesn't repeat what the picture shows. A run is told: a report, a map or a comparison goes as a page made
   for a phone's width, rendered with chromium to a PNG (what is seen in the chat) and, when there is detail, a
   PDF; both in `~/outbox/` named for their title. Someone asking for an HTML, a PDF or an image wants to see it in
   the chat, so it goes there and never as a path or link. An answer in the chat itself (no run) can't make files:
   it offers to go deeper, and the main agent can hand that to a run as it does any heavy work (delegation.ts).
3. **The outbox takes PNG, JPEG and PDF too.** The runner reads them as it reads audio (same checks, same
   25 MB, at most **4 files a run** in all). One endpoint, `POST /runs/:id/outbox?name=<file name>`, replaces
   `/runs/:id/audio`; the file's type says what it becomes. Rejected: a second endpoint and a second list for
   documents, the same code twice.
   - **Audio** (mp3, m4a): as today, an `audio` part in the `voice-notes` bucket.
   - **Image or PDF**: a `document` part (`DocumentPart`, the shape a person's file has) in the `documents`
     bucket at `<org>/<thread>/<message>/<name>`, so `can_read_document` and Empresa › Archivos cover it unchanged.
     An image carries its size in pixels, read from the PNG's IHDR or the JPEG's SOF, so the bubble lays it out
     before it loads. The bytes must start as their type does (`%PDF-`, PNG's signature, JPEG's `FF D8 FF`).
4. **Between upload and report**, the run keeps what it uploaded in `agent_runs.outbox` (renamed from `audio`):
   each entry its message id, chat, bucket and part. The report posts them after its text, one message each, images first (what is seen in the chat; the runner
   uploads by name, which put a report's `.pdf` before its `.png`), and
   a run with any is noteworthy, as audio was. A run closed without reporting has them removed.
5. **The app** draws a document part in an agent's bubble with `FileBubble`, after the text: the image in the
   bubble (full screen on a tap), a PDF as a card that opens it.
6. **No HTML in the app.** The agent renders its page to PNG or PDF itself, so the app needs no WebView and never
   runs an agent's markup. Tradeoff: nothing interactive on the phone; an interactive report would be its own
   design (a sandboxed WebView), not built until someone misses it.

**The deploy's order** is migrations, runner, engine (deploy.yml). For the minutes between them, an old engine
can't read the renamed column (its report posts no audio; caught and logged) and a new runner's upload gets a 404
from the old engine (said in the report). Accepted: no run of La Mesa or Productor is due in that window.

## Tasks

1. **Database** (`supabase/migrations/<after develop's newest>_run_outbox.sql`): rename `agent_runs.audio` to
   `outbox`. pgTAP: `agent_runs.outbox` unreadable from the app; an agent's document message is opened by a member
   of the chat and not by another organisation's.
2. **Engine:** `replyShape.ts` and its uses; `agentAudio.ts` becomes `runOutbox.ts` (audio and documents, the
   endpoint, the store); `imageSize`; `composePrompt`'s outbox lines. Vitest.
3. **Runner:** `outbox.ts` takes `.png`, `.jpg`, `.jpeg` and `.pdf`; `main.ts` posts to `/runs/:id/outbox` with the
   file's name. Vitest.
4. **App:** `FileBubble` in the agent's bubble. Jest.
5. **Docs:** [architecture.md](../../architecture.md), [agent-audio.md](../../decisions/agent-audio.md) (its endpoint and column).
6. **Check:** `pnpm check`, `pnpm db:test`, `pnpm pr:land`; then on the beta, a run that leaves a PNG and a PDF
   in `~/outbox/`, seen in the app on a phone.

## Progress

- [x] Tasks 1–5 (2026-11-30): `replyShape.ts` (the shape, in the chat's prompt, a chat routine's turn and every run's
  prompt), `runOutbox.ts` (replaces `agentAudio.ts`), the runner's `outbox.ts` with png, jpg and pdf, migration
  `20261130600000_run_outbox.sql`, pgTAP `run_outbox.test.sql` (renamed from `agent_audio.test.sql`), the agent's
  bubble drawing its files. A run's conversation (`indication`) now names the files in it, as a chat turn already did.
- [x] Landed as #169 (2026-11-30), merge `0275277` on develop; the beta deploys it from there.
- [ ] Task 6, the beta check. **2026-11-30, 21:16, on the beta:** asked Legal in Jaime's chat (thread `9534b9b1`, run
  `c5ab0cad`) for «un resumen visual de los plazos de una SL… como imagen y también en PDF», without naming the outbox.
  It made a phone page with chromium and the chat got, after its text, «Plazos de una SL.pdf» (2 pages) and
  «Plazos de una SL.png» (860×2700, with `width`/`height`), both in `documents` at the message's folder; the run was
  noteworthy and its `outbox` emptied. Seen: the PDF goes before the image (names sort `.pdf` < `.png`), and the text
  kept five two-to-three-line points repeating what the image shows. Left: the app on a phone, which needs a beta
  build (the cloud `Beta` workflow fails on `eas build` since `65767f4`, the share extension's native change).
  **22:34, after #170** (images first, and a run with a picture says only the conclusion): the same request (run
  `bd5f72e7`) came back as two sentences (190 characters) and then «Plazos de una SL.png» before «Plazos de una SL.pdf».
