# Dirección files what reaches it, every time

**Priority:** high — step 2 of [direccion-knows-you.md](../ideas/direccion-knows-you.md): on beta on 2026-11-30 Dirección had filed one note across every space
**Gate:** none
**Next:** PR 1 on beta: send Dirección a photo, a link and a voice note in a personal space and see each filed, with the reply saying where (business-brain.md task 9)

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
4. [ ] On beta, a real turn (business-brain.md task 9): a photo, a link and a voice note to Dirección in a personal space; each filed in `memories`, the reply says where; ask about it after.

### Follow-ups (each its own PR)

- **Dirección reads PDFs.** Today it sees JPEG photos only (`withPhotos`, at most 4 of the newest); a PDF is a line naming it, so what it files of one is only that it arrived. A document block on the Messages API (`streamWith` in `chatStore.ts`) and the file written into the run's folder on the subscription (`claudeWriter.ts`, as photos are), as business-brain.md PR 2 designed.
- **A share marked as one.** `POST /agents/:id/shares` (share-sheet.md) writes ordinary messages, so a shared text without a link reads as typed text. A part saying it came from the share sheet would let `filingNote` name it too.
- **The note links the original.** A filed note names the file; the recuerdo screen's «Ver documento» (business-brain.md PR 2) needs the note to carry its bucket path.
