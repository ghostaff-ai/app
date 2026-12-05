# Every card on the deck opens a screen that explains it and lets you ask

**Priority:** high — a decision you can't understand can't be decided (Jaime, 2026-12-02)
**Gate:** none
**Next:** check both on the beta with a real proposal from Dirección (open it from the deck, ask about it, answer it; it should close at the first try), then retire this plan to docs/decisions/. PR 1 landed in [ghostaff-ai/app#187](https://github.com/ghostaff-ai/app/pull/187) on 2026-12-02, PR 2 in [ghostaff-ai/app#189](https://github.com/ghostaff-ai/app/pull/189) on 2026-12-03

Jaime, 2026-12-02, on the beta: «ahora me ha mandado la decisión de… es que no me acuerdo ni lo que era. Y yo pincho en esa decisión y el tema es que ahí tendría que haber más información e incluso yo podría preguntar [...] sale como un titular y claro, pues a veces no se entiende. Entonces, si no se entiende ese titular de la decisión, ¿cómo va el usuario a tomar una decisión? Estaría bien que al pinchar se llegase a otra pantalla y en esa pantalla pues se pudiese hablar con el agente, hablar con dirección». He never reached a screen: he saw only the card's headline.

What he saw was a photo proposal from Dirección (agent-photo.md): «¿Añado «…» a mi foto?». Three things got in the way:

- **Nothing on a card says it opens.** The tap is only in the accessibility hint.
- **Each kind of card opens somewhere else.** A decision opens its screen (`DecisionView`: «Todo el contexto» folded, «Preguntar a …» as small text at the bottom); an agent's action opens the conversation it came from; a photo proposal opens the agent's page, where it is one block among others.
- **The face folds what explains it first.** On a small phone the proposal's block and its why are the first things hidden.

## Decisions (Jaime, 2026-12-02)

1. **One screen for every card** (option A). A decision, an agent's action and a photo proposal all open the same screen, laid out the same way: who asks, the question, everything that explains it open (no «Todo el contexto» to unfold), the block itself for a proposal, what happens with each answer, and the answer buttons. Answering there works for all three, through the same function the deck uses.
2. **«Pregúntale a <agente>» is the screen's second action**, a box above the answer buttons that opens the agent's chat with the card quoted above what you write. A decision uses `ask_about_decision`, as today. An action opens the conversation it came from, where its card is. A photo proposal gets the same as a decision: a quote part the engine reads, so the agent knows what is being asked about. From that chat you can @ Dirección or anyone else.
3. **Every card shows that it opens**: «Ver detalles · Preguntar» on its face.
4. **A photo proposal says what the photo is** on its screen, in one line: what you see on the agent's page, blocks it keeps.

**Rejected: a conversation inside the decision's screen** (option B). It is a new kind of conversation, with its own data and its own replies in the engine, and what is said there would not be in the agent's chat, where everything else is.

**Not this plan:** how agents write their questions (what Jaime calls «el contenido de los agentes»). A clearer screen shows the question better; it doesn't write it better.

## PRs

1. **The screen for every card.** `DecisionView` takes any card: a decision from `decisions`, an action from `agent_actions`, a proposal from `agent_photos`, each by its own route. One answering function shared with the deck (`useDeck.act` today). The context open; «Pregúntale a …» as a box; «Ver detalles · Preguntar» on the deck's card. For a proposal, «Pregúntale» opens the agent's chat without a quote until PR 2. The end-to-end flow `answer-decision.yaml` taps the card and answers on the screen.
2. **Asking about a photo proposal.** A `proposal_quote` message part (agent, title) written by a new `ask_about_proposal(agent, title, body)`, checked like `ask_about_decision`, with a pgTAP test; the engine's context (`apps/engine/src/context.ts`) gives the agent the proposal it is asked about; the chat shows the quote as it does a decision's.

## Left to the builder

The routes (one per kind under `decision/`, or the kind as a parameter), and whether the action's screen links to its conversation besides «Pregúntale».

## PR 1, tasks

- [x] **Where a card opens** (`lib/deck.ts`): `decisionHref` sends each kind to its own screen: `/decision/<id>`, `/decision/accion/<id>`, `/decision/foto/<agentId>`. `deck.test.ts`, `ActionInDeck` and `ProposalInDeck` expect the new routes.
- [x] **One answering function** (`lib/answerCard.ts`): `answerCard(engine, card, 'ok' | 'no', option?)`: a proposal through the engine (`answerPhotoProposal`), an action through the engine (`decideAction`), a decision with `answerDecision`. `useDeck.act` calls it for everything but «Más tarde»; the action's and the proposal's screen call it too.
- [x] **An action or a proposal by its route** (`useCard(kind, id)` in `lib/hooks/useDecisions.ts`): the one card out of `listPendingActions` or `listPhotoProposals`; gone (answered elsewhere) reads as «Ya no está pendiente».
- [x] **The screen** (`components/card/`): the header (who asks, when) and «Pregúntale a <agente>» shared by `DecisionView` and a new `CardView` for actions and proposals. `DecisionView` shows the context open and the box instead of the small «Preguntar a» link. `CardView` shows the action's preview, or the proposal's block, its why and what the photo is, and its two buttons; an answer reloads the deck and goes back. Routes `app/(app)/decision/accion/[id].tsx` and `decision/foto/[agentId].tsx`.
- [x] **The card says it opens** (`DecisionDeck.tsx`, `Face`): «Ver detalles · Preguntar» in ink with a caret, for every kind, instead of the muted «Toca para…» line.
- [x] **Checked**: jest for the routes, the loader and both screens; `answer-decision.yaml` still passes (it taps the card and answers on the screen); on the web against the local stack, a decision, an action and a proposal each opened and asked about, the action turned down (the proposal's answer needs a record, which the local test space had none of: its refusal showed and the screen stayed). The Android flow ran in CI.

## PR 2, tasks — landed in [ghostaff-ai/app#189](https://github.com/ghostaff-ai/app/pull/189)

- [x] **The database**: `ask_about_proposal(target_agent, title, body)` writes a `proposal_quote` part (agent, title) and the words in the agent's chat; whoever may talk to it, about the proposal it has now (`proposal not found` otherwise), never another organisation; `ask_about_proposal.test.sql`. Classified `never` in `settings.ts`.
- [x] **The engine** reads it to the agent as «[Pregunta sobre el bloque «…» que propusiste para tu foto.]» (`context.ts`, `decisionAsks.test.ts`).
- [x] **The app**: «Pregúntale» on a proposal opens the agent's chat with `foto` (the title); the box above says «Sobre su propuesta para la foto»; the message shows the quote, which opens the proposal's screen (`ProposalQuote`). `useAgentChat.askAbout` takes a decision or a proposal (`Asking`).
- [x] **Checked**: pgTAP against the local database in a transaction rolled back; jest and vitest; on the web against the local stack, the quote shown above the box and in the message, and the message's parts in the database. The agent's reply wasn't tried locally (no engine running).
