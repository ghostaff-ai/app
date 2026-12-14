# Bring a Telegram chat into General

**Priority:** high — Órdago's founders have talked about the business in Telegram, and the agents can't read any of it
**Gate:** none
**Next:** Álvaro exports the Órdago chat from Telegram Desktop and imports it himself from `ghostaff.ai/app`; then retire this plan

**Goal:** an owner brings the export of a chat into their organisation's General, with its dates, its people and its voice notes as text, so the agents can search it.

## Decisions (Álvaro, 2026-12-12)

1. **Part of the platform**, for any organisation, not a script. Telegram Desktop's export first; another app's export is another parser with the same output (`packages/shared/src/chatImport/`).
2. **Only what people said**: texts and voice notes. Bots and service messages stay out. A photo, video, sticker or file is one line of text («Foto», or the file's name), never the media.
3. **Voice notes** are converted to m4a, which an iPhone plays, and transcribed as today's ([voice.md](voice.md)). Before any is brought, the screen says how long they last and what transcribing costs, and the person confirms. The texts don't wait for that.
4. **The agents find it at once** with `general_search`. No daily summaries of past days. Filing decisions into the company's memory is [business-brain.md](business-brain.md)'s.
5. **Original dates, and no noise**: no push, no unread mark, no agent answering an old @mention, nothing in today's summary.
6. **Who is who**: each sender is matched to a member, preselected by name.
7. **Twice is once**: the same message is never written again.
8. **Owners only**, checked in the database.

Taken while building:

- **A sender who is no member** keeps their Telegram name, or is left out («No importar»). The export doesn't say who is a bot, so a sender named like one, or whose messages carry a bot's buttons, starts as «No importar», and so does a channel.
- **Forwarded words say whose they are** («Reenviado de Molinos:»), before a voice note too: they aren't the sender's.
- **An imported message says «Telegram»** beside its time: an owner could edit the file before bringing it.
- **Importing again repairs**: it brings what is missing, retries failed transcriptions and, if a sender is matched to someone else, changes who signs. The screen starts from the last matching. One deleted in General stays deleted.
- **An agent @mentioned in General doesn't carry the import in its window** or in its summary of the conversation: folding thousands of old messages would run on the organisation's own AI account. It searches them.
- **General loads older messages as you scroll up.** It only ever showed the latest 300, so an import would have been invisible to people.
- **Google's quota a minute is waited out** (2026-12-14): the first real import stopped after 17 of 85 notes, when Vertex answered 429 and the engine passed it on as a 502. Now that answer is `503 provider_busy`, and the screen sends the same note again after 15 s, 30 s, 1, 1 and 2 min before counting it as failed.
- **A note someone just spoke goes first** (2026-12-14): an import took the whole quota and a note Álvaro dictated on a decision was refused four times. The engine now tries a spoken note again for about a minute, and tells the imported ones to wait meanwhile (`liveFirst` in `transcribe.ts`).
- A voice note the export left out («voice messages» not ticked) is counted and said, not written as text: exporting again with them brings them.

## Design

**The mark.** `messages.import_key`: `telegram:<chat>:<message>`, unique per organisation, null for what is written in Ghostaff. Everything that must ignore an import asks for `import_key is null`: the push trigger, `my_threads.unread`, `general_digests_due`, `usage_day`, and the engine's `recentMessages`, `conversation` and `messagesBetween`. `search_thread_messages` doesn't ask, so it is found.

**The write.** `import_chat_messages(org, batch)` for texts, called by the app as the owner, up to 500 at a time. `import_voice_note(importer, org, note, …)` for the engine, with the same checks for `importer`. Both go through `put_imported_message`. `imported_messages(org, prefix)` tells the screen what is already in.

**The voice notes.** `POST /orgs/:orgId/imported-notes`, one per request: ffmpeg (in the engine's image) turns the OGG into mono AAC, it is stored in `voice-notes`, its message written and transcribed. Repeating the call is safe: it takes up wherever the last one stopped. At most 10 MB of audio a note, as today, and 2,000 an hour per organisation.

**The screen.** `/importar-chat`, web only, from General's info: choose the folder (or a .zip of it), match the people, bring the texts, then confirm and bring the voice notes three at a time. The export is read in the browser; only texts and voice notes leave it. Closing it loses nothing: choosing the same folder goes on where it was.

**The cost** is an estimate: minutes × 0.005 USD, Gemini 3.5 Transcribe's list price ([voice.md](voice.md)).

## Tests

pgTAP `chat_import.test.sql` (who may, twice is once, no push, no unread, no digest), vitest for the parser, the zip and the engine's route (a real ffmpeg on a generated OGG), `chatImport.db.test.ts` for the stores on Postgres, Jest for the screen and for scrolling back. No Maestro flow: the import is web only and no main flow changes.

## Tasks

1. [x] Migration and pgTAP.
2. [x] Parser, matching and cost in `packages/shared`.
3. [x] The engine's route, ffmpeg in its image.
4. [x] The screen, and General loading older messages.
5. [x] Landed.

## Known limits

- Telegram numbers the messages of a **basic group or a private chat per account**: the same chat exported by two people comes with different numbers and would come in twice. One person exports it.
- A reply keeps its words, not the message it replied to.

## Later

- WhatsApp's export; undoing an import whole.
