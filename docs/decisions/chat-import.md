# Bringing a Telegram chat into General

**Summary:** An owner imports a chat's export into General as history: original dates, people only, each message once, searchable by agents, and silent (no push, unread, reply or digest).
**Binds:** packages/shared/src/chatImport/**, packages/shared/src/services/chatImport.ts, apps/engine/src/importNotes.ts, apps/mobile/lib/bringChat.ts, apps/mobile/app/(app)/importar-chat.tsx

**Context.** Órdago's founders had talked about the business in a Telegram group, and the agents could read none of it. Decided by Álvaro on 2026-12-12; landed in PR 275, with PR 287 after the first real import. Verified on the beta on 2026-12-14: Órdago's two exports came in whole (559 messages, 85 of them voice notes, all transcribed, none twice). How it works today: [architecture.md](../architecture.md).

**Decision (Álvaro, 2026-12-12).**

1. **Part of the platform, for any organisation**, not a script. Another app's export is another parser with the same output.
2. **Only what people said**: texts and voice notes. Bots, channels and service messages stay out (a sender that looks like a bot starts as «No importar»); a photo or file is one line of text. The export is read in the browser, and only texts and voice notes leave it.
3. **The cost is confirmed first.** The texts come in at once; the voice notes wait until the person has seen how long they last and what transcribing costs. Only what is left is counted and paid again.
4. **It is history.** Original dates, a «Telegram» mark beside the time (an owner could edit the file before bringing it), no push, no unread, no agent answering an old @mention, nothing in a digest.
5. **Agents search it, never carry it.** It is left out of their conversation window and summary, which would run thousands of messages on the organisation's own AI account. No summaries of past days.
6. **Twice is once.** `messages.import_key` (`telegram:<chat>:<message>`) is unique per organisation. Importing again brings what is missing, retries failed transcriptions and corrects who signs; one deleted in General stays deleted.
7. **Owners only**, checked in the database. A sender who is no member keeps their Telegram name; forwarded words say whose they are.
8. **Google's quota a minute is waited out** (2026-12-14). Vertex answers 429 under an import: the engine says `503 provider_busy` and the screen sends the same note again with growing waits. The first real import stopped at 17 of 85 notes without it. **A note someone just spoke goes first** (`liveFirst` in `transcribe.ts`): an import had taken the whole quota from a dictated one.

## Rejected

- **A one-off script for Órdago**: a back door a customer wouldn't have.
- **Photos and files**: the conversation is what the agents need.
- **A digest for each past day**: costly for little; filing decisions into memory is [business-brain.md](../plans/ongoing/business-brain.md)'s.

## What this binds

- Anything that notifies, counts, summarises or answers General's messages asks for `import_key is null`.
- Sending an imported note again must stay safe: the screen relies on it to retry.

## Known limits

- Telegram numbers the messages of a basic group or a private chat per account: exported by two people, the same chat comes in twice. One person exports it.
- A reply keeps its words, not the message it replied to.

## Revisit when

- Someone needs WhatsApp's export, or to undo an import whole.
- Telegram becomes a connection ([telegram-connector.md](../plans/ideas/telegram-connector.md)), which could replace the export.
