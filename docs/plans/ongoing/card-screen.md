# Every card on the deck opens a screen that explains it and lets you ask

**Priority:** high — a decision you can't understand can't be decided (Jaime, 2026-12-02)
**Gate:** none
**Next:** PR 1, the screen for every card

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
