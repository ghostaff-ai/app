# Plan sees the work: tasks that move with what really happens

**Priority:** medium — Jaime (2026-12-23): the Plan only uses part of what it could; «necesitamos eso, darle una muy buena vuelta»
**Gate:** decision:Jaime approves this design
**Next:** Jaime reads and approves this design; then write the slices' tasks against that day's code

**Goal:** The Plan tab is the one picture of an organisation's work: what will be done, what is being done and what is finished. It is kept true by what actually happens (agents working, code reaching beta, what people say), not by people moving cards.

## Context

Jaime, 2026-12-23, on the Plan tab ([roadmap.md](../../decisions/roadmap.md), [plan-tab-v2.md](../ongoing/plan-tab-v2.md)):

- «Cuando propone tareas, no sé si ahora es capaz de cerrarlas. Igual que las abre debería saber si se han cerrado, si están en curso o si no se han empezado.»
- «Tenemos que tener visión de lo que se está haciendo, de lo que ya ha acabado, de lo que se hará.»
- «Muchas de las cosas ya sabes que se están haciendo porque los agentes las están haciendo; no tengo yo por qué decirte que sí. O se están haciendo porque ya está en develop o ya está en beta.»
- «Ahora mismo es muy sencillo. Estamos sacando solo una parte de su potencial.»

### What the Plan does today

- **Tasks come in from three places**: Dirección reads each day of General and proposes what people agreed to do (`generalPlan.ts`); any agent can propose with `proponer_plan` (`planTools.ts`); a person writes one or imports Trello once. Proposals wait in «Revisar».
- **State moves in two ways only.** A person moves a card. An agent moves *its own* accepted task: the engine puts it «en marcha» when it wakes the agent (`planWakes.ts`), and the agent marks it «hecha» with `actualizar_tarea` if it remembers to.
- **So**:
  - a person's task, or one with no owner, never moves unless someone moves it;
  - General is read for what people agreed to do, never for what got done;
  - nothing notices a task that has stopped moving.

  plan-tab-v2's piece C («state that changes from what people say») was left undesigned. This plan replaces it.

### Four lists of work that don't know about each other

| List | What it holds | What the Plan sees of it |
|---|---|---|
| The Plan (`plan/` in the record) | Milestones and tasks | Itself |
| `docs/plans/` in the code repo | Ghostaff's own roadmap, by stage (`ideas`, `ready`, `ongoing`), written by Claude Code sessions and Desarrollo | Nothing |
| Dirección's work proposals (`workProposals.ts`, [company-runs-between-answers](../ongoing/company-runs-between-answers.md)) | Work for an agent left without it, as decisions | Nothing |
| Agents' runs | Runs, PRs, CI, decisions opened | Only a run woken by a Plan task |

### What the repo shows (ghostaff-ai/app, `origin/develop`, 2026-12-23)

- **`ongoing/` is not a true picture of what is in flight.** It holds 62 plans, and only 2 carry a `Landed` line. Many have been in beta for days and were never retired. Mirroring folders as states would put about 62 tasks in «En marcha» on day one.
- **Work does name its plan.**
  - Since 2026-12-01, develop has 304 first-parent commits that change code.
  - 127 of them change exactly one file in `docs/plans/` (the plan that work belongs to), and 56 change several.
  - 121 change none: small fixes, mostly.
  - Only 1 of the last 30 merged PRs names a plan in its description. The link is the squash commit's files, not the PR text.

## Decisions (Jaime, 2026-12-23)

1. **The Plan is the one picture of the work**: what will be done, what is being done, what is finished.
2. **What is already happening is registered, not proposed.** Work an agent is already doing, or that is already in develop or beta, needs nobody's yes to be on the board. This amends roadmap.md decision 4 («Dirección proposes and does not create»), which now reads: **Dirección proposes what is new, and registers what is already happening.** plan-tab-v2 decision 4 («no agent starts work nobody saw») stands: registering something is not starting it.
3. **Closing is always proposed**, with its evidence beside it, and a person accepts it. This also holds for a person's task.
4. **Code work is done when it reaches beta.**
5. **The Plan reads connected sources, and GitHub is the first** (approach A of the first round, below). Ghostaff and Órdago are software companies. Other sources come when a customer needs them.
6. **For code work the repo is the source, and the Plan mirrors it** (approach A of the second round, below). `docs/plans/` and the way sessions work with it stay as they are. Nobody keeps both up to date.
7. **Warning about stuck work is welcome but secondary.**
8. **A mirrored card is a whole plan, with its parts inside** («Tablero v2 · A ✓ B ✓ C ○»), not one card per part. A plan built in several pull requests is not done between them: Dirección reads the plan itself to know what is left.

## Approaches

### First round: where the evidence comes from

- **A. Connected sources, GitHub first (chosen).** PRs, develop, beta and `docs/plans/` move tasks. This is the only way to know that something is in beta when a founder built it with Claude Code. It ties part of the design to software companies; a generic «source» shape keeps the door open for others.
- **B. Only what happens inside Ghostaff** (agents, chats, decisions). It is more generic, but blind to the larger part of Ghostaff's own work. Rejected.

### Second round: one place to keep the code work

Jaime's doubt: «mantener docs/plans y el Plan a la vez».

- **A. The repo rules code work; the Plan mirrors it (chosen).** Sessions keep writing and moving plan files. The Plan reads them, takes state from evidence (PRs, merges, deploys), and keeps only what the repo doesn't know: milestone, owner and date. The cost is that the board has two kinds of card, those you move and those that move themselves, and they must look different.
- **B. The Plan rules; `docs/plans/` keeps only design.** The stage folders and status lines go away, and sessions update the Plan through Ghostaff. Rejected: it changes a way of working that works (`managing-plans-lifecycle`), and every session would depend on Ghostaff to record progress.

## Goals, non-goals, anti-goals

**Goals**

- Open the Plan and know, without asking anyone:
  - what is moving and how far it got (in develop, in beta);
  - what finished this week;
  - what is next;
  - what stopped.
- Nobody keeps the Plan up to date by hand for work the system can see.
- Every state the system sets or proposes shows its evidence: the commit, PR, deploy, run or message.

**Non-goals (here)**

- Writing back to the code repo: moving or retiring plan files from the Plan. It is noted under «Later».
- Syncing with Jira, Linear, Asana or a lasting Trello sync (roadmap.md, open question 4, stands).
- Code hosts other than GitHub. Forgejo holds records, not code.
- Anything roadmap.md puts out of scope: sprints, story points, custom columns, dependencies, Gantt.

**Anti-goals (a failure even if it works)**

- **«Revisar» becomes a rubber stamp**: so many «¿Hecha?» that people accept without reading. Each one carries its evidence, closes in one tap, and arrives grouped, never as a flood.
- **The board lies on day one**: 62 stale «En marcha» cards from `ongoing/`. The first mirror triages before it shows (Slice 1).
- **People maintain two places.**
- **Sessions must change how they write plans.** The only thing asked of them is what they already do: change the plan file in the commit that does the work.
- **A back door.** Ghostaff reads its own repo the way a customer would read theirs: the same connection, the same settings, the same screens (AGENTS.md, «Ghostaff uses Ghostaff»).

## The design

### 1. Two kinds of task

- **Own tasks** are today's: written in the app, proposed from General or by an agent, imported from Trello. People and agents move them, and the system proposes changes (section 5).
- **Mirrored tasks** come from a plan file of a connected code repo. Their state follows the evidence. A person sets their milestone, owner and date in the app, but does not drag their state. The card says why: a small repo mark, and «Se mueve con el código» where a move would be.

A mirrored task is still a file under `plan/tareas/` in the record, with a `fuente` naming the repo and the plan's file name. That keeps git history, lets runner agents read it as they read the rest of the plan, and holds the fields only the Plan knows. Its identity is the plan's **file name**, which the lifecycle keeps stable across `ideas → ready → ongoing`.

### 2. How work gets onto the board

| Source | Enters as | Review |
|---|---|---|
| General, chats, `proponer_plan` | Own task, proposal | «Revisar», as today |
| A plan file in `ready/` | Mirrored task, Por hacer | None: registered |
| A plan file in `ongoing/` with recent evidence | Mirrored task, En marcha | None: registered |
| A plan file in `ideas/` | Not on the board (see «My calls») | n/a |
| An agent's run that commits code or opens a PR not linked to any task | Own task, En marcha, the agent as owner, «registrada por Ghostaff» | None: registered |
| An approved work proposal (`encargar-trabajo`) | Own task given to that agent | Its decision was the review |
| A person in the app | Own task | None |

### 3. Evidence

Every task carries a trail of evidence. The task screen shows it as a timeline:

```
Audio de Álvaro, 18-dic → aceptada → Desarrollo empieza → PR #356 → develop, 19-dic → beta, 20-dic
```

Kinds of evidence:

- the message or voice note a task came from (exists);
- a commit and the PR it squashes;
- a deploy of a commit to an environment;
- an agent's run;
- a decision opened or answered;
- a message that says it moved on («ya está firmado»).

How evidence finds its task:

- **A commit on the default branch that changes code and a plan file** belongs to that plan's mirrored task. One that changes several plans belongs to each of them, as history. A commit that changes only Markdown (a plan's design, its header) is not evidence of work. The one exception is moving a plan from `ready/` to `ongoing/`: the lifecycle says that means implementation is starting.
- **An agent's run woken by a task** belongs to that task (exists, `planWakes.ts`).
- **A run that commits or opens a PR without a plan file** registers a task (section 2), unless Dirección links it to an open task it clearly belongs to.
- **A commit by a person without a plan file** is linked to no task and moves nothing. It is counted in the weekly summary as «trabajo fuera del plan».
- **A message in General or a chat** is read by Dirección, which proposes the change (section 5). A message never changes state by itself.

### 4. State from evidence (mirrored tasks)

```
Por hacer ──► En marcha ───────────────────────► Hecha
  ready/      in ongoing/, or any linked           proposed when it reached beta
              code, open PR or agent run          and nothing is left (below)
                 └─ phase on the card: En develop · En beta
```

- **Evidence wins over the folder.** A plan in `ready/` with a linked open PR, or an agent's run on it, is En marcha. A plan in `ongoing/` with no evidence stays En marcha, and after 10 days it shows «Parada».

- **Three columns stay** (roadmap.md, decision 2). The card shows the phase where the date or «Trabajando» goes.
- **En develop**: the newest linked commit is on the default branch.
- **En beta**: every deploy that applies to that commit succeeded on it or on a later commit. A repo can have several roads to beta. Ghostaff has `deploy.yml` for the engine and the runner, `beta.yml` for the app (an over-the-air update or a native build) and `web.yml`. Each road says which paths it covers. A road whose paths the commit doesn't touch doesn't apply to it. A run that was skipped proves nothing. So an app change whose native build failed is not En beta.
- **The parts** of a plan (its slices, phases or pieces, however that plan writes them) are read from the plan by Dirección, with each part's state taken from the evidence linked to it. They show on the card as a short row (A ✓ B ✓ C ○) and in full on the task's screen. They are read again whenever the plan file changes. Parts have no fixed format in plans, so they are display and judgement only: no part is a task, and none has an identity of its own (decision 8).
- **¿Hecha?** is proposed when:
  - the newest linked code is in beta;
  - no linked PR is open;
  - **the plan has nothing left**: reading the plan (its parts, `Next` and `Gate`), Dirección finds no part still to build. A `Gate` of `decision:` or `blocked:` means it waits; it is not done;
  - nothing new is linked for 3 days, or the plan writes `Landed: beta` or `prod`.

  A plan whose `Next` has gone stale (it names building that is already in beta) is the risk here. The proposal then quotes what the plan still says is left, so the person sees why.

  Accepted, the task is «Hecha» on the day it reached beta.
- **A plan file deleted** (retired, which the lifecycle allows only once verified) closes its task without asking when it had linked code: retiring it was the review. Deleted with no linked code (dropped, not built), its task leaves the board. Its file stays in the record, marked as dropped.
- **A plan moved back to `ideas/`** leaves the board too. Its milestone, owner and date are kept for when it comes back.
- **New work on a task already done** (a linked commit after «Hecha») moves it back to En marcha, registered. The history shows both.
- **Declining «¿Hecha?»** keeps the task in En marcha, with the phase it has, until new evidence.

Each code repo connected for the Plan says:

- where its plans live (`docs/plans/` by default);
- which branch is the default branch;
- how to tell that a commit reached each environment: a workflow, or a deployment, that succeeded on that commit;
- which environment means done (beta for Ghostaff, decision 4).

The owner sets this in the app, as a customer would.

### 5. Proposed changes for own tasks (replaces plan-tab-v2 C)

Dirección's daily read of General (`generalPlan.ts`) also gets the open tasks. Besides new work, it returns moves for them: done, started, or belongs to milestone X. Each move carries the message it rests on. The engine checks that message the way `workProposals.ts` checks a quote. A move without evidence it can trace is dropped.

This holds for any owner (decision 3), people included. Decision 3 is about what Ghostaff *infers*. An agent saying its own task is done still closes it, as plan-tab-v2 decision 5 has it, with one exception: when the task has linked code that has not reached beta, the engine keeps it En marcha and closes it when the code gets there.

**A mirrored task given to an agent wakes it**, as any task given by hand does (plan-tab-v2 decision 3). `ready/` is already approved work (AGENTS.md, «Approval»). The wake's run is evidence, so the task goes to En marcha by the rule above, not as an exception to it.

### 6. «Revisar» becomes the tray of changes

```
┌ Revisar · 5 ────────────────────────────────────┐
│ ☑ Nueva: «Ficha de Google Play» · audio Álvaro  │
│ ☑ ¿Hecha? «Tablero v2» · en beta 20-dic (#356)  │
│ ☑ ¿Hecha? «Asesoría legal» · «ya está firmado»  │
│ ☐ ¿De este hito? PR #371 → «Android en tienda»  │
│                [Aceptar 4]                      │
└─────────────────────────────────────────────────┘
```

- **Kinds**: a new task or milestone (today), a change of state, a link to a milestone.
- **Each change shows its evidence** in one line and opens it with a tap.
- **Registered work is not in «Revisar».** It shows on the board marked «registrada por Ghostaff», and it is listed in the weekly summary.

### 7. The weekly summary, and stuck work

- **Each Monday Dirección writes a summary in General**: what finished, what started, what stopped, what comes next, and how much work happened outside the plan. The Plan's header carries the same in one line: «Esta semana: 5 hechas · 3 empezadas · 2 paradas».
- **Stopped**: a task in En marcha with no new evidence for 10 days. The card shows «Parada» in grey, never red: red means a date has passed (plan-tab-v2). Stopped tasks are listed in the summary. Nothing more (decision 7).

### 8. The agents' queue

The board's Por hacer, with tasks given to agents, is the work an agent can take. This is the gap [company-runs-between-answers](../ongoing/company-runs-between-answers.md) found: Desarrollo ran for a week with five written plans it could have built. An approved work proposal becomes a task given to that agent (section 2), so «work an agent was given» is one list, not two.

## Slices

Each slice is its own pull request, in this order. Each leaves the board truer than before.

1. **Mirror the plans of a connected repo.**
   - Connect a code repo for the Plan, with its settings (section 4).
   - `ready/` and `ongoing/` become mirrored tasks, with the card's marks and milestone, owner and date set in the app.
   - A deleted plan file closes its task.
   - **Day-one triage**: no mirrored task shows until its evidence is read. An `ongoing/` plan already in beta and quiet for 3 days arrives as a «¿Hecha?» proposal, grouped in one block, not as En marcha.
2. **Evidence and phase**: commits and deploys linked to tasks, the phase on the card, and the timeline on the task's screen.
3. **«Revisar» as the tray of changes**: «¿Hecha?» from evidence for mirrored tasks, and from General and chats for own tasks (section 5).
4. **Registered work**: an agent's unlinked code becomes a task, and an approved work proposal becomes a task given to its agent.
5. **The weekly summary and stuck work.**

## My calls (Claude, 2026-12-23: Jaime can overturn any)

- **Parts are read by the model, not parsed**, since plans write them in many ways (section 4).
- **`ideas/` plans are not on the board.** The lifecycle says they «may or may not happen», and 28 of them would read as commitments. A plan enters when it is moved to `ready/`.
- **The thresholds**: 3 quiet days before «¿Hecha?» is proposed, and 10 days before «Parada». Both are per-organisation settings with these defaults.
- **Commits that change several plans** count as history for each of them.
- **A person's commit with no plan file** moves nothing. It is only counted.
- **Markdown-only commits are not evidence of work**, except moving a plan to `ongoing/` (section 3).
- **Evidence wins over the folder**; a plan deleted with no code leaves the board instead of closing as done (section 4).
- **A mirrored task given to an agent wakes it**, and an agent's own «hecha» stands, except for code not yet in beta (section 5).
- **«En beta» needs every road to beta that applies to the commit** (section 4).
- **The repo's settings live with the connection** in the app, not in a file in the code repo: a customer's repo should not have to change for Ghostaff to read it.

## Left to the builder

- **How evidence is stored.** A state change is a record commit, which roadmap.md already asked to check against the store's rate. Evidence comes far more often: 497 develop commits in three weeks. It probably belongs in the database, linked to the task's file, with only state changes written to the record.
- **How the engine learns of commits and deploys.** A push webhook through the GitHub App, as `/records/push/github` does for records, with the tick as backstop.
- **How deploys are read.** Through the Actions-read token (`githubApp.ts`), or GitHub deployments where a repo uses them.
- **Which GitHub installation reaches an organisation's code repo** when its record is not on GitHub (Ghostaff's record is on Forgejo; Desarrollo already pushes to `ghostaff-ai/app`, so one exists). Check before Slice 1.
- **The look of a mirrored card and of the phase**, within plan-tab-v2's colour rules: orange waits for you, violet is a ghost at work, red is a passed date.

## Later

- **Accepting «¿Hecha?» on a mirrored task asks Desarrollo to retire its plan file**: decision extracted, file deleted. That would also clean up `ongoing/`.
- **Other sources** for companies that don't write code: documents, the calendar, the mailbox.
- **«Trabajo fuera del plan»** grouped into proposed tasks, if the weekly count shows it matters.
