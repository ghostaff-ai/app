# A decision is in the deck and in its agent's chat, answered in either

**Summary:** Every decision shows in the deck and as a card in its agent's chat: buttons or your own words, one line once answered, its words also your message; a plain message is always conversation.
**Binds:** apps/mobile/components/chat/DecisionInChat.tsx, apps/mobile/components/ZoomScreen.tsx, supabase/migrations/20261217980000_message_of_decision.sql, supabase/migrations/20270102100000_answer_words_in_chat.sql

**Context.** On the beta 72 of 75 decisions reached the chat only as a line of text, since runs open nearly all of them.

## Decisions (Álvaro, 2026-12-17)

1. **Every decision is in the deck and in its agent's chat, always.** Set aside: the agent choosing where each goes, which leaves the person wondering where one went. A message draws its first three and «Ver las otras N en Decisiones».
2. **The card has what it takes to answer**: the question, the short context (`faceOf`), one picture or drawing, and each answer as a button with what it does. A video is a line that opens the whole decision.
3. **A tap grows the card into the whole decision** (`ZoomScreen`, over the chat), and closing shrinks it back, with the chat where it was. Set aside: unfolding inside the chat.
4. **Buttons, or your own words.** «Responder con mis palabras», or replying to a message with one open decision, makes what the box sends the decision's answer (`nota`); the bar above the box says so. **Words given with an answer, alone or beside a button and from anywhere, are also your message in the chat** (Álvaro, 2027-01-02), quoting the decision and what you chose: in the chat where it was asked, else the agent's own. The database posts it with the answer (`post_answer_words`), «Deshacer» takes it away, and it can't be edited. The agent is woken by the answer and never answers the message too. Someone who may not write in that chat leaves only the answer. A button alone posts nothing: the card says it. A spoken answer becomes words in the box first. A plain message is always conversation.
5. **Answered, it is one line**: «Elegiste: El viernes», with «Deshacer» for 30 seconds, after which the agent goes on with it (founder, 2026-12-24: a fixed time, so the agent needn't wait for the engine's next round).
6. **A rule or a high-stakes decision is answered only on the whole decision**, so the pick stays hidden until you choose.

## How a run's decisions get there

The run's message is posted at once, naming them in text. After the sync, `attachDecisions` swaps those lines for `decision` parts. If a row is missing or the write fails, the lines stay. Messages from before this keep their text.

**Seen on the beta (2026-12-22):** since 2026-12-18 the messages of runs carry their decisions as cards; three of them, answered by Álvaro, each started that agent's next run within five minutes, and it ended well.
