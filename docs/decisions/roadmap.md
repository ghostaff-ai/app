# Plan: milestones that group tasks, filled from what people say, done by people and agents

**Summary:** Milestones and tasks are files in the record's plan/; Dirección proposes new ones from what people say, people accept, work already under way is registered without a yes, and an agent given a task takes it up.
**Binds:** packages/shared/src/plan.ts, apps/engine/src/plan.ts, apps/engine/src/planWakes.ts, apps/engine/src/generalPlan.ts, apps/engine/src/codePlans.ts, apps/engine/src/codePlanMirror.ts, apps/mobile/app/(app)/plan/**

## Decisions (Jaime, 2026-12-18)

1. **A task can be given to an agent**, which then works on it, not only to a person.
2. **The roadmap is milestones that group tasks.** No separate «roadmap» object.
3. **It is a fourth tab**, simple but useful: a view of the months ahead, plus the map of tasks. This changes [three-tabs.md](three-tabs.md) (Álvaro, 2026-11-23); Álvaro agreed on 2026-12-18. In the mocks it is third: Equipo · Decisiones · Plan · Empresa.
4. **Dirección proposes what is new, and registers what is already happening** (Jaime, 2026-12-23; it replaces «Dirección proposes and does not create» of 2026-12-18). A new task it gets from a voice note or a chat is a proposal that a person accepts with one tap. An «igual deberíamos…» is not a task, and a board full of noise stops being read. Each proposal links to what it came from (the voice note or the message), as the business brain links every answer to its source ([business-brain.md](../plans/ongoing/business-brain.md)). Work an agent is already doing, or that is already in develop or beta, needs nobody's yes to be on the board; no agent starts work nobody saw ([plan-sees-the-work.md](../plans/ongoing/plan-sees-the-work.md), decision 2).

## The design (Jaime, 2026-12-18)

Mocks: [Ghostaff: la pestaña Plan](https://claude.ai/artifact/FFg8auUzKfA9jhQXPYYnJL), page «Propuesta» (page «Exploración» keeps the three shapes we started from). Jaime leaned to the board («quizás la C») and left the rest to me: «coherencia, elegancia y simplicidad».

1. **A board, with the milestones on top.** The milestones (one per month, with a ring of progress) are both the roadmap and the filter: «Todo» shows every task; a tap on a milestone shows its tasks, its due date, its progress and one line from Dirección on whether it gets there. No separate milestone screen.
2. **Three states only**: Por hacer · En marcha · Hechas, as a segmented control on a phone and three columns on a desktop.
3. **Dirección's proposals go together**, in one card with an orange dashed border at the top of «Por hacer», with one button, «Revisar». An orange dot on «Por hacer» says there are some. «Revisar» lists them (the voice note's transcript with what it picked out marked isn't built: [plan-later](../plans/ideas/plan-later.md)); each proposal can be ticked and given an owner, a milestone and a date; a vague one («igual deberíamos…») comes unticked.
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
- **Routine**: something an agent does again and again ([agent-routines.md](../plans/ongoing/agent-routines.md)).
- **Milestone**: a named goal with a target month that groups tasks («Android en la tienda», «Primeros 10 clientes»).

A task can wait on a decision: an agent working on a task asks with `pedir_decision`, and the task shows «Espera tu decisión» until it is answered.

## On the open questions (Jaime, 2026-12-18)

1. **Tasks and milestones are files in the record**: under `plan/`, synced to the database like `por-decidir/`, through the same pipeline as decisions (`porDecidir.ts`, `recordSync.ts`). History in git, the runner's agents read them as files, one repo per organisation holds. Rejected: rows in the database only, a second model next to decisions that the runner's agents wouldn't see. A change of state is a commit: check before building that the record store takes that rate.
2. **The tab is called «Plan»**: short in the bar, and it fits a personal space too.
3. **Proposals show in the tab**, at the top of «Por hacer», never in Decisiones: the deck is for what blocks the company.
4. **Trello comes in once**: import our own board so Ghostaff starts with its real roadmap («Traer de Trello» on the first day). A lasting sync with Trello or Asana waits until a customer asks.
5. **A personal space gets the same tab**, «Plan», for the person's own goals and to-dos: one screen to build and keep, and the same way of working in both kinds of space.
6. **Dates**: milestones by month; a task may have a day. No start dates or durations.

**Out of scope:** Sprints, story points, custom columns, labels, task dependencies beyond «waits on a decision», time tracking and Gantt charts.

**Seen (2026-12-22).** On the beta, four days of General gave 31 tasks, each with the voice note or message it came from; 17 were accepted and 14 wait in «Revisar». A task given to an agent, which nobody had done there, was tried on a local stack with a real model: Dirección took it up within a minute, wrote its answer in its chat and marked it done.

What was left for later is in [plan-later](../plans/ideas/plan-later.md); the board's second round is [plan-tab-v2](../plans/ongoing/plan-tab-v2.md).
