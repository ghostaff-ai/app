# A decision in the chat: answered, zoomed into and replied to from its card

**Priority:** high — on beta 72 of the 75 decisions since 2026-12-01 reached the chat only as a line of text
**Gate:** soak:Álvaro answers a decision a work run opened from its card in the chat on the beta
**Next:** once he has, check on beta that the run's message carries `decision` parts and the answer started the agent's next run; then retire this plan to docs/decisions/

Álvaro, 2026-12-17: «I think we should also have a widget to embed the Decision into the chat. So from the chat you can zoom in into the decision. And also you can answer normally with different options.» A chat agent's decision already had a small card (decision-model.md, decision 5: the question and its buttons); a work run's had none, and runs open nearly all of them.

## Decisions (Álvaro, 2026-12-17)

1. **Every decision is in the deck and in its agent's chat, always.** Set aside: the agent choosing where each goes, which leaves the person wondering where one went. A message draws its first three and «Ver las otras N en Decisiones».
2. **The card has what it takes to answer**: the question, the short context (`faceOf`), one picture or drawing, and each answer as a button with what it does. A video is a line that opens the whole decision.
3. **A tap grows the card into the whole decision** (`ZoomScreen`, over the chat), and closing shrinks it back, with the chat where it was. Set aside: unfolding inside the chat.
4. **Buttons, or your own words.** «Responder con mis palabras», or replying to a message with one open decision, makes what the box sends the decision's answer (`nota`), not a message; the bar above the box says so. A spoken answer becomes words in the box first. A plain message is always conversation.
5. **Answered, it is one line**: «Elegiste: El viernes», with «Deshacer» while the agent doesn't have it.
6. **A rule or a high-stakes decision is answered only on the whole decision**, so the pick stays hidden until you choose.

## How a run's decisions get there

The run's message is posted at once, naming them in text. After the sync, `attachDecisions` swaps those lines for `decision` parts. If a row is missing or the write fails, the lines stay. Messages from before this keep their text.

## Tests

Jest covers the card and the box, `jobsStore.db.test.ts` the engine's write, and `.maestro/flows/ci/decision-in-chat.yaml` the whole of it on Android: a button, «Deshacer», the whole decision opened and closed, and an answer in words that is stored as the answer and posted as no message.
