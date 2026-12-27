# What still waits for the server before it shows

**Priority:** low — Álvaro (2026-12-21): «the app should feel fast, not just be fast»; AGENTS.md's «It feels instant». What he hits every day is done
**Gate:** none
**Next:** nothing on its own: the rule in each new screen as it is built; item 1 below if it bothers someone

Done (2026-12-21/22): the chat's messages, voice notes and files show the moment they are sent, with a clock
until stored; edit, delete and pin; a decision answered from its chat card or opened whole; the team board's chat
menu; a check-in's switch; a programme's name; a way-in card's answer; writing to an agent from a card and
Cerebro's question open the chat at once with the words being sent. A plan task's state, owner, milestone and day
(2026-12-24) show on its page the moment they are tapped, go in order, and go back with the reason if refused. The
deck, the trays, reactions and the settings switches already did.

Words, photos and files that can't be sent (2026-12-23) stay in the chat and go by themselves, as voice notes do, in one
queue (`apps/mobile/lib/sendQueue.ts`):

- **Order.** A chat's go one after another, whatever their kind. One refused for good stops, says why and doesn't hold
  the next.
- **Once.** The phone makes the message's id. `send_message` (words) and the engine (`?id=`, files and notes) store one
  message per id and answer with it again; `sender` says whose it is, so a queue never goes as another account.
- **Kept.** Each is a record on the device with its bytes beside it (`deviceFiles.ts`): a file on the phone, IndexedDB on
  the web, so a reload loses nothing. Where that fails (no space, a private window) the message says that closing loses
  it, and the browser asks before closing.
- **Passwords.** One typed for the password box never reaches the queue; it refuses app passwords from anywhere else.
- **One answer.** Photos sent together are answered once. If asking the agent fails, the app asks again when it next
  wakes; the engine answers only what nobody has answered.
- **Not in it:** the first words to an agent being created (they stay in their box if creating it fails), and words
  that answer a card (they go with the answer).

Still waiting, on purpose or for later:

1. **Pausing or deleting a scheduled task** (`tarea-programada.tsx`) waits, then goes back: going back at once
   would leave a refusal on a screen the person has left.

Kept waiting on purpose: deleting an agent (it can't be undone), saving a memory note (a conflict is likely and
the server decides it), an account ask's sign-in (its outcome can't be guessed), and a voice note being played
before it is uploaded (only its length and waveform show).
