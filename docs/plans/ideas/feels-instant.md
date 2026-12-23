# What still waits for the server before it shows

**Priority:** low — Álvaro (2026-12-21): «the app should feel fast, not just be fast»; AGENTS.md's «It feels instant». What he hits every day is done
**Gate:** none
**Next:** item 1 below, words, photos and files through the send queue; then the rule in each new screen as it is built

Done (2026-12-21/22): the chat's messages, voice notes and files show the moment they are sent, with a clock
until stored; edit, delete and pin; a decision answered from its chat card or opened whole; the team board's chat
menu; a check-in's switch; a programme's name; a way-in card's answer; writing to an agent from a card and
Cerebro's question open the chat at once with the words being sent (`lib/outbox.ts`). The deck, the trays,
reactions and the settings switches already did.

Still waiting, on purpose or for later:

1. **Words, photos and files that fail to send.** They leave the chat and the person sends them again. Voice notes
   wait in the chat and go by themselves (`lib/sendQueue.ts`, 2026-12-23); the queue is meant for these too: a kind
   per item, an id made on the phone for `post_message` and `POST /threads/:id/files`, and the file copied as a
   note's is.
2. **Pausing or deleting a scheduled task** (`tarea-programada.tsx`) waits, then goes back: going back at once
   would leave a refusal on a screen the person has left.

Kept waiting on purpose: deleting an agent (it can't be undone), saving a memory note (a conflict is likely and
the server decides it), an account ask's sign-in (its outcome can't be guessed), and a voice note being played
before it is uploaded (only its length and waveform show).
