# An agent at work looks alive: its ghost, its steps, its words flowing in

**Summary:** While an agent replies its ghost moves, its steps show live and open, and its words flow in at reading pace; with reduced motion nothing moves.
**Binds:** apps/mobile/components/chat/working/**, packages/shared/src/steps.ts

**Context.** Jaime, 2026-12-12: «el escribiendo es una mierda porque lo miro y no me dice nada». He picked A+B+C of [five animated mockups](https://claude.ai/artifact/QSg8HfwqVZ4p6zdW5hZ5fZ). Built in #256 and #281.

## Decisions (Jaime, 2026-12-12)

1. **The ghost is alive** beside the working bubble: it floats with a glow that beats while the agent thinks, leans toward the text while it writes, and smiles when it finishes (the ghost's `happy` picture, as in the decision deck).
2. **What it does, live, and it opens.** The step line has a light running across it and the icon of what it is doing. A tap opens the list of steps: the ones done with a ✓ in grey, the current one beating, and under each what it looked at. Once done, «✓ 3 pasos · 10 s» opens the same list.
3. **The words flow**: the text shows word by word at a reading pace, with a caret beating at its end; when much arrives at once it speeds up so it never falls behind. A reply already finished when the chat opens shows whole, with no animation.
4. **The header says it**: under the agent's name, «mirando tu Gmail…» while it works, as «está escribiendo…» for a person.
5. **Done steps keep their line** with a ✓ in grey, not rewritten in the past tense (sixty lines to rewrite). The detail under a step is **what it looked at** («proveedores/gestoria.md», «“factura gestoría” en tu correo»), not what it found (that would be tool by tool).
6. **Reduced motion**: when the phone asks for less motion, nothing moves; the same information shows still.
7. Everywhere an agent replies (its chat, General), phone and web.

## What it rests on

- **No new native module**, so it ships over the air.
- **Each new word appears without a fade**: a nested text run's opacity can't be animated on iOS and Android.
- **Steps have a column of their own, `messages.step_items`**: builds from before draw each item of `steps` as text and would crash on an object. `steps` goes once no supported build reads it.
- **A detail never carries a secret**: a link's is its site only, since its path or query may hold a token.
- **A paused reply isn't at work**: its sentence shows still, beside a clock.

What its reviews left undone is in [agent-working-look-leftovers](../plans/ideas/agent-working-look-leftovers.md).
