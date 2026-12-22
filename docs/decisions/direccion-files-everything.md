# Dirección files what reaches it, every time

**Summary:** What is passed to Dirección in its chat is filed before it answers: the prompt says always, and the engine tells the turn what arrived.
**Binds:** apps/engine/src/chat.ts, apps/engine/src/files.ts

**Context.** The prompt asked it to file «algo que la organización deba recordar» and it almost never did: the beta held one note on 2026-11-30.

## Design

Both, because each fixes what the other can't:

- **The prompt** (`keeperLines`): what is passed to Dirección in its chat to keep (a file, a photo, a link, a shared text, a voice note) is filed **always**, before answering, unless the person says not to. What people tell it by typing is filed when it should still be true tomorrow, as today. The folders stay its choice: search for a note on that topic first, add to it, or create one, one topic per file. The reply says in one sentence where it went, with the link (business-brain.md decision 3). Of a photo or a document it notes what it says or shows and its file name; when it can't read it, what it is, who passed it and when.
- **The engine's note in the turn** (`filingNote` in `chat.ts`): when Dirección answers in its own chat and the newest person messages (after its last word) carry photos, files, voice notes, forwarded messages or links, the last turn ends with one line naming them: «[Ghostaff: con esto te han pasado 2 fotos, un archivo (factura.pdf) y una nota de voz. Archívalo en la memoria antes de contestar, salvo que te pidan que no, y di dónde.]». It goes in the turn, not the system prompt, so the cached prefix doesn't change; like the photos (`withFiles`, which also sends PDFs), only the newest turn carries it. A shared plain text with no link reads as typed text: the prompt covers it.
- **Only the main agent, only in its own chat, only with its memory reached.** Not in General (people talk among themselves there, mostly in voice notes), not when another agent brings it in, not in a routine's turn, not without a record in our store.
- **A personal space** (`organizations.kind = 'personal'`): the memory is the person's. The privacy line becomes «Este es el espacio personal de quien lo usa: lo suyo (lo que hace, su salud, su trabajo, lo que le preocupa, sus gustos) es justo lo que guardas», and every agent there reads the memory as what is known about that person. In a company the rule stays: what is only one person's isn't filed, and when unsure it asks. Never passwords, keys or bank details, in either.
- The chat store reads the space's kind with its name: `ChatStore.orgName(id)` becomes `org(id)` → `{ name, kind }`, one query.

Rejected: the engine filing by itself (a note per file, written without the model). It would keep everything but understand nothing: the note would be «Ana pasó foto.jpg», the folders wouldn't be Dirección's, and the reply couldn't say what it learnt. The model files; the engine makes sure it can't miss that something arrived.

## What this binds

- **The reply being written is already in the chat**, empty and «working», before the turn is read: whatever looks for «after the agent's last word» counts finished words only. That bug hid every photo until 2026-12-02.
- **A filed note links the original** (`/documentos/<path>`), and whoever may read the note may open it (`can_read_document`).

**Seen.** On the beta, photos sent to Dirección on 2026-12-14 and 2026-12-19 are filed in notes that link them. A PDF was tried on a local stack with a real model (2026-12-22): an invoice filed with its number, amount and due date, and opened by another member from «Ver documento».

**Not built:** a share marked as one, so a shared text without a link reads as typed text; and one shared fake of the chat's store for the tests, whose drift from the real one had hidden the photo bug.
