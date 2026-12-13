# Every card on the deck opens a screen that explains it and lets you ask

**Priority:** high — a decision you can't understand can't be decided (Jaime, 2026-12-02)
**Gate:** blocked:a founder checks it on the beta with a real proposal from Dirección
**Next:** a founder opens a real Dirección proposal on the beta and taps «Ver en el chat» on an old card; then retire this plan to docs/decisions/. No code is left: #216 (61a56d0, 2026-12-09) opens the chat at a card older than the last 300 messages; PR 3 #191, PR 4 #193

Jaime, 2026-12-02, on the beta: «ahora me ha mandado la decisión de… es que no me acuerdo ni lo que era. Y yo pincho en esa decisión y el tema es que ahí tendría que haber más información e incluso yo podría preguntar [...] sale como un titular y claro, pues a veces no se entiende. Entonces, si no se entiende ese titular de la decisión, ¿cómo va el usuario a tomar una decisión? Estaría bien que al pinchar se llegase a otra pantalla y en esa pantalla pues se pudiese hablar con el agente, hablar con dirección». He never reached a screen: he saw only the card's headline.

What he saw was a photo proposal from Dirección (agent-photo.md): «¿Añado «…» a mi foto?». Three things got in the way:

- **Nothing on a card says it opens.** The tap is only in the accessibility hint.
- **Each kind of card opens somewhere else.** A decision opens its screen (`DecisionView`: «Todo el contexto» folded, «Preguntar a …» as small text at the bottom); an agent's action opens the conversation it came from; a photo proposal opens the agent's page, where it is one block among others.
- **The face folds what explains it first.** On a small phone the proposal's block and its why are the first things hidden.

## Decisions (Jaime, 2026-12-02)

1. **One screen for every card** (option A). A decision, an agent's action and a photo proposal all open the same screen, laid out the same way: who asks, the question, everything that explains it open (no «Todo el contexto» to unfold), the block itself for a proposal, what happens with each answer, and the answer buttons. Answering there works for all three, through the same function the deck uses.
2. **«Pregúntale a <agente>» is the screen's second action** (since PR 3 a real text field, decision 5), a box above the answer buttons that opens the agent's chat with the card quoted above what you write. A decision uses `ask_about_decision`, as today. An action opens the conversation it came from, where its card is. A photo proposal gets the same as a decision: a quote part the engine reads, so the agent knows what is being asked about. From that chat you can @ Dirección or anyone else.
3. ~~**Every card shows that it opens**: «Ver detalles · Preguntar» on its face.~~ Replaced on Álvaro's word (empresa-equipo-decision.md, decision 6, 2026-12-09): the deck's card and its screen are one view, everything open in one scroll, so there is nothing to open. The box of decision 5 sits behind the write button between «No» and the pick.
4. **A photo proposal says what the photo is** on its screen, in one line: what you see on the agent's page, blocks it keeps.

**Rejected: a conversation inside the decision's screen** (option B). It is a new kind of conversation, with its own data and its own replies in the engine, and what is said there would not be in the agent's chat, where everything else is.

**Not this plan:** how agents write their questions (what Jaime calls «el contenido de los agentes»). A clearer screen shows the question better; it doesn't write it better.

## PRs

1. **The screen for every card.** `DecisionView` takes any card: a decision from `decisions`, an action from `agent_actions`, a proposal from `agent_photos`, each by its own route. One answering function shared with the deck (`useDeck.act` today). The context open; «Pregúntale a …» as a box; «Ver detalles · Preguntar» on the deck's card (gone since empresa-equipo-decision.md: the deck shows the whole card). For a proposal, «Pregúntale» opens the agent's chat without a quote until PR 2. The end-to-end flow `answer-decision.yaml` taps the card and answers on the screen.
2. **Asking about a photo proposal.** A `proposal_quote` message part (agent, title) written by a new `ask_about_proposal(agent, title, body)`, checked like `ask_about_decision`, with a pgTAP test; the engine's context (`apps/engine/src/context.ts`) gives the agent the proposal it is asked about; the chat shows the quote as it does a decision's.

## Decisions (Álvaro, 2026-12-07)

Álvaro, on the beta: «in a decision, I'm not able to write my own text. Also, for example, I got "añado lo que espera a una persona a mi foto". I don't understand what he is referring to [...] If I scroll down and I keep scrolling down, I should be able to see more information about the actual task. And even ideally, I should be able to move to the chat, because I want to understand how the decision is linked to the chat.» «Pregúntale a …» looked like a box to write in, but was a button that left the screen.

5. **You write to the agent on the card's screen** (his pick 1a). The box above the answer is a real text field, «Escríbele a <agente>…». **Sent on a decision that still waits, the words are the answer** (Álvaro, 2026-12-13: «it's not only yes or no, it's also just an input»): `answer = 'nota'`, the words its note, written to the record as `respuesta.decision: nota` (por-decidir/README.md, «Responder con palabras»). The card leaves with «Deshacer» like any answer, the agent is woken with the words and either acts on them or opens a new decision, and it never counts as a plain OK toward autonomy. Sent on an action, a photo's proposal or a decision already answered, the words go to the agent's chat with the card quoted (for an action, to the conversation its card is in) and the chat opens for the reply. Left in the box when you answer with a button, the words go with the answer: a decision's note («Le dijiste»), or for an action or a proposal they're sent to the chat first, while the card is still there to quote. «Decirle algo a …» is gone; the box is it.
6. **The agent can withdraw its decision** after what you wrote, `retirar_decision` (its own, unanswered, in its organisation; the file leaves the record and the sync closes the row), and ask a better one with `pedir_decision`. A photo proposal is replaced by writing another; an action is the person's to turn down.
7. **A photo proposal asks in plain words**: «¿Quieres ver «…» en la ficha de <agente>?», the block drawn right under the question, what adding it does in one line. Agents are told to title a block so it reads alone («Pedidos pendientes de cobro», not «Lo que espera»).
8. **«Cómo surgió», below the answer**: the last messages of the conversation where the card was asked; for a proposal, the agent's photo with the new block in it; what the agent did lately. **«Ver en el chat»** opens the chat at the message that asked it; a card from the record or a routine, with no such message, opens the agent's chat and says where it came from. Each card records where it started (conversation and message), set by the engine.

**Not now: a chat of its own per card** (Álvaro asked, 2026-12-07). Jaime rejected it on 2026-12-02 (option B above) and it still doesn't pay: what is said there would be out of the agent's chat, where the rest of what it knows lives. The worry behind it, that one long chat buries the question, is answered by PR 4 jumping to the message and by the quote, which already gives the agent the card in its context.

## PR 3, tasks

- [x] **The box** (`components/card/AskBox.tsx`, `lib/writeAboutCard.ts`): a text field and a send button; `writeAboutCard` quotes a decision (`ask_about_decision`), a proposal (`ask_about_proposal`) or an action (`post_message` in its conversation, quoting the question), lets the agent answer, and returns the chat to open. With no agent row, no send button: the words go with the answer only.
- [x] **Its words with the answer**: `DecisionView` takes them as the note; `CardView` sends them before answering. The hint under the box says which.
- [x] **The dead path**: the chat's `about`/`q`/`foto` parameters and the quote above its box, `askHref` and `useAgentChat.askAbout` are deleted; the quote stays on the message itself.
- [x] **`retirar_decision`** (`apps/engine/src/decisionAsks.ts`, `removeDecisionFile` in `recordSync.ts`): the decision's id in what the agent reads of a pending one; `decisionWithdrawer` checks the row on Postgres (`decisionWithdraw.db.test.ts`).
- [x] **The proposal's words** (`proposalCardFromRow`, `CardView`, `proposalFormat`).

## PR 4, tasks

- [x] **Where a card started** (`20261207100000_card_origin.sql`): `decisions.origin_message`, set by the engine when a chat agent asks one (`pointDecision`); `agent_photos.proposal_origin_message` and `proposal_origin_title`, set after a `photo_write` in a chat turn (`markProposalOrigin`), and read only while the proposal has that title. An action's origin is its conversation up to when it was proposed. Added columns only. pgTAP `card_origin`: the message is read through its own policy, so a member who doesn't see the agent, or another organisation's, gets nothing.
- [x] **«Cómo surgió»** under the answer (`components/card/CardOrigin.tsx`, `useCardOrigin`, `cardOrigin` in the services): the last six messages up to the one that asked it; a card from the agent's own work says so and opens its chat; for a proposal, the photo as it is now; «Últimamente», the agent's last three runs.
- [x] **«Ver en el chat»**: `/conversacion/<thread>?m=<message>`, redirected to the agent's chat, which scrolls to the message and flashes it once it is loaded (`ChatList`'s `startAt`).
- [ ] **Known gap**: the chat loads its last 300 messages, so a card asked further back opens the chat at the newest. Load back to the message's time when it isn't among them. A card asked before PR 4, or written into the record, has no origin and says «No sabemos en qué conversación surgió».

## Left to the builder

The routes (one per kind under `decision/`, or the kind as a parameter), and whether the action's screen links to its conversation besides «Pregúntale».

## PR 1, tasks

- [x] **Where a card opens** (`lib/deck.ts`): `decisionHref` sends each kind to its own screen: `/decision/<id>`, `/decision/accion/<id>`, `/decision/foto/<agentId>`. `deck.test.ts`, `ActionInDeck` and `ProposalInDeck` expect the new routes.
- [x] **One answering function** (`lib/answerCard.ts`): `answerCard(engine, card, 'ok' | 'no' | 'nota', option?)` (`nota` only for a decision): a proposal through the engine (`answerPhotoProposal`), an action through the engine (`decideAction`), a decision with `answerDecision`. `useDeck.act` calls it for everything but «Más tarde»; the action's and the proposal's screen call it too.
- [x] **An action or a proposal by its route** (`useCard(kind, id)` in `lib/hooks/useDecisions.ts`): the one card out of `listPendingActions` or `listPhotoProposals`; gone (answered elsewhere) reads as «Ya no está pendiente».
- [x] **The screen** (`components/card/`): the header (who asks, when) and «Pregúntale a <agente>» shared by `DecisionView` and a new `CardView` for actions and proposals. `DecisionView` shows the context open and the box instead of the small «Preguntar a» link. `CardView` shows the action's preview, or the proposal's block, its why and what the photo is, and its two buttons; an answer reloads the deck and goes back. Routes `app/(app)/decision/accion/[id].tsx` and `decision/foto/[agentId].tsx`.
- [x] *(Replaced by the card in focus, empresa-equipo-decision.md, decision 6.)* **The card says it opens** (`DecisionDeck.tsx`, `Face`): «Ver detalles · Preguntar» in ink with a caret, for every kind, instead of the muted «Toca para…» line.
- [x] **Checked**: jest for the routes, the loader and both screens; `answer-decision.yaml` still passes (it taps the card and answers on the screen); on the web against the local stack, a decision, an action and a proposal each opened and asked about, the action turned down (the proposal's answer needs a record, which the local test space had none of: its refusal showed and the screen stayed). The Android flow ran in CI.

## PR 2, tasks — landed in [ghostaff-ai/app#189](https://github.com/ghostaff-ai/app/pull/189)

- [x] **The database**: `ask_about_proposal(target_agent, title, body)` writes a `proposal_quote` part (agent, title) and the words in the agent's chat; whoever may talk to it, about the proposal it has now (`proposal not found` otherwise), never another organisation; `ask_about_proposal.test.sql`. Classified `never` in `settings.ts`.
- [x] **The engine** reads it to the agent as «[Pregunta sobre el bloque «…» que propusiste para tu foto.]» (`context.ts`, `decisionAsks.test.ts`).
- [x] **The app**: «Pregúntale» on a proposal opens the agent's chat with `foto` (the title); the box above says «Sobre su propuesta para la foto»; the message shows the quote, which opens the proposal's screen (`ProposalQuote`). `useAgentChat.askAbout` takes a decision or a proposal (`Asking`).
- [x] **Checked**: pgTAP against the local database in a transaction rolled back; jest and vitest; on the web against the local stack, the quote shown above the box and in the message, and the message's parts in the database. The agent's reply wasn't tried locally (no engine running).
