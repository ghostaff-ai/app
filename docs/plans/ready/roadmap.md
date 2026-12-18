# A fourth tab: the company's roadmap and its tasks, filled from what people say, worked by people and ghosts

**Priority:** medium — Jaime decided the shape and Álvaro agreed to a fourth tab (2026-12-18)
**Gate:** decision:Jaime or Álvaro answers open questions 1 (where tasks live), 4 (Trello) and 5 (a personal space) below (recheck 2026-12-22)
**Next:** with those answers, move this plan to ready/ and write the record format for `tareas/` and `hitos/` beside `por-decidir/`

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

## The design (Jaime, 2026-12-18)

Mocks: [Ghostaff: la pestaña Plan](https://claude.ai/artifact/FFg8auUzKfA9jhQXPYYnJL), page «Propuesta» (page «Exploración» keeps the three shapes we started from). Jaime leaned to the board («quizás la C») and left the rest to me: «coherencia, elegancia y simplicidad».

1. **A board, with the milestones on top.** The milestones (one per month, with a ring of progress) are both the roadmap and the filter: «Todo» shows every task; a tap on a milestone shows its tasks, its due date, its progress and one line from Dirección on whether it gets there. No separate milestone screen.
2. **Three states only**: Por hacer · En marcha · Hechas, as a segmented control on a phone and three columns on a desktop.
3. **Dirección's proposals go together**, in one card with an orange dashed border at the top of «Por hacer», with one button, «Revisar». An orange dot on «Por hacer» says there are some. «Revisar» opens the transcript of the voice note with what it picked out marked; each proposal can be ticked and given an owner, a milestone and a date; a vague one («igual deberíamos…») comes unticked.
4. **A task reads the same everywhere**: its title; who (face or ghost), and its milestone when not filtered; on the right only what matters: «Trabajando» (violet, an agent at work), «Te espera» (orange) or the date.
5. **Colour**: orange only for what waits for you, violet only for a ghost at work, as in the rest of the app.
6. **A new task** asks what, who (people and ghosts in one list), milestone and date. Choosing a ghost turns the button into «Dársela a …»; it starts on save.
7. **An agent's task** shows the decision it waits on in place, and what it has done so far, with a way into its chat.
8. **The first day**: «Cuéntaselo a Dirección» by voice, «Traer de Trello», or «Escribir un hito».
9. The tab is third: Equipo · Decisiones · Plan · Empresa.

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
