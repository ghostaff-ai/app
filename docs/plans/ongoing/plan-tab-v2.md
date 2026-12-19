# Plan, v2: a board you work on, milestones at hand, and agents that don't repeat themselves

**Priority:** medium — Jaime's feedback on the Plan tab after using it (2026-12-19)
**Gate:** none
**Next:** land A on `feat/plan-board-v2` and B on `feat/plan-proposals-v2` (built in parallel, 2026-12-19), then see both on beta with a real record
**Landed:** none

**Goal:** The Plan tab ([roadmap.md](roadmap.md)) becomes a board people actually work on: tasks move by dragging, milestones are made from the board and can be the way you look at it, and what Dirección proposes doesn't repeat what is already there.

## Context

Jaime, 2026-12-19, after using the tab on ghostaff.ai/app/plan: «Me gusta el tablón», but:

- «Deberíamos de poder arrastrar las features entre por hacer, en marcha y hechas».
- «No sé dónde se crean los hitos ahora mismo. Deberíamos de poder crear hitos. Deberíamos de poder tener distintas vistas, en plan agruparlas por hitos».
- «Hay que intentar que cuando proponen tareas los agentes no se repitan». His example: Dirección proposed «conseguir documento firmado por abogado», «contratar asesoría legal» and «preparar guía legal para compartir con los organizadores». Those should have gone under one milestone, and been two tasks, not three: hiring the lawyer and getting the signed document are the same piece of work.
- «Darle un poquito más de vuelta a la UI, un poquito más de profesionalidad». He left the look to me: «lo que tú lanzaste con tu criterio tiene que ser muy profesional».
- Tasks could move between states on their own, «de forma inteligente».

What the code does today, and why he couldn't find milestones: «Escribir un hito» exists only on the first day (`FirstDay` in `(tabs)/plan.tsx`). Once there is one task, the only way to a milestone is the pencil on one already picked.

## Decisions (Jaime, 2026-12-19)

1. **Three pieces, in this order, each its own pull request:** A, the board; B, proposals without repeats; C, state that changes from what people say.
2. **The board's look is the mocks' page «v2 · Tablón»** ([Ghostaff: la pestaña Plan](https://claude.ai/artifact/FFg8auUzKfA9jhQXPYYnJL), page «v2 · Tablón»): «todo ok».
3. **An agent starts on a task only when it is surely its own.** A person giving it the task by hand starts it, as today. Dirección gives a proposal to an agent only when it is certain: the agent was named («que lo haga Marketing»). Never because the task looks like that agent's work. When in doubt it leaves the owner empty and a person picks. Jaime: «ante la duda, pues prefiero que no, porque prefiero asignarlo yo manualmente».
4. **Proposals still go through «Revisar»**, also those Dirección is sure of: accepting one gives it to its agent, and the agent starts then. No agent starts work nobody saw.
5. **A task an agent works on moves across the board as it goes**: «quedan inventariadas las tareas y van pasando a en curso y en marcha». The engine moves it to En marcha itself when it wakes the agent, rather than trusting the agent to say so. The agent marks it done and writes what it did in its notes.

## A — the board

What the mocks show, and how it maps onto the app.

### On a desktop

- **Drag a card** to another column and it changes state. Drop it on a milestone in the strip and it moves to that milestone. A dashed outline shows where it will land. While it is dragged, the card is faded where it was.
- **Every move says what it did, with «Deshacer»**: «"Ficha de Google Play" movida a Hechas», a dark bar at the bottom for six seconds. «Deshacer» writes the previous state and milestone back.
- **A view switch, «Por estado» / «Por hito»**, next to the title.
  - «Por estado» is today's board.
  - «Por hito» shows one block per open milestone, then «Sin hito» for tasks without one. Each block has its ring, name, month and due date, Dirección's note, and «N de M hechas», and under that the three state columns. A block folds. Dragging there changes both the state and the milestone.
- **«Nuevo hito» is always there**: a button next to «Nueva tarea» and a dashed tile at the end of the strip. It opens the milestone form that already exists (`plan/hito`) as a dialog on a desktop: what you want to achieve, month, an optional day, an optional line on what it is.
- **The header says where things stand**: «4 hitos abiertos · 3 tareas en marcha».
- **A soberer card**:
  - a thin border on white, radius 12;
  - the title;
  - the milestone as a small tag (when the board isn't filtered by one);
  - the owner's face and name;
  - on the right, the signal: «Trabajando», «Te espera», the date, or the date in red with a clock when it is past.
- **State icons** in the column headers: ○ Por hacer, ◐ En marcha, ● Hechas. Monochrome, so state never depends on colour.
- **Colour, all of it**: orange for what waits for you, violet for a ghost at work, red for a date that has passed. Red is new (Jaime agreed, 2026-12-19).
- **The keyboard**: a card has a «Mover a…» menu, the same as on a phone, so a board that is dragged is also one that works without a mouse.

### On a phone

- **Nothing is dragged between tabs.** Each card has its state icon on the left as a button, and a long press does the same. Either opens a sheet:
  - the task's title;
  - «Por hacer · En marcha · Hechas», the current one ticked;
  - «Cambiar de hito», with the milestone it is in now.
  - A move shows the same bar with «Deshacer», above the tab bar.
- **The view switch** is a round button by «+». «Por hito» on a phone is a list per milestone: ring, name, month, «N de M», then its tasks as rows with their state icon and owner. The state icon opens the same sheet.
- **The strip ends with a dashed «+ Hito» tile.**

### What it takes

- **No engine or database change.** A move is `updatePlanTask` with `state` and/or `milestone`. A new milestone is `createPlanMilestone`. Both exist.
- **Moves are optimistic**: the card moves at once, then the call goes. When it fails, the card goes back and the bar says why. A person without `talk` on the agent that holds a task gets `not_allowed` for it: that card can't be dragged, and its menu says why.
- **«Deshacer» is one more `updatePlanTask`** with what was there before. Not a special undo in the engine.
- **Views and folded blocks are the person's**, kept on the device, not in the record.
- **«Vencida»** is computed in the app: a date before today, on a task that isn't done.
- **Drag on the web without a new library**: pointer events, which react-native-web passes through (the chat list already uses `onPointerDown`), with drop zones measured on layout. This is the builder's call. If it doesn't hold up, the alternative is `react-native-reanimated` (already a dependency) with `react-native-gesture-handler`.
- **Tests**: jest for the view model (lanes, overdue, the move's patch, the undo), and the Maestro flow `plan` opens the phone's «Mover» sheet and sees its options (no engine runs in e2e, so it doesn't write).

## B — proposals without repeats

Who proposes today: Dirección from General once a day (`generalPlan.ts`), and any agent with `proponer_plan` (`planTools.ts`).

- `generalPlan.ts` sees the open tasks' titles and the milestones, and is told «no propongas lo que ya está en el plan».
- `proponer_plan` checks nothing against the plan.
- Neither groups related tasks under a milestone or merges two that are one.

To do:

1. **Both see the whole open plan**, milestones with their tasks, and the proposals still waiting in «Revisar».
2. **Before proposing, they merge**: two tasks that are one piece of work become one, its title saying both («Asesoría legal: contratarla y firmar los términos»). A task that is already in the plan, or inside one there, is not proposed again.
3. **Related tasks go under a milestone**: an open one when it fits. Otherwise a proposed one, when three or more tasks share a goal.
4. **An owner only when certain** (decision 3). The prompt and the tool's description say so, with the example.
5. **The engine checks too**, so it doesn't rest on the prompt alone: a proposed task whose title is near-identical to an open task or a waiting proposal is dropped and logged.
6. **The engine moves an agent's task to En marcha when it wakes the agent for it** (decision 5) (`planWakes.ts`).

The legal example is B's test case: the three proposals become one milestone «Base legal» with two tasks.

Built (#355, 2026-12-19), where it differs from the above:

- **What they see** (`openPlanLines` in `planTools.ts`): open milestones, accepted then proposed, each with its open tasks, then the other open tasks; each with its state («propuesta, espera en «Revisar»»), owner and day. An agent's turn shows up to 8 milestones, 8 tasks each and 40 in all (`BLOCK_PLAN`, the knob if it costs too much); the General reader up to 30, 20 and 80.
- **A new milestone** when three or more things *said* share a goal, counted before merging: the legal example is three things that end as two tasks.
- **`agente` is certain** when the agent was named or the proposing agent will do it itself.
- **Titles** say what has to be done, no longer «starting with a verb» («Asesoría legal: …»).
- **The engine's check** (`planDuplicates.ts`, inside `proposePlan`, so both proposers): titles folded (case, accents, punctuation, small words, plurals) and compared by shared words, Jaccard ≥ 0.8, against open tasks and milestones, waiting proposals and the same call. Milestones too: a task naming a dropped milestone goes to the one it repeats. A drop is logged (`engine.plan.propose.duplicates`) and `proponer_plan`'s answer names it. It catches near-duplicates only; the legal pair («contratar asesoría legal» / «conseguir documento firmado por abogado») rests on the prompt.
- **The wake** moves the agent's accepted tasks still «por hacer» to «en marcha» (`startTasks`) before its turn, in one commit signed «Ghostaff pone en marcha…». A move that fails is logged and the agent is told to do it itself.

Left: whether the prompts merge what means the same in other words shows only with real General audios on beta.

## C — state that changes from what people say

Not designed yet. The idea: when General or a chat shows a task moved on («ya tengo el documento firmado»), Dirección proposes the change of state, and a person accepts it as today's proposals are. To design with Jaime once A and B have landed.

## Out of scope

The same as [roadmap.md](roadmap.md): no custom columns, sprints, story points, labels, dependencies or Gantt charts. No ordering of cards within a column by hand: a column keeps today's order (by date, then by title; Hechas by the day it was done, newest first).
