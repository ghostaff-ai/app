# Dress your ghost: a character creator for each agent

**Priority:** medium — Álvaro (2026-12-13): «that would be amazing … really, really good»; it makes each agent feel like the organisation's own, not a stock figure
**Gate:** blocked:the clean modular ghost model (one base body, eyes as shape keys, a bone in each hand, every object apart; asked of Berto, [gamification.md](gamification.md#in-the-app-álvaro-2026-11-16))
**Next:** a look board: a mockup of the creator on the six ghosts we have, so Álvaro picks which parts can change and how the screen feels, before any model work

Álvaro, 2026-12-13: like a video game's character creator, you change how an agent's ghost looks and give it a look and style of its own, with many options to pick from.

## Today

- An agent is drawn as one of six fixed ghosts (`agents.ghost`, a check on `base`, `secretaria`, `incorporacion`, `finanzas`, `redes`, `productor`; migration `20261117000000_agents.sql`). Each is a whole GLB of 1.8–3.2 MB in `apps/mobile/assets/ghosts/`, plus two pictures (normal and `-happy`) used everywhere a ghost is small: cards, chat, the working bubble, Equipo.
- The ghost is picked once, in «Nuevo agente»; nothing changes it afterwards.
- The look rules so far ([gamification.md](gamification.md)): one family, not one body; a glowing iridescent material shared by body, clothes and props; agents told apart by silhouette and props, not colour; expressions from the eyes' shape.

## The idea

A screen on the agent's card, «Cambiar su aspecto», with the live ghost on top and the parts below, each a short row of choices:

1. **Body**: the base shape and its hem.
2. **Eyes**: the shape set (round, sleepy, sharp…), which still carries the expressions.
3. **On the head**: hat, cap, headphones, glasses, nothing.
4. **Clothes**: collar, tie, scarf, apron, nothing.
5. **In the hands**: a prop per hand (calculator, phone, clipboard, megaphone, coffee), hung from the hand bones.
6. **Glow**: the gradient's hues, if colour is allowed back in (below).
7. **Signature move**: the little animation it does when it finishes.

A random button, and the six ghosts of today as starting presets.

## How it could fit

- **One base, many parts.** Only the modular model makes this possible: today each ghost is one welded mesh. With the base body, the eyes as shape keys and each object apart, an appearance is a list of parts loaded onto one body, and every part works on every agent.
- **Stored beside `ghost`, not instead of it** (add before remove): an `appearance` jsonb on `agents`, readers tolerant (an unknown part is left off, a missing appearance falls back to `ghost`), so installed apps keep working.
- **The main agent can change it too** (code rule 6): «ponle gafas a Finanzas» in the chat, as a proposal an owner approves, through the same service function as the screen.
- **The small pictures**: every combination can't ship as a PNG. Either the app draws a snapshot of the live ghost once and caches it, or the small ghost is layered 2D pieces. To decide in the first technical slice.
- **Size**: parts load on demand, so the app doesn't grow with each new hat.

## Open, for Álvaro (how people will feel it)

- **Colour**: the rule today is that props share the glow and agents differ by silhouette. A creator wants colour; does it come back, and how much?
- **Who may change an agent's look**: owners only, or anyone who talks to it.
- **Earned or free**: every part free from day one, or some unlocked by the agent's level and the company's milestones ([gamification.md](gamification.md), ideas 1–3). A tool connected could appear as its prop in the ghost's hand.
- **How much a business user wants this**, and whether it stays one tap away so it never gets in the way of the work.
