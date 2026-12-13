# Decision deck: what three rounds of decision cards found, and why the experiment stopped

**Summary:** The decision-deck experiment is retired after three rounds; swipe against tap, if it still matters, is measured later from the beta app's real answers.

**Decision (Álvaro, 2026-12-09, /advance decision 16, option A).** The experiment is retired, here, with what rounds 1–3 found; the plan (`docs/plans/ongoing/decision-deck.md`) is gone. Round 3 on the phone is not run. The product question it served is settled in the shipped deck (three-tabs.md, empresa-equipo-decision.md), and the bench it used, `/decide` decks, was paused the same day (decisions now come as text plus one artifact each). If swipe against tap still matters, it is measured later from the beta app's real answers, as a new idea.

**What rounds 1–3 found.**
- **No swipe on a computer.** In rounds 1 and 2 he never swiped: the button beside the card won with a mouse. Swipe was never tried on the phone.
- **Picks get rubber-stamped on confirmations.** Every pick taken in round 1 with no context opened; round 3 was all picks taken in chat («I take your recommendation in all»).
- **Real decisions take longer** (median 31 s against 10 s for confirmations), and the context gets opened.
- **A card needs a «question» option.** In round 2 he used «Something else…» to ask rather than answer; every card now offers it (agent-skills `a393b99`).
- **Yes/no approvals of plans already written need no deck**: one message with the picks got the same answers.

**Options not taken.** (B) park it until `/decide` is reworked, keeping an open plan for a tool just set aside; (C) run round 3 now with today's `/decide`, on a format being replaced by artifacts.

## The experiment, as the plan had it

Álvaro asked (2026-11-21) for a way to take decisions that leaves him the most attention: things he can see (a picture when it helps), always a choice with the preferred option pointed out, and in Ghostaff something as easy as swiping. We tested it on his real decisions, with agent-skills' `decision-deck` skill (a claude.ai page with the cards in a store), and Ghostaff takes the shape that wins. The cards use the same fields as Hoy's card and Órdago's `por-decidir`, so nothing has to be rebuilt.

## The tension to settle with numbers

app-design.md decision 7 says **no swipe to answer**; swipe-to-hire.md wants swiping. Round 1 alternates: odd cards swipe (right takes the pick), even cards use named buttons. Swipe is only ever offered on a decision that can be undone.

## What the research says (2026-11-21, desk research, 20 sources)

- **Overload is conditional.** The jam study's effect averages out to about zero across 50 experiments (Scheibehenne 2010). It does happen when there is no clear best option, time is short, preferences are unformed and one must be picked (Chernev 2015): an agent's decision has all four. Keep 2–3 options, one marked.
- **A marked pick works as a default** (Jachimowicz 2019, d≈0.68, larger when it reads as an endorsement), and explanations raise acceptance whether the AI is right or wrong (Bansal 2021). Asking for the human's pick before showing the agent's cuts over-reliance (Buçinca 2021), at a cost in pleasantness. Use it only on high-stakes cards.
- **One checkable reason** helps; a reason that is hard to verify does nothing (Vasconcelos 2023).
- **Order biases a swiping queue:** acceptance fell about 27% from first to last profile (Pronk & Denissen 2020). Keep queues short, put the weightiest first, or shuffle.
- **Decision fatigue did not replicate** (Hagger 2016; Vohs 2021). The reason for short queues is time and order drift, not depletion.
- **In practice:** swipe is hard to discover and read as destructive (NN/g), so every swipe has a visible button and an undo; HEY's Screener and Linear's triage keep every answer reversible and offer «snooze».
- Sources: [Chernev 2015](https://doi.org/10.1016/j.jcps.2014.08.002), [Pronk & Denissen 2020](https://doi.org/10.1177/1948550619866189), [Buçinca 2021](https://arxiv.org/abs/2102.09692), [Vasconcelos 2023](https://arxiv.org/abs/2212.06823), [Bansal 2021](https://arxiv.org/abs/2006.14779), [NN/g on swipe](https://www.nngroup.com/articles/contextual-swipe/), [Linear triage](https://linear.app/docs/triage), [HEY Screener](https://help.hey.com/article/722-the-screener).

## What each round measures

Per card: seconds to answer, whether the context was opened, whether the pick was taken, swipe or button, take-backs, «Decide later». Over rounds: whether the pick is taken more on swipe cards (rubber-stamping), and whether take-backs follow fast answers.

## Rounds

| Round | Date | Cards | Shape | Median s | Picks taken | Context opened | Taken back |
|---|---|---|---|---|---|---|---|
| 1 | 2026-11-21 | 6 of 9 in the deck, 7–9 in chat («all of your picks») | swipe on odd cards, buttons on even; swipe-to-hire's 4 questions and the deck's own 5 | 10 (first card 237, reading the page) | 6 of 6 | 0 | 0 |
| 2 | 2026-11-21 | 8 | real decisions from 5 repos, shuffled; 1 high-stakes (your pick first) | 31 | 6 of 8 (1 other option, 1 question) | 2 | 0 |
| 3 | 2026-11-22 | 8, all in chat | 7 swipe cards for the phone, 1 high-stakes | — | 8 of 8 («I take your recommendation in all») | — | — |

Round 1, first 6 cards: **he never swiped.** On all three swipe cards he pressed «Take my pick →». On the computer with a mouse, the button beside the card won; swipe has to be tried on the phone before it counts. Every pick taken, no context opened: either the cards were clear or the pick was rubber-stamped (open question 1).

Cards 7–9 (Álvaro, 2026-11-21, in chat): keep testing swipe against buttons; keep measuring; and round 2 uses the research's rules. The skill now hides the pick on `stakes: high` cards until he has chosen, then lets him keep his or switch, and decks are seeded shuffled (agent-skills `807e8b1`).

Round 2 ([deck](https://claude.ai/artifact/Nj1j5ogFDJcEogCZy9gtyb)): again **no swipe** (computer). Slower than round 1 (31 s against 10): real decisions take longer than confirmations. On the high-stakes card he chose our pick blind. He went against the pick once (Secretaría starts by herself) and used «Something else…» once, to ask a question rather than answer: a card should make room for «I need to know X first». Every card now offers it by name (agent-skills `a393b99`); it records `choice: "question"`, and the agent answers it in the card's context for the next round.

Round 3 ([deck](https://claude.ai/artifact/YHi5SxCCrJ988v5gkEp74A)): never opened; he took every pick in chat. Swipe is still untested. Four of the eight cards had already been decided by another session the day before: the collector read plans without pulling first (the `decide` wrapper now pulls). Yes/no approvals on already-written plans may not need a deck at all: one message with the picks got the same answers.

## Open questions an experiment should answer

1. Does the marked pick get taken more on swipe than on buttons, and is it then taken back more?
2. Where is the stakes line above which «your pick first» pays off?
3. Does a picture beat text, or only when the decision turns on a quantity or time?
4. Is opening the context a sign of engagement or of a badly written card?
