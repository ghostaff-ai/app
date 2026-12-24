# The decision model: who asks, options with a pick, stakes, and an answer that wakes the agent

**Summary:** A decision has the agent that asks, up to three options with its pick and its stakes; it shows in the deck and in the chat, and its answer wakes the agent once.
**Binds:** apps/engine/src/decisionWakes.ts, apps/mobile/lib/deck.ts, packages/shared/src/record/porDecidir.ts

## Decisions (Álvaro, 2026-11-25)

1. **Where a decision lives when the organisation has no record.**
   a) In the database, written by the engine when an agent asks; an organisation with a record still gets its file, and the record wins there, as today. **← pick:** it unblocks every organisation now; a record for everyone is its own project.
   b) Give every organisation a record first (a git repo we host), and keep decisions file-only.
2. **Options instead of OK/No.** A decision carries 2 or 3 options, each a short verb phrase and what happens with it («Con esto…»), one marked as the agent's pick. Yes/no is two options. In por-decidir: `opciones: [{id, texto, con}]` and `recomienda: <id>`; files with only `recomienda`/`con_si`/`con_no` keep working as two options. The answer becomes the option's id, and «took the pick» is what counts towards earned autonomy. **← pick**
3. **Stakes.** An optional `importancia: alta`. A high-stakes card can't be swiped, and hides the agent's pick until you choose, then lets you keep yours or switch (the decision deck's research: «your pick first» cuts rubber-stamping, used only where it matters). **← pick.** The alternative: no swipe, pick shown.
4. **The agent that asks.** `decisions.agent_id`, the agent row: set by the engine when an agent asks from Ghostaff; matched from `propone` by the sync for a record's files (by name, then by ghost). The card shows that agent's ghost and name, and «Preguntar» opens *its* chat. **← pick**
5. **How an agent asks.** An engine tool, `pedir_decision` (question, options, pick, one quoted line, sources, due date, stakes), for chat agents and the runner. The card shows in the agent's chat, in the message where it asked, and in the deck; answering in either answers both. With a record, the engine also commits the file. **← pick**
6. **The action cards become decisions.** An `agent_actions` approval is a decision whose options are «Aprobar» and «No» and whose answer runs (or drops) the stored action. One card, one place to look: the deck and the chat. **← pick**, as the last of the three pull requests.
7. **«Preguntar»** opens the asking agent's chat with the card quoted above the box; your message carries the decision, so the agent answers in its context. A card you asked about shows «Preguntaste» in the deck. **← pick**
8. **Order of work:** three pull requests, each landed when green.
   1. The model and the format (1–4): Órdago's README first, then the sync, the database, the deck showing options and stakes.
   2. Agents asking (5, 7): the tool, the card in the chat, «Preguntar».
   3. Action cards as decisions (6).
   **← pick**

## What this binds

- Órdago's panel keeps working with every file: the new fields are optional, and an answer to an option is also written as `decision: ok` when it is the pick and `no` otherwise, plus `opcion: <id>`, so its history CSV stays the same shape.
- A rule (`tipo: regla`) is still signed in its own words, on its own screen.
- «Más tarde» (step 2) is unchanged.
- **The answer wakes the agent, once** (`agent_woken_at`): one turn in the chat it asked in, after the answer is in the record, some 40 seconds after it was given: 30 to take it back, then the agent starts (founder, 2026-12-24). That is the asking agent's own chat or its direct helper's ([agents-under-agents](../plans/ongoing/agents-under-agents.md)); in any other chat it isn't woken.

**Seen on the beta (2026-12-22):** four decisions asked in a chat and answered there or in the deck, each followed by one turn. Two that Dirección asked in Correo's chat were passed over, fixed in #405.
