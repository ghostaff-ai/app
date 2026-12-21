# What still waits for the server before it shows

**Priority:** high — Álvaro (2026-12-21): «the app should feel fast, not just be fast»; AGENTS.md's «It feels instant»
**Gate:** none — the rule is his; each item below is a UI change with its rollback
**Next:** the decision answered in its chat card and opened whole (item 1): the most hit after the chat's own messages

The chat's text messages show the moment they are sent, with a clock until stored; edit, delete and pin show at once
and go back if refused (`useThread` in `apps/mobile/lib/hooks/useChat.ts`, `Composer`). The decision deck, the trays,
reactions and the settings switches already did. A survey of the app on 2026-12-21 found these still waiting, most
hit first. Each shows the result at once, rolls back on a refusal with the error beside it, and gets a test that the
result is on screen before the server answers.

1. **A decision answered from its chat card or opened whole** (`DecisionInChat.tsx`, `DecisionView.tsx`,
   `FocusCard.tsx`, all through `useDecision.write` in `useDecisions.ts`). The tapped button spins until
   `answerDecision` returns. Build the answered decision locally (`answer`, `option`, `note`, `byName` the person's
   display name, `at` now) so `answerSummary` reads right; `write` already reads it again on a failure. A decision
   that runs an action (`answerCard`, `ActionFailed`) shows «answered, running…», never a final result before the
   engine's.
2. **The team board's chat menu: pin, mute, mark read/unread** (`components/team/TeamBoard.tsx`). The menu stays
   open and busy through the call and then a second round trip (`reloadMarks`). Change the marks locally and close
   the menu at once; the pin limit is already checked on the phone.
3. **Voice notes and files in a chat.** The bubble appears only after the upload (`sendVoiceNote`,
   `sendFileToThread`). Show a local bubble from the recording or the picked file at once, with the clock and the
   upload's progress, replaced by the stored message; a failed one keeps its «resend».
4. **Writing to an agent about a card, and Cerebro's «Preguntar»** (`AskBox.tsx`, `useMemory.ts`). Both wait for
   the message, then open the chat. Open the chat at once with the message being sent, as `useAgentChat`'s first
   message does.
5. **A way-in card's yes or no in a chat** (`WayInCard.tsx`).
6. **Rare screens**: a check-in's pause switch (`empresa/preguntas.tsx`), pausing a scheduled task
   (`tarea-programada.tsx`), renaming a programme (`programa/[id].tsx`, only once the name is not empty).

Kept waiting on purpose: deleting an agent (it can't be undone), saving a memory note (a conflict is likely and
the server decides it), and an account ask's sign-in (its outcome can't be guessed).
