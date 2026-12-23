# Plan, v2: a board you work on, milestones at hand, and agents that don't repeat themselves

**Priority:** medium — Jaime's feedback on the Plan tab after using it (2026-12-19)
**Gate:** none
**Next:** see A and B on beta with Ghostaff's real plan: drag on the web, the Mover sheet on a phone, and a day of General audios whose proposals don't repeat (C is replaced by [plan-sees-the-work](plan-sees-the-work.md))
**Landed:** none — A (#356) and B (#355) merged to develop on 2026-12-19; beta once develop's CI passes

**Goal:** The Plan tab ([roadmap.md](../../decisions/roadmap.md)) becomes a board people actually work on: tasks move by dragging, milestones are made from the board and can be the way you look at it, and what Dirección proposes doesn't repeat what is already there.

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

Built (#356, 2026-12-19), where it differs from the above:

- **Drag is web only**, with pointer events and drop zones measured while dragging (`components/plan/BoardDrag.tsx`, `Board.tsx`). `useIsDesktop` is true only on the web at 1024 px or more, so a native iPad gets the phone's layout and its Mover sheet. A small copy of the card (title and owner) follows the pointer rather than the whole card, so it doesn't hide the milestone it is dropped on. Escape cancels. In «Por hito», a card dropped on a block (not a column) changes only its milestone.
- **Cards open with `router.push`, no longer `<Link>`**: on the web an `<a>` starts the browser's own drag. Cmd-click no longer opens a task in a new tab.
- **«…» on each desktop card** opens «Mover a…» as a dialog; on a phone, the state icon and a long press open the sheet (`MoveSheet.tsx`), whose «Cambiar de hito» lists the milestones.
- **The milestone form** is one component (`MilestoneForm.tsx`) for the route and the desktop dialog.
- **The view and the folded blocks** are kept per person and organisation in AsyncStorage (`usePlanBoardPrefs.ts`), as Equipo's filter is.
- **In «Por hito»** the proposals stay on top; tasks of a closed milestone show only in «Por estado»; a task whose milestone is gone goes to «Sin hito».
- **Red** is the theme token `late` (`#B3261E` light, `#FF7B6E` dark).

Left from A:

- «Deshacer» on a task that was done gives it today as its done day: `PlanTaskPatch` has no `done`. An engine change.
- No scrolling by itself while dragging near the window's edge (the wheel works).
- With many milestones the «Nuevo hito» tile can end alone on a second row of the strip.
- The first day's «Escribir un hito» still opens the page on a desktop, not the dialog.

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

Replaced by [plan-sees-the-work.md](plan-sees-the-work.md) (its section 5), 2026-12-23. The idea was: when General or a chat shows a task moved on («ya tengo el documento firmado»), Dirección proposes the change of state, and a person accepts it as today's proposals are.

## Out of scope

The same as [roadmap.md](../../decisions/roadmap.md): no custom columns, sprints, story points, labels, dependencies or Gantt charts. No ordering of cards within a column by hand: a column keeps today's order (by date, then by title; Hechas by the day it was done, newest first).
