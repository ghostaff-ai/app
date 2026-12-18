# A fourth tab: the company's roadmap and its tasks, filled from what people say, worked by people and ghosts

**Priority:** medium — Jaime decided the shape and Álvaro agreed to a fourth tab (2026-12-18)
**Gate:** decision:Jaime or Álvaro picks A, B or C in [the mocks](https://claude.ai/artifact/FFg8auUzKfA9jhQXPYYnJL) and answers the open questions below (recheck 2026-12-22)
**Next:** with the pick, move this plan to ready/ and write the record format for `tareas/` and `hitos/` beside `por-decidir/`

**Goal:** Each space has a simple tab that shows what the company will do in the coming months (milestones) and what is being done now (tasks). Tasks are written by hand or proposed by Dirección from what people say. A task can be given to a person or to an agent, and an agent given one works on it.

## Context

Jaime, 2026-12-18: «ghostaff puede ser también para proyectos un gestor de tareas como lo es Trello o Rally [...] así también nuestros agentes pueden tener contexto. Estas tareas o bien las pone la gente manualmente o bien cuando nos mandamos audios Álvaro y yo por General los agentes sacan roadmap». On where it goes: «4ª pestaña, que sea sencilla pero productiva, así también uno tiene una visión de qué va a hacer en su empresa en los próximos meses, o sea rollo roadmap y mapa de tareas».

Why it fits:

- **Ghostaff uses Ghostaff** (AGENTS.md). Our own roadmap lives in Trello: many plans here start as a Trello card («hablar por audios», «permisos de escritura en chats»…). The agents can't see it.
- **It's the context agents lack most.** They know what is in the record (memory, decisions), not what matters now or what comes next.
- **The parts exist.** Decisions are files in the record (`por-decidir/*.yaml`) synced to the database, with the agent that asks and a card ([decision-model.md](../ongoing/decision-model.md)). General's voice notes are transcribed and reach the agents as a daily summary ([general-chat.md](../ongoing/general-chat.md)). Dirección already files what it is given ([direccion-files-everything.md](../ongoing/direccion-files-everything.md)). Agents already start on a schedule, a routine or a person's message ([agent-wake-ups.md](../ongoing/agent-wake-ups.md)).

What it is **not**: a Trello or Rally clone. No custom columns, sprints, story points, labels or custom fields. What nobody else has is that the board fills itself from what people say, and that a ghost can be given a task.

## Decisions (Jaime, 2026-12-18)

1. **A task can be given to an agent**, which then works on it, not only to a person.
2. **The roadmap is milestones that group tasks.** No separate «roadmap» object.
3. **It is a fourth tab**, simple but useful: a view of the months ahead, plus the map of tasks. This changes [three-tabs.md](../ongoing/three-tabs.md) (Álvaro, 2026-11-23); Álvaro agreed on 2026-12-18. In the mocks it is third: Equipo · Decisiones · Plan · Empresa.
4. **Dirección proposes and does not create.** A task it gets from a voice note or a chat is a proposal that a person accepts with one tap. An «igual deberíamos…» is not a task, and a board full of noise stops being read. Each proposal links to what it came from (the voice note or the message), as the business brain links every answer to its source ([business-brain.md](../ongoing/business-brain.md)).

## Mocks (2026-12-18)

[Ghostaff: la pestaña Plan, opciones](https://claude.ai/artifact/FFg8auUzKfA9jhQXPYYnJL), with made-up Ghostaff data:

- **Three shapes of the tab.** A: the months on a strip on top, then Dirección's proposals, then «Ahora» (my pick). B: one milestone per month down a timeline, this month's open with its tasks. C: a board by state (Por hacer · En marcha · Hechas) filtered by milestone, proposals as dashed cards.
- **Five states, drawn on A:** the first day (empty: tell Dirección by voice, bring from Trello, write a milestone); reviewing what Dirección got from a voice note (the transcript with what it picked out highlighted, a vague «igual deberíamos…» left unticked); a milestone open (progress, why, where it came from, a line from Dirección on whether it gets there); an agent's task that waits on a decision (the decision in place, what it has done); a new task (the owner can be a person or a ghost, and a ghost starts on save).
- **The desktop:** the six months across, the board below, the proposals on the side.

## Words

Every new concept has to say how it differs from what exists:

- **Decision**: needs a person's yes, no or pick. Lives in Decisiones.
- **Task**: something to be done once, with an owner (a person or an agent), a state and maybe a date. Lives in the new tab.
- **Routine**: something an agent does again and again ([agent-routines.md](../ongoing/agent-routines.md)).
- **Milestone**: a named goal with a target month that groups tasks («Android en la tienda», «Primeros 10 clientes»).

A task can wait on a decision: an agent working on a task asks with `pedir_decision`, and the task shows «Espera tu decisión» until it is answered.

## Design (proposal)

### The tab

Top to bottom on a phone:

1. **Próximos meses**: the milestones on a strip of months (this one and the next five). Each shows its name, its month and its progress («3 de 7»). A tap opens it, with its tasks.
2. **Propuestas de Dirección**, only when there are any: each a line with its source («del audio de Álvaro, 17 dic») and «Añadir» / «Descartar». «Añadir» lets you change the milestone and the owner first.
3. **Ahora**: tasks in progress, then the next ones, each with its owner's face or ghost, its milestone and its date. Three states only: **Por hacer · En marcha · Hecha**.
4. A «+» to write a task: by text or by voice note (Dirección turns the audio into one or more proposals).

On a desktop: the strip on top and the tasks below grouped by milestone. A board with the three states as columns is the one view worth adding there.

### A task given to an agent

- Whoever can talk to that agent can give it a task (the same rule as writing to it in its chat: [chat-permissions.md](../ongoing/chat-permissions.md)). No new permission.
- Giving it wakes the agent: a fifth way to start next to person, schedule, routine and spare use (`AgentRun.origin` `task`), as agent-wake-ups.md wants. It works in its own chat, so what it does is seen where everything else is.
- On the agent's card in Equipo, «Trabajando…» names the task. When it finishes, it marks it «Hecha» and says so in its chat, or asks a decision and the task waits.
- An agent can propose tasks too, for itself or for others, by the same proposal path as Dirección. It does not create them.

### Where Dirección finds tasks

- **General**: from the daily summary it already gets, Dirección pulls out what sounds like something to do, with an owner and a date when they were said. Those are proposals.
- **Any chat with Dirección**: «apúntame que…» or a voice note about plans.
- **The record**: when a milestone's tasks are all done, Dirección asks whether to close it or what comes next.

### Agents read it

Every agent gets the open milestones and its own open tasks in its context, next to its memory. That is the «context» Jaime wants: Marketing knows Android ships before Christmas without anyone telling it.

## Open questions (with my pick)

1. **Where tasks live.**
   a) Files in the record (`tareas/*.yaml`, `hitos/*.yaml`), synced to the database like `por-decidir/`. Same pipeline as decisions (`porDecidir.ts`, `recordSync.ts`), history in git, agents on the runner read them as files, one repo per organisation holds. **← pick**
   b) Rows in the database only, read by agents through a tool. Simpler for frequent changes of state, but a second model next to decisions, and the runner's agents wouldn't see them in the record.
   A change of state is a commit; check that the record store takes that rate before building.
2. **The tab's name.** «Plan» (short in the bar, works in a personal space too) **← pick**, «Hoja de ruta» (too long for the bar) or «Tareas» (loses the months-ahead view).
3. **Where proposals show.** In the new tab, on top **← pick**, or as cards in Decisiones. The deck is for what blocks the company; filling it with «¿añado esta tarea?» buries real decisions.
4. **Bringing Trello in.** Import our own Trello board once, so Ghostaff starts with its real roadmap. A lasting sync with Trello or Asana for customers who already use them is later, if they ask.
5. **A personal space.** The same tab («Plan»), for the person's own goals and to-dos. Or hide it there at first.
6. **Dates.** Milestones by month only; tasks with an optional day. No start dates or durations: that is the Gantt chart we are not building.

## Out of scope

Sprints, story points, custom columns, labels, task dependencies beyond «waits on a decision», time tracking and Gantt charts.
