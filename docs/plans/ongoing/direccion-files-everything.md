# Dirección files what reaches it, every time

**Priority:** high — step 2 of [direccion-knows-you.md](../ideas/direccion-knows-you.md): on beta on 2026-11-30 Dirección had filed one note across every space
**Gate:** blocked:a founder checks on beta: a photo and a PDF sent to Dirección are described in its reply and filed with a link to the original, and «Ver documento» opens it from the recuerdo for another member
**Next:** after that beta check, tick PR 2 tasks 3–4 and the follow-ups below, and unblock business-brain PR 2. Code landed: #209 (7748496, PDFs reach the model on the API and the subscription) and #210 (6a39b31, file lines carry /documentos/<path>, the prompt links the original, «Ver documento», can_read_document via a memoria/empresa note, pgTAP test), 2026-12-09. Left out: the shared chat test fake (8 test files) and «a share marked as one»

## The problem

Every space has its memory (`memoria/empresa/` in its record, [record-store.md](record-store.md)) and Dirección has the tools to write it ([business-brain.md](business-brain.md)). Its prompt (`MEMORY_KEEPER_LINES` in `apps/engine/src/chat.ts`, `keeperLines` since PR 1) said to file «algo que la organización deba recordar» unasked. It almost never did: the `memories` table on beta held one note on 2026-11-30 (`como-trabajo/objetivo-del-espacio.md`). Three reasons, read from the code:

1. **The rule asks for a judgment** («deba recordar»), made once, far up a long system prompt; a photo or a voice note sent to it reads to the model as a question to answer, not as something to keep.
2. **Nothing in the turn says something arrived.** A file reads as one line among the messages (`[Archivo: …]`), a voice note as plain text (its transcript), a link as text.
3. **In a personal space the prompt forbids it.** «Lo que es solo de una persona no lo guardes: dile que todavía no puedes guardar cosas privadas» is right in a company and wrong in a personal space, where everything is the person's and the memory is the memory about them (direccion-knows-you.md, piece 2).

## Design: the prompt says always, the engine says what arrived

Both, because each fixes what the other can't:

- **The prompt** (`keeperLines`): what is passed to Dirección in its chat to keep (a file, a photo, a link, a shared text, a voice note) is filed **always**, before answering, unless the person says not to. What people tell it by typing is filed when it should still be true tomorrow, as today. The folders stay its choice: search for a note on that topic first, add to it, or create one, one topic per file. The reply says in one sentence where it went, with the link (business-brain.md decision 3). Of a photo or a document it notes what it says or shows and its file name; when it can't read it (a PDF today), what it is, who passed it and when.
- **The engine's note in the turn** (`filingNote` in `chat.ts`): when Dirección answers in its own chat and the newest person messages (after its last word) carry photos, files, voice notes, forwarded messages or links, the last turn ends with one line naming them: «[Ghostaff: con esto te han pasado 2 fotos, un archivo (factura.pdf) y una nota de voz. Archívalo en la memoria antes de contestar, salvo que te pidan que no, y di dónde.]». It goes in the turn, not the system prompt, so the cached prefix doesn't change; like the photos (`withPhotos`), only the newest turn carries it. A shared plain text with no link reads as typed text: the prompt covers it (a share marker is a follow-up below).
- **Only the main agent, only in its own chat, only with its memory reached.** Not in General (people talk among themselves there, mostly in voice notes), not when another agent brings it in, not in a routine's turn, not without a record in our store.
- **A personal space** (`organizations.kind = 'personal'`): the memory is the person's. The privacy line becomes «Este es el espacio personal de quien lo usa: lo suyo (lo que hace, su salud, su trabajo, lo que le preocupa, sus gustos) es justo lo que guardas», and every agent there reads the memory as what is known about that person. In a company the rule stays: what is only one person's isn't filed, and when unsure it asks. Never passwords, keys or bank details, in either.
- The chat store reads the space's kind with its name: `ChatStore.orgName(id)` becomes `org(id)` → `{ name, kind }`, one query.

Rejected: the engine filing by itself (a note per file, written without the model). It would keep everything but understand nothing: the note would be «Ana pasó foto.jpg», the folders wouldn't be Dirección's, and the reply couldn't say what it learnt. The model files; the engine makes sure it can't miss that something arrived.

## Tasks

### PR 1: the rule and the note

1. [x] Tests first (`apps/engine/test/chat.test.ts`): the note names photos, files, voice notes, forwards and links of the newest person messages only; none for plain text, for another agent, in General, without memory; the system prompt stays the same with and without it; a personal space's prompt files what is the person's, a company's still refuses it.
2. [x] `chat.ts`: `MEMORY_KEEPER_LINES` reworded as `keeperLines`, `MEMORY_LINES` as `memoryLines`, the personal space's lines, `filingNote` on the last turn; `ChatStore.org` in `chatStore.ts` (with a `chatStore.db.test.ts` check) and every fake.
3. [x] `pnpm check`; landed as ghostaff-ai/app#167 (2026-11-30), on beta the same day (CI's «Deploy beta» green). At that moment `memories` on beta still held one note.
4. [x] On beta, a real turn (business-brain.md task 9), 2026-12-01 ~19:41 UTC, in the space «Jaime» (`ed129990…`, a company: beta has no personal space), from the web against beta (`APP_ENV=beta`, localhost:8093; ghostaff.ai/app is not served). Each turn filed a note in `memories` and its reply linked it:
   - A photo with no text (a printer's quote, JPEG 800×1000, 55 kB) → `vida/fotos-recibidas.md`. **It didn't see the photo**: «Me llega el archivo, pero no su contenido»; the note says only that one arrived. The part was a `document`, `image/jpeg`, under 5 MB, so `withPhotos` should have sent it; the reply's steps show no photo being read. Not this PR's: see the follow-up.
   - A link to a Coursera course with a line → `cv/formacion-pendiente.md`, with what the page says (length, level, price).
   - A pasted text with no link (a dentist's appointment) → `salud/citas-medicas.md`.
   - Asked after about the course and the appointment: answered both, linking each note.
   - Not checked on beta: a voice note (the web can't record from here) and a personal space's prompt.

### PR 2: the photo and the note reach the turn

On beta on 2026-12-01 the photo of task 4 reached the model as a line only. **Cause:** `startReply` inserts the reply in the thread, `working` and empty, *before* the turn is read (`turnsOf`), and `cutAt` keeps it (an agent message whose `replyTo` is the one asked). `withPhotos` and `newest` took «after the agent's last message», which was that empty reply, so nothing came after it: no photo **and no filing note**, ever, in any chat. What task 4 filed it filed from the prompt alone. The tests missed it because their fake stores (`chat.test.ts`, `files.test.ts`, `shares.test.ts`) added the reply only when it finished; the database doesn't.

Ruled out: the subscription writer. Real Claude Code (2026-12-01, on this Mac) with `claudeArgs`'s exact arguments (`--tools Read`, `--mcp-config` with the tools server, `--allowedTools mcp__ghostaff,Read(//…/photos/photo-1.jpg)`, working folder `photos/`) opened the photo with `Read` and described it. The Messages API's image blocks were right too.

1. [x] Tests first: the three fakes insert the reply `working` at `startReply`, as the database does (the note's test and `files.test.ts`'s photo went red, as on beta); a turn with a photo hands the model the picture and the note; a photo already answered goes as a line; the Messages API sends the image block before the text with the tools on (`chatStore.test.ts`); the subscription writer's tests already covered the photo with the tools server.
2. [x] `chat.ts`: `newest` counts an agent's last **finished** word (`state = 'done'`); `withPhotos` uses it. The subscription's prompt line no longer calls every photo «de la pantalla de la persona» (it was a guide's).
3. [ ] `pnpm check`, landed with `pnpm pr:land`.
4. [ ] On beta: a photo sent to Dirección is described in its reply, and the filing note reaches its turn.

### Follow-ups (each its own PR)

- **The other chat test fakes** (`voiceNotes`, `jobs`, `guides`, `routines`, `runner`) still add the reply only when it finishes, unlike the database; they pass, but a test that reads «after the agent's last word» through them would miss this bug again. One fake shared by every chat test would stop the drift.

- **Dirección reads PDFs.** Today it sees JPEG photos only (`withPhotos`, at most 4 of the newest); a PDF is a line naming it, so what it files of one is only that it arrived. A document block on the Messages API (`streamWith` in `chatStore.ts`) and the file written into the run's folder on the subscription (`claudeWriter.ts`, as photos are), as business-brain.md PR 2 designed.
- **A share marked as one.** `POST /agents/:id/shares` (share-sheet.md) writes ordinary messages, so a shared text without a link reads as typed text. A part saying it came from the share sheet would let `filingNote` name it too.
- **The note links the original.** A filed note names the file; the recuerdo screen's «Ver documento» (business-brain.md PR 2) needs the note to carry its bucket path.
