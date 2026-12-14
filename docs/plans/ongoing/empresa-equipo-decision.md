# Empresa as the company's Ghostaff, Equipo as cards, and a decision you can read to the end

**Priority:** high — the founders' daily screens (Álvaro, 2026-12-09)
**Gate:** none
**Next:** all four PRs landed; try them on the beta app, then retire this plan

Álvaro, 2026-12-09: «I don't like the tab Empresa. I don't like that the main ghostaff agents are also showing like a dashboard widget right there [...] that place is more for the overview of the ghostaff system of the company [...] how much have we spent. That should be really in front and useful. Also to change the tools [...] the information about the actual widgets of each agent should be more in team directly». On decisions: floating buttons that stay with you; content «more like an artifact», which the agent can draw on, not only text; «fully scrollable [...] I don't want to click Ver más»; «just two or maybe three [buttons] and then one to add a comment myself»; «the company name should be only present in Empresa»; «in the decisions we should be as minimalistic as possible [...] maybe we could even hide a bit the navigation».

The drawn options: [Empresa y Equipo: opciones](https://claude.ai/artifact/2bM5YeYsVqdYEEy6ccuKUo). He picked **Equipo B** and **Decisión C**, with one change: **a swipe down moves to the next decision and sends this one to the end of the queue**; and «go with the rest» (my picks below).

It reverses, on his word, team-board.md decision 2 (agents large, two per row, on a stage) and three-tabs.md decision 11 (Empresa's order); and replaces the deck's card with its «Ver detalles» (card-screen.md decision 3: the card and its screen become one).

## Decisions (Álvaro, 2026-12-09)

1. **Empresa, top to bottom:** the name (opens the switcher) and «Firmas como…»; **Gasto en IA** this month: the total, by agent, and each subscription's week used; **Herramientas**: the connected accounts as chips, a failing one marked, and «Añadir o cambiar» (Conexiones); **IA**: the AI accounts in their order; **Personas** with «Invitar»; then Memoria, Registro, Archivos, Con quién trabajáis; then **«Tu cuenta»** (your photo, WhatsApp, Instagram, on a screen of their own) and «Cerrar sesión», with «Cambiar de espacio». «Cómo va cada área» (AreaGoals) leaves Empresa for Equipo.
2. **Spending is what `ai_usage` holds:** an API key's estimate at list price, in dollars, marked «aprox.»; a subscription shows its week used, not a cost. No conversion to euros.
3. **No spending cap this round.** It changes how the engine picks an account: its own plan if wanted.
4. *Changed 2026-12-12 by decision 12.* **Equipo is one wide card per agent (version B)**, main agent first, then whoever is at work, then the rest: its ghost, name, tag (`agentTag`: «Te espera · n», «Trabajando…», «Nuevo»), «Ahora: …» while it works else its job, its goal or its first figures from its photo, «Lo último: …» (its last run's summary, with when), and «Hablar» (its chat). The main agent's card adds «Ver lo que espera» when it has decisions. General stays first when there are two people; «Contratar» last for owners. A tap on the card opens the chat, as today (team-board.md decision 4).
5. **The organisation's name only in Empresa**: Equipo and Decisiones lose the space switcher.
6. *(What shows at first is narrower since 2026-12-12, and since 2026-12-14 the ghost is at the left of the question with only its name: [card-media.md](card-media.md), decisions 2 and 6.)* **The decision screen is version C**: dark focus, the agent's ghost glowing on top with «X te pregunta · 1 de n», the question, the recommendation's line, then everything about it in one scroll (context, «Con el sí / Con el no», what the agent drew, options, «Cómo surgió»), no «Ver más», no fold. Floating over it, always reachable: **«No» · write to the agent · the pick**, round, for the thumb, with no band behind them: the page stays readable around and between them as it scrolls (Álvaro, 2026-12-09). The deck card and `decision/[id]` become one view.
7. **Gestures:** swipe right takes the pick; swipe left is «Más tarde» (tomorrow at 8, as today); **a swipe down, from the top of the scroll, sends it to the end of today's queue** and shows the next (local to the session: no snooze is stored). A rule can't be swiped. «Deshacer» stays.
8. **The tab bar hides** in Decisiones while a decision is on screen; a «×» on top leaves to Equipo. When nothing waits, the empty state shows with the tab bar.
9. **Three or more options:** the floating bar keeps three buttons: the pick, «Otra», which opens the other options, and the write button. A high-stakes card keeps its rule: no button marked as the pick.
10. **What the agent draws is blocks the app draws itself**, not free HTML: the photo's blocks (figure, series, goal, list, headlines) plus `bars` (labels and values, one marked) and `table` (rows of cells), in a new optional `bloques` field of `por-decidir/*.yaml`, read tolerantly (an unknown block is skipped). Over the air, themed, dark-mode ready. The format change is written first in Órdago's `por-decidir/README.md` (AGENTS.md rule 4).
11. **Four pull requests**, each landed when green: Empresa (1–3); Equipo, with no name on it (4–5); the decision screen, with no name on Decisiones (5–9); the blocks (10).

## Decisions (Álvaro, 2026-12-12)

12. **Each card says the one thing the agent has for you, whole** (option A of the «Equipo card options» canvas): its ghost, its name, then its open question while a decision of its waits («Te espera»), else its last news, else «Nada nuevo esta semana», never cut short; and its goal bar under it. Gone: the agent's job (it is on its page), «Hablar» (the card opens the chat), the figures and the word «Nuevo» (unread is a violet dot, as in General). The news is the headline its last run wrote (`<titular>`, one sentence of at most 140 characters, which the engine takes out of the message into `agent_runs.headline`), else the first sentence of what it said; a run that said `SIN NOVEDAD` is passed over. **The cards go by what happened last**: whoever is at work, then the newest news or question, and the agents with nothing to tell at the end, the main agent too (`teamCards` in `lib/team/card.ts`).

## Progress

- [x] PR 1 — Empresa, [#203](https://github.com/ghostaff-ai/app/pull/203): spending this month, tools and keys with their logos, IA, «Tu cuenta»
- [x] PR 2 — Equipo as cards, no name in Equipo ([#202](https://github.com/ghostaff-ai/app/pull/202)); «Ahora: …» not built: nothing says what a running agent is doing, so the card shows its job
- [x] PR 3 — the decision screen, no name on Decisiones ([#206](https://github.com/ghostaff-ai/app/pull/206)): the card in focus, round buttons, swipe down to pass; not yet tried on a phone (the sideways swipe inside the scroll on iOS), and on a narrow web window the tab bar can't be hidden
- [x] PR 4 — blocks on a decision ([#214](https://github.com/ghostaff-ai/app/pull/214)): `bloques` in por-decidir (the photo's kinds, `barras`, `tabla`), `decisions.blocks`, `pedir_decision` draws them; not yet seen on a phone
