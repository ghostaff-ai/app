# A fourth tab: the company's roadmap and its tasks, filled from what people say, worked by people and ghosts

**Priority:** medium — Jaime decided the shape and Álvaro agreed to a fourth tab (2026-12-18)
**Gate:** none
**Next:** see it work on beta with a real record (create a task, give it to an agent and watch the agent's message, a day of General giving proposals, Revisar), then retire this plan. Left for after, from the builds: «Cuéntaselo a Dirección» opening the chat with the mic on, the voice note's transcript and playback where a task came from, Revisar sending more than 50 at once, reopening a closed milestone
**Landed:** pull request 1, the data (#337); pull request 3, the agents (#348); pull request 2, the tab (#350)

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

## Decisions on the open questions (Jaime took my picks, 2026-12-18)

1. **Tasks and milestones are files in the record**: `tareas/*.yaml` and `hitos/*.yaml`, synced to the database like `por-decidir/`, through the same pipeline as decisions (`porDecidir.ts`, `recordSync.ts`). History in git, the runner's agents read them as files, one repo per organisation holds. Rejected: rows in the database only, a second model next to decisions that the runner's agents wouldn't see. A change of state is a commit: check before building that the record store takes that rate.
2. **The tab is called «Plan»**: short in the bar, and it fits a personal space too.
3. **Proposals show in the tab**, at the top of «Por hacer», never in Decisiones: the deck is for what blocks the company.
4. **Trello comes in once**: import our own board so Ghostaff starts with its real roadmap («Traer de Trello» on the first day). A lasting sync with Trello or Asana waits until a customer asks.
5. **A personal space gets the same tab**, «Plan», for the person's own goals and to-dos: one screen to build and keep, and the same way of working in both kinds of space.
6. **Dates**: milestones by month; a task may have a day. No start dates or durations.

## Out of scope

Sprints, story points, custom columns, labels, task dependencies beyond «waits on a decision», time tracking and Gantt charts.

## Build (2026-12-18)

Jaime: «escribe ya todo, todo tuyo, hazlo realidad». Built in three pull requests, in order; the second and third can run side by side once the first has landed. The mocks are the look; this section is the shape.

### The record: `plan/`

The organisation's plan is a folder of its record, like `por-decidir/`: one file per milestone and one per task, so an agent and a person never edit the same file at once. Spanish keys, as the agents write them. **No agent pushes into `plan/`** (the record's hook, as for `externos/`): people change it from the app and agents through the engine's tools, and the engine commits for both, signed in the message.

`plan/hitos/<id>.yaml`:

```yaml
titulo: Android en la tienda          # 1–120 characters
mes: 2026-12                          # the month it belongs to
para: 2026-12-24                      # optional: the day it should be done by
explica: Que quien tenga Android pueda usar Ghostaff desde Google Play.   # optional, ≤ 600
cerrado: false                        # optional: true once closed; it leaves the strip
nota: Va bien si la ficha está el viernes.   # optional, ≤ 300: Dirección's line, written only by the main agent
origen: { tipo: audio, mensaje: <uuid>, por: Jaime Rubio, fecha: 2026-12-02 }   # optional
```

`plan/tareas/<id>.yaml`:

```yaml
titulo: Build de Android para la tienda   # 1–200 characters
estado: en-marcha                          # por-hacer | en-marcha | hecha
quien: { agente: desarrollo }              # or { persona: Álvaro Pérez } (their display name); optional
hito: android-en-la-tienda                 # optional: a milestone's id
fecha: 2026-12-20                          # optional
notas: …                                   # optional, ≤ 2000
propuesta: true                            # optional: proposed, not accepted yet
propone: Dirección                         # optional: who proposed it
duda: Lo dijo con un «igual» y un «no sé».  # optional: a proposal that comes unticked, and why
origen: { tipo: audio, mensaje: <uuid>, por: Álvaro, fecha: 2026-12-17 }   # tipo: audio | mensaje | trello | app
creada: 2026-12-18
hecha: 2026-12-19                          # set when estado becomes hecha
```

Ids are the title in kebab case, `-2`, `-3`… when taken (`[a-z0-9][a-z0-9-]{0,79}`). A file that can't be read is skipped and named in the sync's summary; the others still show. An unknown key is ignored and kept when the engine rewrites the file.

### Pull request 1 — the data (`feat/plan-data`)

- `packages/shared/src/plan.ts`: the app's words (`PlanTask`, `PlanMilestone`, `PlanState` = `todo | doing | done`, the owner as `{ kind: 'agent', agentId } | { kind: 'person', userId | null, name }`), limits, and the board's pure helpers the app and the engine share: progress of a milestone (done of non-proposal tasks), tasks by milestone and state, the proposals, the strip's months. Vitest.
- `packages/shared/src/record/plan.ts`: read and write both files (`yaml`'s `parseDocument`, so comments and unknown keys survive an edit), ids from titles, the Spanish ↔ app mapping of states. Pure, vitest.
- `packages/shared/src/record/trello.ts`: a Trello board's JSON export (Menú › Imprimir, exportar y compartir › Exportar como JSON) into proposals: open cards only; a list whose name reads done (`hecho`, `hecha`, `done`, `terminado`…) gives `hecha`, one that reads doing (`en curso`, `haciendo`, `doing`, `en marcha`…) `en-marcha`, the rest `por-hacer`; `due` gives `fecha`; `origen: { tipo: trello }`. Vitest with a fixture.
- Migration `plan`: `plan_milestones` and `plan_tasks` (columns as the files, plus `org_id`, `record_id`, `agent_id` / `person_id` resolved by the sync, `owner_name` as written, `sha`, and `agent_told_at` for the wake in PR 3, reset when the agent changes). Row-level security: members of the organisation read (`public.is_member`); nobody but the engine writes. pgTAP: another organisation's member reads nothing; a member can't insert or update.
- `apps/engine/src/plan.ts`: `projectPlan(store, repo, orgId, head)` (called from `syncOrg`, beside trays and collections; reads `plan/hitos` and `plan/tareas`, resolves `agente` by `agents.slug` and `persona` by the members' display names, upserts by `record_id`, deletes rows whose file went) and the writes, each one read-change-commit on the head (three tries when the record moves) and then `projectPlan` at once, so the app sees its change on return: create, update (title, state, owner, milestone, date, notes), delete a task; accept or discard proposals (accepting takes the person's edits of owner, milestone and date); create, update and close a milestone; import a Trello export as proposals. Commit messages like `plan: Jaime Rubio mueve «Ficha de Google Play» a en marcha`.
- Routes in `app.ts`, all for a member of the organisation (`Refusal` otherwise), all through the record (409 `no_record` when the engine doesn't reach it): `POST /orgs/:orgId/plan/tasks`, `PATCH /orgs/:orgId/plan/tasks/:id`, `DELETE /orgs/:orgId/plan/tasks/:id`, `POST /orgs/:orgId/plan/proposals` (`{ accept: [{ id, owner?, milestone?, due? }], discard: [id] }`), `POST /orgs/:orgId/plan/milestones`, `PATCH /orgs/:orgId/plan/milestones/:id`, `POST /orgs/:orgId/plan/trello`.
- `recordHook.ts`: no agent pushes `plan/`.
- `packages/shared/src/services`: `listPlan(orgId)` (both tables) and the calls to those routes (`callEngine`).
- Not settings, so rule 6 does not apply; no `security definer` function is added (the engine writes with its own key after checking the member, as photo.ts does).

Built (2026-12-18), where it differs from the above:

- **Milestones can be proposals too** (`propuesta`, `propone`, `duda` in `plan/hitos/*.yaml`), since `proponer_plan` proposes them. `POST …/plan/proposals` also takes `acceptMilestones: [id]` and `discardMilestones: [id]`; discarding a proposal deletes its file, and a discarded milestone is taken from the tasks that name it.
- **Ids in the app are the files' ids** (`PlanTask.id`, `PlanMilestone.id`), what the routes name; rows' uuids stay in the database. An agent owner is `{ kind: 'agent', agentId: string | null, slug }`: `agentId` is null while no agent has that folder.
- **`origen.tarjeta`**: a Trello card's id, so a second import brings nothing twice. A person's task gets `origen: { tipo: app, por, fecha }`.
- **A task an agent holds is part of what it reads**, so giving one to an agent (creating, changing the owner, accepting a proposal for it) and changing or deleting one an agent already holds both take `talk` on that agent (403 `not_allowed`).
- **A change that changes nothing commits nothing**, and a file keeps its own formatting until something in it changes. Titles are one line; names in `por`, `propone` and `quien` go up to 120 characters, as a member's name does.
- **For PR 3** `apps/engine/src/plan.ts` exports `proposePlan`, `setMilestoneNote` (the `nota`) and `updateOwnTask`, signed with the agent's name; the tools only wire them. The database clears `agent_told_at` itself (trigger `plan_tasks_agent_changed`) when a task's agent changes.
- **A projection that fails after a commit is logged, not returned as an error**: the record has the change, and the push's sync shows it. So PR 2 reloads after a write rather than trusting a 2xx to mean the row is there. A write projects again while the head moved under it, so two people writing at once both end with the newest head's rows. A milestone is closed, never deleted, from the app.
- **Known limits, left for when they bite:** an id freed by a deletion is taken again by the next item with that title, so a screen still open on the old one would write to the new (PR 2 reloads on 404 and after each write); a Trello card whose proposal was discarded comes back on the next import of that board, since only the cards of tasks still in the plan count as brought.

### Pull request 2 — the tab (`feat/plan-tab`)

The mocks' page «Propuesta», on the app's own components and tokens:

- The fourth tab, third in the bar: Equipo · Decisiones · Plan · Empresa, the same in a personal space; an icon (a folded map) in `components/icons`; the desktop sidebar the same.
- `(tabs)/plan.tsx`: the strip (Todo, then each open milestone with its month and a ring of progress; a tap filters), the milestone's line when one is picked (due date, «N de M hechas», a bar; the last line Dirección wrote about it is PR 3), Por hacer · En marcha · Hechas, Dirección's proposals as one card at the top of Por hacer with «Revisar» and an orange dot on Por hacer, and the tasks: title, who, milestone when not filtered, and on the right «Trabajando» (violet, an agent's task while its agent works), «Te espera» (orange: the agent has a decision open) or the date. Empty: the first day (Cuéntaselo a Dirección, which opens her chat with the mic; Traer de Trello; Escribir un hito). On a desktop: the strip, then three columns.
- `plan/nueva` (a sheet): what, who (people and agents in one list), milestone, date; with an agent the button reads «Dársela a …».
- `plan/tarea/[id]`: change its state, owner, milestone, date, notes; where it came from (the voice note plays); for an agent's task «Abrir el chat con …»; delete.
- `plan/propuestas`: what came from each voice note, its transcript, each proposal ticked or not (unticked when it has `duda`), with owner, milestone and date to change; «Guardar N».
- `plan/hito` (new and edit), `plan/trello` (pick the JSON export; its proposals land in Revisar).
- Jest for the board's view model; a Maestro flow `plan` (create a task, move it to En marcha, see it under the filter).

Built: as above, with these differences. «Trabajando» and «Te espera» show only on an agent's task it has taken up (En marcha, or told); they come from what the app already knows (`listWorkingAgents`, the inbox), with no new endpoint. «Cuéntaselo a Dirección» opens her chat without the mic (the chat route has none to open); the new task sheet has no «Dictar». Where a task or a proposal came from is a line («Del audio de Álvaro · ayer»): no transcript and no voice note playing, since nothing reads a General message by id yet. Dirección's line on a milestone shows when `nota` is there. A closed milestone has no way back from the app. The plan's state when the engine can't reach the record (409 `no_record`, 503 `plan_off`) shows after a write fails, since reads come from the database. The Maestro flow only reads (no engine runs in e2e): rows from `.maestro/scripts/plan-seed.js`, the strip's filter, En marcha and a task opened.

### Pull request 3 — the agents (`feat/plan-agents`)

- Context: every agent's turn (chat and runner) gets the open milestones and its own open tasks, next to its memory, in a few lines.
- Tools, for chat agents and through the runner's tool server: `proponer_plan` (milestones and tasks as proposals, each with its `origen` and an optional `duda`; any agent, the main agent above all), `actualizar_tarea` (an agent changes the state and notes of a task that is its own, and marks it done). No tool creates an accepted task: a person accepts.
- The wake: a task that is not a proposal, given to an agent and not done, gives that agent one turn in its chat (claimed once by `agent_told_at`, as `decisionWakes.ts` does), saying what the task is and that it says when it is done with `actualizar_tarea`. Its tasks show «Trabajando» while that turn or a run of the agent is going.
- From General: once a day's digest is written (`generalDigest.ts`), one more call with the organisation's AI reads that day's messages and returns what people agreed to do, each with the message it came from and `duda` when it was said loosely; the engine writes them as Dirección's proposals. At most 10 a day; nothing when nothing was agreed.
- Dirección's line on a milestone: `nota` in the milestone's file (optional, ≤ 300), which only the main agent writes, through `proponer_plan`'s `nota_hito`; the tab shows it under the milestone's line when there is one.

Built (2026-12-18), where it differs from the above:

- **Context** (`planTools.ts` `planBlock`): the open plan (`openPlanLines`, since [plan-tab-v2.md](plan-tab-v2.md) B): open milestones, accepted then proposed (8 at most), with «N de M hechas», Dirección's note and their open tasks (8 a milestone, 40 in all), then the other open tasks, what waits in «Revisar» said so; and the agent's own open, accepted tasks with their ids (10 at most, notes cut to 200). After its memory, in chat and in runs. Nothing when there is neither.
- **Tools**: `proponer_plan` takes `hitos` and `tareas` (owner as `agente` or `persona`), each with `origen` (`tipo` audio or mensaje, `por`, `fecha`, `mensaje` only if known) and `duda`; the main agent also `nota_hito: { hito, nota }` (empty takes it away; the record's milestone with that id, else one proposed in the same call by its title, checked before anything is written; the note failing after the proposals are written says so without an error, so they aren't proposed twice). `actualizar_tarea` takes `estado` in the file's words, `apunta` (a dated line added to the notes; `updateOwnTask` got `addNote`) and `notas` (rewritten whole). They are no approval cards. Only an agent with a folder and a record the engine reaches has them; in a run, through the tool server as `mcp__ghostaff__…`.
- **The wake** (`planWakes.ts`, tick step `tasksWoken`): the 500 oldest tasks to tell, grouped by agent, 5 tasks a turn, in the agent's own chat as the member `origen.por` names, else an owner, who can talk there; a job agent, or nobody who can, is claimed and passed over. The claim is one update by the engine, no database function. The turn is `speakUnasked`'s, as a decision's wake, so it has no `trabajar_a_fondo`. Since plan-tab-v2.md B, the claimed tasks still to do move to en marcha first (`plan.ts` `startTasks`, a commit signed «Ghostaff»), and the agent is told so.
- **From General** (`generalPlan.ts`, tick step `generalPlan` after `digests`): `general_digests.plan_read_at` (migration `general_plan_reads`) claims a day just before the call (a day nothing can come of, no record or no main agent, is marked read without one); days summarised before it are marked read. The answer is JSON read like a lesson's (`jsonIn`); messages are numbered, so a proposal cites only one it was shown; a `quien` that names an agent (and no member) gives it to that agent; no task goes to a closed milestone. Since plan-tab-v2.md B it sees the whole open plan and is asked to merge and group, and `proposePlan` drops what is near-identical to the open plan (`planDuplicates.ts`), for this reader and `proponer_plan` alike. A day whose summary is «Sin nada relevante.» is never read; one no account could read is given back, any other never read twice. A tick lists 30 days and reads 3, so days given back hold no one up.
