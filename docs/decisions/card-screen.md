# Every card opens one screen that explains it and lets you write to its agent

**Summary:** A decision, an action and a photo proposal open the same screen, all of it open; there you write to the agent and «Ver en el chat» goes to where it was asked.
**Binds:** apps/mobile/components/card/**, apps/mobile/lib/deck.ts, apps/mobile/lib/answerCard.ts

## Decisions (Jaime, 2026-12-02)

1. **One screen for every card** (option A). A decision, an agent's action and a photo proposal all open the same screen, laid out the same way: who asks, the question, everything that explains it open (no «Todo el contexto» to unfold), the block itself for a proposal, what happens with each answer, and the answer buttons. Answering there works for all three, through the same function the deck uses.
2. **«Pregúntale a <agente>» is the screen's second action** (since PR 3 a real text field, decision 5), a box above the answer buttons that opens the agent's chat with the card quoted above what you write. A decision uses `ask_about_decision`, as today. An action opens the conversation it came from, where its card is. A photo proposal gets the same as a decision: a quote part the engine reads, so the agent knows what is being asked about. From that chat you can @ Dirección or anyone else.
3. ~~**Every card shows that it opens**: «Ver detalles · Preguntar» on its face.~~ Replaced on Álvaro's word (empresa-equipo-decision.md, decision 6, 2026-12-09): the deck's card and its screen are one view, everything open in one scroll, so there is nothing to open. The box of decision 5 sits behind the mic beside «Más tarde».
4. **A photo proposal says what the photo is** on its screen, in one line: what you see on the agent's page, blocks it keeps.

**Rejected: a conversation inside the decision's screen** (option B). It is a new kind of conversation, with its own data and its own replies in the engine, and what is said there would not be in the agent's chat, where everything else is.

**Not this plan:** how agents write their questions (what Jaime calls «el contenido de los agentes»). A clearer screen shows the question better; it doesn't write it better.

## Decisions (Álvaro, 2026-12-07)

Álvaro, on the beta: «in a decision, I'm not able to write my own text. Also, for example, I got "añado lo que espera a una persona a mi foto". I don't understand what he is referring to [...] If I scroll down and I keep scrolling down, I should be able to see more information about the actual task. And even ideally, I should be able to move to the chat, because I want to understand how the decision is linked to the chat.» «Pregúntale a …» looked like a box to write in, but was a button that left the screen.

5. **You write to the agent on the card's screen** (his pick 1a). The box above the answer is a real text field, «Escríbele a <agente>…». **Sent on a decision that still waits, the words are the answer** (Álvaro, 2026-12-13: «it's not only yes or no, it's also just an input»): `answer = 'nota'`, the words its note, written to the record as `respuesta.decision: nota` (por-decidir/README.md, «Responder con palabras»). The card leaves with «Deshacer» like any answer, the agent is woken with the words and either acts on them or opens a new decision, and it never counts as a plain OK toward autonomy. They are also your message in the agent's chat (decision-in-chat.md, decision 4). Sent on an action, a photo's proposal or a decision already answered, the words go to the agent's chat with the card quoted (for an action, to the conversation its card is in) and the chat opens for the reply. Left in the box when you answer with a button, the words go with the answer: a decision's note, and your message in the chat, or for an action or a proposal they're sent to the chat first, while the card is still there to quote. «Decirle algo a …» is gone; the box is it.
6. **The agent can withdraw its decision** after what you wrote, `retirar_decision` (its own, unanswered, in its organisation; the file leaves the record and the sync closes the row), and ask a better one with `pedir_decision`. A photo proposal is replaced by writing another; an action is the person's to turn down.
7. **A photo proposal asks in plain words**: «¿Quieres ver «…» en la ficha de <agente>?», the block drawn right under the question, what adding it does in one line. Agents are told to title a block so it reads alone («Pedidos pendientes de cobro», not «Lo que espera»).
8. **«Cómo surgió», below the answer**: the last messages of the conversation where the card was asked; for a proposal, the agent's photo with the new block in it; what the agent did lately. **«Ver en el chat»** opens the chat at the message that asked it; a card from the record or a routine, with no such message, opens the agent's chat and says where it came from. Each card records where it started (conversation and message), set by the engine.

**Not now: a chat of its own per card** (Álvaro asked, 2026-12-07). Jaime rejected it on 2026-12-02 (option B above) and it still doesn't pay: what is said there would be out of the agent's chat, where the rest of what it knows lives. The worry behind it, that one long chat buries the question, is answered by PR 4 jumping to the message and by the quote, which already gives the agent the card in its context.

**Checked (2026-12-22)** on the web at phone width against a local stack, with a decision Dirección asked in its chat and 330 later messages: the screen shows it whole with «Cómo surgió», and «Ver en el chat» lands on the message that asked it.
