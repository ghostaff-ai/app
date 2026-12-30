# Plan sees the work: tasks that move with what really happens

**Priority:** medium — Jaime (2026-12-23): the Plan only uses part of what it could; «necesitamos eso, darle una muy buena vuelta»
**Gate:** none
**Next:** build Slice 3a («Slice 3: tasks»): a change can be proposed, and «¿Hecha?» from code is the first
**Landed:** Slice 1 — #461 (2026-12-24): hidden mirror of a code repo's plans; Slice 2 — #500 (2026-12-24): evidence and phase, hidden; what was left before Slice 3 — #530 (2026-12-29)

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

1. **Mirror the plans of a connected repo, hidden.** `ready/` and `ongoing/` become mirrored tasks. The card has its mark, its state can't be moved by hand, and its milestone, owner and date are set in the app. A source starts hidden (`plan_sources.shown` false). Nobody sees a mirrored task, people or agents, until Slice 3's triage has run, so the board never lies on day one.
2. **Evidence and phase**: commits and deploys linked to tasks, the roads to beta in the source's settings, the phase on the card, and the timeline on the task's screen. A plan deleted with linked code is closed as done.
3. **«Revisar» as the tray of changes, and the source shown**:
   - «¿Hecha?» from evidence for mirrored tasks, and from General and chats for own tasks (section 5);
   - **the day-one triage**: an `ongoing/` plan already in beta and quiet for 3 days arrives as a «¿Hecha?» proposal, grouped in one block, not as En marcha;
   - the owner's screen to connect a code repo and set its settings (section 4), which then shows the source.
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

## Slice 1: tasks (written 2026-12-23 against `origin/develop` 21ae3caa)

Hidden end to end: nothing a person or an agent sees changes until a source's `shown` is true, and no source is shown in this slice. Each task is test-first and ends green with `pnpm check` (and `pnpm test:db` where it touches the database).

**The record file.** A mirrored task's file under `plan/tareas/` has one more key:

```yaml
fuente: { repo: ghostaff-ai/app, plan: plan-tab-v2, etapa: ongoing }
```

- `plan` is the plan's file name without `.md`.
- `etapa` is `ideas`, `ready`, `ongoing` or `retirado` (the file is gone from the repo).
- The task's own id is chosen once, with `planIdFor(plan, taken)`. From then on its identity is `(repo, plan)`, never the id.

**Visible** means:
- the source is shown, and
- `etapa` is `ready` or `ongoing`, or the task is done.

A task without `fuente` is visible as today.

### Task 1: database
- Migration (a version after the last on `origin/develop` when it lands):
  - Table `plan_sources`:
    - `org_id`;
    - `repo text`, checked as `owner/name` in lower case (GitHub's names ignore case: one repo, one source);
    - `plans_dir text not null default 'docs/plans'`, checked as a path inside the repo: relative, no trailing `/`, no `.` or `..`;
    - `shown boolean not null default false`;
    - `head_sha text`: the last commit mirrored;
    - `mirrored_at timestamptz`;
    - `unique (org_id, repo)`.

    Members read their organisation's rows. Only the engine writes.
  - `plan_tasks` gets three columns:
    - `source_repo text`;
    - `source_plan text`, checked like a record id;
    - `source_stage text`, one of `ideas`, `ready`, `ongoing`, `retirado`.

    Either all three are null or none is, with `unique (org_id, source_repo, source_plan)`.
  - `public.mirror_shown(plan_tasks)`, the one rule of which tasks are seen (**Visible** above), a computed field members and the engine may call. The members' select policy on `plan_tasks` becomes `is_member(org_id) and mirror_shown(plan_tasks)`.
- pgTAP, `supabase/tests/database/plan_sources.test.sql`: another organisation's member cannot read a source. A member cannot write one. The three columns are all-or-none. A member reads a hidden mirrored task by no query, and does read a plain one and a shown one. A repo in upper case and a plans folder outside the repo are refused.
- Declare `plan_sources` in `packages/shared/src/services/settings.ts` and in the export tables, as `plan_tasks` is.

### Task 2: the shared model
- `packages/shared/src/plan.ts`:
  - `export type PlanSourceStage = 'ideas' | 'ready' | 'ongoing' | 'retirado'`;
  - `export interface PlanTaskSource { repo: string; plan: string; stage: PlanSourceStage }`;
  - `PlanTask.source: PlanTaskSource | null`.
- `packages/shared/src/record/plan.ts`: `ReadPlanTask.source`, read from and written to `fuente`, written in flow style like `quien`. A bad `fuente` is refused, saying which key (a repo in upper case too: it could never match its source).
- `packages/shared/src/services/index.ts`:
  - `PLAN_TASK_COLUMNS` and `planTaskFromRow` carry the source;
  - `listPlan` reads only the tasks where `mirror_shown` is true. A member is held to it by the policy anyway; the engine's service role, which `planDeps.read` uses, passes over row-level security and is held only by this filter. So agents and people read the same plan.
- Tests: `recordPlan.test.ts` round-trips `fuente` and refuses a bad `etapa`. `planServices.test.ts` checks that `listPlan` filters by `mirror_shown`; which tasks that keeps is held in pgTAP and `plan.db.test.ts` (as a member, as the service role, and by a member's own query).

### Task 3: reading a code repo's plans (pure)
`apps/engine/src/codePlans.ts`:
- `export interface CodePlan { plan: string; stage: 'ideas' | 'ready' | 'ongoing'; title: string; path: string; sha: string }`.
- `export function codePlanOf(path: string): { plan: string; stage: CodePlan['stage'] } | null`, for a path inside the plans folder:
  - `ideas/x.md`, `ready/x.md`, `ongoing/x.md` and `ongoing/soak/x.md` (soak counts as `ongoing`);
  - anything else is null.
- `export function codePlanTitle(raw: string, plan: string): string`:
  - the first `# ` line, cut to `PLAN_LIMITS.taskTitle`;
  - else the file name, with its dashes made spaces.
- `export function mirrorChanges(plans: CodePlan[], mirrored: MirroredTask[], taken: ReadonlySet<string>, today: string, repo: string): MirrorChange[]` (tasks of another repo are left alone):
  - `MirroredTask` is `{ id: string; source: PlanTaskSource; state: PlanState; title: string }`.
  - `MirrorChange` is `{ kind: 'create'; id; file: PlanTaskFileChange } | { kind: 'update'; id; file: PlanTaskFileChange }`.
  - The rules:
    - A plan in `ready/` or `ongoing/` with no task is **created**:
      - with `estado` `por-hacer` for `ready` and `en-marcha` for `ongoing`;
      - `creada` today, `fuente`, and the title.
      - A plan in `ideas/` with no task is not created.
    - A task whose plan changed stage or title is **updated**:
      - it gets the new `etapa` and title (an idea is never read, so a move to `ideas/` keeps the title);
      - its state changes only when the stage itself moved, and only one way: a move to `ongoing` starts a todo task. A move to `ready` never demotes a doing task (the wake is evidence; Slice 2 decides with more of it), a title change alone never touches the state, and a done task's state is never changed here (Slice 2 reopens on evidence).
    - A task whose plan is gone gets `etapa: retirado`, and its state is left alone.
    - It never writes `quien`, `hito`, `fecha` or `notas`.
- Tests in `apps/engine/test/codePlans.test.ts`, one per rule above, plus:
  - a plan with no `# ` line;
  - a plan whose name is no record id (it gets `planIdFor`'s id; its `fuente.plan` must still be a valid id, else it is skipped);
  - two plans with the same name in `ready/` and `ongoing/` (the `ongoing` one wins);
  - a done task whose plan moved back to `ready/` (state kept, `etapa` updated).

### Task 4: the mirror (I/O) and the tick
- `apps/engine/src/plan.ts`:
  - export `commitPlan` (unchanged) for the mirror;
  - `projectPlan`/`applyPlan` and `planFiles` carry the three source columns.
  - `applyPlan` deletes the rows whose file went before it upserts, and `projectPlan` keeps one file per `(repo, plan)`: the row that holds it while its file is there (until that file names another plan), else the lowest id. The others are noted `not read (another task mirrors <repo> <plan>)`, like any file that can't be read. Without it, a `git mv` of a mirrored task or a second file with the same `fuente` failed every later projection on the unique constraint, and froze the organisation's plan.
- `apps/engine/src/codePlanMirror.ts`:
  - `export async function mirrorSource(deps: PlanDeps, record: RecordRepo, code: RecordRepo, source: PlanSourceRow): Promise<{ changed: number; headSha: string }>`:
    - reads the code repo's head;
    - returns at once when it equals `source.headSha`;
    - lists `tree(plansDir, head)` and reads the title of every `ready/` and `ongoing/` plan; an `ideas/` plan is never read (its title is its file name). A plan whose name is no record id is skipped and logged (`engine.plan.mirror.skipped`). A missing folder or a read that fails throws: a plan left out would be retired;
    - computes `mirrorChanges` against the record's mirrored tasks of that repo, found in the record at its head (a row whose blob matches says whether it mirrors; any other file is read). An unreadable task file that mirrored a plan holds that plan back (`engine.plan.mirror.unreadable`);
    - commits them in **one** commit, signed `Ghostaff`, with the message `refleja N planes de <repo>`.
  - `export async function mirrorAll(deps, sources: PlanSourceStore, reach: (orgId: string, repo: string) => Promise<{ record: RecordRepo; code: RecordRepo } | null>): Promise<number>`:
    - one source at a time;
    - a source that fails is logged as `engine.plan.mirror.failed` with its org and repo, and the rest go on;
    - `head_sha` and `mirrored_at` are written only once the head is mirrored: after its commit, or when it changed nothing.
  - `reach` mints a `read` token with `freshRepoToken(org.installation, repo, 'read')` and builds `githubRepo`. An organisation without a GitHub installation gives null, logged once per tick. (changed before Slice 3: a source that fails or can't be reached now waits before its next try, so it is logged once per wait; the `reach` token is the cached `evidence` one.)
- `apps/engine/src/recordStore.ts`: `PlanSourceStore`, with `sources(): Promise<PlanSourceRow[]>` and `mirrored(orgId, repo, headSha): Promise<void>`.
- `apps/engine/src/server.ts`: a tick entry `codePlans: { run: () => mirrorAll(...), fallback: 0 }`, after `generalPlan`.
- Tests:
  - `apps/engine/test/codePlanMirror.test.ts`, with the fake record of `test/fixtures/fakePlan.ts` and a fake code repo:
    - first mirror;
    - nothing changed (no commit);
    - a stage move;
    - a deleted plan;
    - the record moving during the commit (retried, as `commitPlan` does);
    - the code repo unreachable (nothing committed, `head_sha` not written).
  - `plan.db.test.ts`: the source columns are projected; a renamed mirrored file moves its row; of two files with the same `fuente`, one is read and the other named.

### Task 5: a mirrored task's state is the code's
`apps/engine/src/plan.ts`:
- `updateTask`:
  - a patch with `state` for a task with a source is refused with `PlanRefusal(409, 'moves_with_code', '«…» se mueve con el código: su estado cambia con lo que llega a develop y a beta.')`;
  - a patch with `title` is refused the same way (`«…» se mueve con el código: su título es el de su plan.`): the mirror would write the plan's title back;
  - a patch of milestone, owner, date or notes passes.
- `deleteTask` of a task with a source is refused with `409 'moves_with_code'`: it would come back on the next mirror.
- `answerProposals` is untouched: mirrored tasks are never proposals.
- `updateOwnTask` with a state for a task with a source is refused with the agent's words: `Esta tarea se mueve con el código: se cerrará sola cuando su código llegue a beta. Apunta en notas lo que hiciste.` Notes still pass.
- `startTasks` still moves a mirrored task from todo to doing: the wake's run is evidence (section 5).
- `planWakes.ts`: no agent is woken for a hidden mirrored task. The database filters it, through the computed field `public.mirror_shown(plan_tasks)` (Task 1's migration), so it takes no place in the batch and stays untold until it shows.
- The wake's line and `actualizar_tarea`'s description tell the agent that a task from code closes itself when its code reaches beta, and that it only writes notes on it.
- Tests in `plan.test.ts`, one per line above.

### Task 6: the app
- `apps/mobile/lib/planBoard.ts`: `moveLock` takes the source into account, so that a task with a source has its **state** locked, with the reason `Se mueve con el código.` A new `export function stateLock(task: PlanTask): string | null` says only that. `moveLock` keeps its meaning (everything locked: an agent you can't talk to).
- `MoveSheet.tsx`, for a task with `stateLock`:
  - the state rows are replaced by one line with the lock icon and the reason;
  - «Cambiar de hito» stays.
- On the desktop:
  - dragging a mirrored card onto another column is refused;
  - dropping it on a milestone, or on a block in «Por hito», works. Dropped on another block's column, only its milestone changes (the block is outlined).
- `TaskCard.tsx`:
  - a mirrored card shows a small code mark (Phosphor `GitBranch`, muted, 14 px) before the owner;
  - its accessibility label adds `Se mueve con el código`.
- `plan/tarea/[id].tsx`:
  - the state control is read-only for a mirrored task, with the reason under it;
  - the title is read-only too: it is the plan's, and the engine refuses a new one (Task 5);
  - «Eliminar» is not offered;
  - the plan's repo and name are shown as `ghostaff-ai/app · plan-tab-v2`: where its file is depends on the source's plans folder (and `ongoing/soak/`), which the app doesn't know.
- Tests:
  - `planBoard.test.ts`: `stateLock`, and a mirrored card's drop on a column refused and on a milestone accepted;
  - `planWrites.test.tsx`: the sheet of a mirrored task has no state rows.

### Task 7: the docs
- [plan-tab-v2.md](plan-tab-v2.md), section C: one line saying it is replaced by this plan.
- [roadmap.md](../../decisions/roadmap.md), decision 4: amended as in decision 2 above, dated.
- [architecture.md](../../architecture.md): a short «Plan from code» entry once Task 4 lands.

### Built (Slice 1)

Landed in #461; [architecture.md](../../architecture.md), «Plan from code», describes it. No organisation has a `plan_sources` row, so nothing is mirrored or seen. Where it differs from the tasks as first written (the tasks above now say what was built):

- **The folder never undoes a task en marcha**, and a change of title alone never moves a state (Task 3).
- **A hidden mirrored task wakes nobody**, filtered in the database (`mirror_shown`), and agents are told a task from code closes itself (Task 5). Nothing closes it until Slice 2.
- **A mirrored task's title is read-only**, in the app and in the engine (Tasks 5 and 6).
- **Every `ready/` and `ongoing/` plan is read again each time the repo's head moves**: no sha is kept per plan.
- **One task per plan of a repo, whatever the record's files say** (Task 4): a renamed or second file mirroring the same plan no longer freezes the projection of the whole plan; the second is named and not read.
- **Which tasks are seen is decided once, in the database** (Task 1): `mirror_shown` in the members' policy on `plan_tasks`, and as `listPlan`'s filter for the engine. An older build or a member's own call sees no hidden task either. The TS copy (`isMirrorShown`) is gone.
- **The app names a mirrored task's repo and plan** (`ghostaff-ai/app · plan-tab-v2`), not a file path it would have to guess (Task 6).
- **A source's repo is lower case and its plans folder a path inside the repo**, checked by the database; the record refuses a `fuente.repo` in upper case (Tasks 1 and 2).

### Left from Slice 1

Settle before Slice 3 connects a source:

- **A source that keeps failing has no back-off.** It logs an error on every tick, which would trip the engine-failing alert. So does a source of an organisation with no GitHub installation: `engine.plan.mirror.unreachable` warns on every tick. (settled before Slice 3: the plan mirror waits 2^(failures−1) minutes, an hour at most, for a source that fails or can't be reached.)
- **Agents that read the record's files directly** (runs, `leer_registro`) can see the files of hidden mirrored tasks under `plan/tareas/`: only reads of the database (`mirror_shown`) hide them. Decide this before a source exists. (settled before Slice 3: accepted, rule 9: a git clone can't hide a file.)
- **Each tick mints a token and reads the head once per source**, moved or not. (settled before Slice 3: the token is cached; the head is still read once a tick.)

To pick up with the slice that touches it:

- **A plan moved back to `ready/` stays En marcha**: Slice 2 demotes nothing, and «Parada» (Slice 5) is what will show one nobody works on.
- **The wake's claim does not check visibility again**, so a task hidden between `due()` and the claim, in the same tick, is still told.
- **An unreadable task file that was never projected does not hold its plan back**, so the mirror could write a second task (`-2`) for the plan. The projection reads only one of them and names the other, so nothing freezes, but the second file stays in the record until someone removes one.
- **A swap of two mirrored tasks' `fuente` by hand** is never read: each file waits for the plan the other's row holds. Nobody but the mirror writes `fuente`.
- **The engine's tests read the plan through a fake `read`** (`test/fixtures/fakePlan.ts`) that shows every task, hidden or not; only the real `listPlan` hides them (`plan.db.test.ts`).
- **A plan's title is its first `# ` line**, even one inside a code fence or front matter.

### Slice 1: review focus (what no task's tests cover by name, and where each is pinned)
1. **A plan file larger than the record's file limit, or binary**: its title falls back to its name (Task 3, a test with an empty body).
2. **The organisation's installation doesn't include the repo** (GitHub 404 on the token): logged, nothing committed, retried next tick (Task 4, unreachable test).
3. **The same plan name in two connected repos**: two tasks, two ids (`planIdFor` gives `-2`), identity by `(repo, plan)` (Task 3).
4. **A person's change of milestone landing in the same minute as a mirror**: `commitPlan` retries on the moved head, and the mirror never writes `hito` (Task 4, the moved-record test).
5. **A mirrored task given to an agent you can't talk to**: `moveLock` (everything locked) wins over `stateLock` (Task 6).

## Slice 2: tasks (written 2026-12-24 against `origin/develop` ff66b4de)

Evidence and phase, still hidden: no source is shown until Slice 3, so nobody sees any of this yet. Each task is test-first and ends green with `pnpm check` (and `pnpm test:db` and pgTAP where it touches the database). Migration version: one after the last on `origin/develop` when it lands (today's last is `20261224990000`).

**What counts, decided here** (Claude, 2026-12-24, from section 3 and 4; Jaime can overturn any):
- **Evidence is the default branch's first-parent history**: one commit per merged PR (its merge or squash commit carries the whole PR's diff and its number) or per direct push. A PR branch's own commits are not walked one by one.
- **A commit is linked to a plan** when it changes code (a path not ending in `.md`) and touches that plan's file (`<plansDir>/{ideas,ready,ongoing,ongoing/soak}/<plan>.md`, its old name when renamed). A Markdown-only commit links nothing: a move to `ongoing/` already starts its task through the mirror (Slice 1).
- **An open PR is linked** the same way, by its files. Every open PR is stored, one that links nothing with no plans, so its files are read again only when its head moves.
- **A road to beta** is `{ name, workflow, job, paths }`, every part required. `paths` are path prefixes (`apps/engine/`), not globs. A road applies to a commit when one of its changed non-Markdown paths starts with a prefix. A road is reached at a commit when a completed run of `workflow` on the branch, at that commit or a later one, proves it: every job whose name starts with `job` succeeded, and there is at least one. What the run says of itself is never asked: a run whose one job was skipped may say it succeeded. A run whose matching jobs were all skipped proves nothing, nor does a run a pull request started (`pull_request`, `pull_request_target`), whatever head branch GitHub gives it. The commit is dated by the oldest proving run at or after it among those read: a later deploy of the same code never moves its date. (changed before Slice 3: a road may also name the `step` that ships, and then a matching job proves it only when that step succeeded.)
- **A commit is in beta** when every road that applies to it is reached at it or after. A road no longer in the source's settings holds no commit back. A commit no road applies to (only `scripts/`, say) is in beta when it is walked: nothing deploys it. Once in beta it stays so: a rollback is not reflected.
- **A task's phase**: none without linked code; the branch's name (`develop`) while any linked code commit is not in beta; the environment's name (`beta`) once all are.
- **State from evidence** (mirrored tasks only; the mirror's own rules from Slice 1 stay):
  - a todo task with a linked code commit or a linked open PR goes to doing, in `ready/` too (evidence wins over the folder);
  - a done task with a linked code commit on a later day than its `done` goes back to doing;
  - a task whose plan is gone (`retirado`) with linked code is done, on the day its last linked commit reached beta, or today if it hasn't (one done before that commit moves to the new day); without linked code it stays as it is, hidden (Slice 1);
  - nothing in this slice demotes a doing task: a plan moved back to `ready/` stays En marcha («Parada», Slice 5, shows one nobody works on).
- **A source's roads are not set** until someone sets them (`roads` null): its evidence is not read at all (no walk, PRs or runs), said in an info line each tick. Set to an empty list, they say nothing deploys, and every commit is in beta once walked. (changed before Slice 3: with a road refused they count as not set, and why is said once per engine process, not each tick.)
- **The first walk** of a source goes back 30 days, at most 500 commits. Later walks stop at the first commit already stored, at 500 at most (a gap, logged). The walk lists the first-parent chain from the history only, 100 a page; then a tick reads whole the oldest 100 commits of it not stored and stores them, oldest first, in one call. The next tick's walk stops at the newest stored and goes on: a 250-commit first walk takes three ticks, and a commit that can't be read costs its batch again, never the whole walk. (changed before Slice 3: the commits read before one that fails are stored, and one that can't be read on 3 syncs in a row is stored unread, so the walk goes on.)
- **Each step fails alone**: the walk, the PRs and the roads; the PRs read before one whose files fail are kept. After a tick where a step failed the source waits 2^(failures−1) minutes, an hour at most, before its next evidence sync (`plan_sources.evidence_failures`, `evidence_failed_at`); the plans still mirror every tick, and a sync without failure forgets the count. One `engine.plan.evidence.synced` line per source per tick that did anything says how many GitHub calls it made (an installation has 5,000 an hour, shared with its agents) and what it stored. (changed before Slice 3: a road whose runs can't be read waits alone and fails no step, and the `synced` line is left out of a tick that only listed the open PRs.)
- **The tick reads it**, every minute, as the mirror does; no webhook in this slice.
- **The token** is `evidence`: contents, metadata, pull requests and Actions, read only, nothing else; minted once per source per tick as today. (changed before Slice 3: the engine keeps it until five minutes before it expires.)

Ghostaff's own roads, for Slice 3 to set (and for tests): `engine` = `ci.yml`, job `Deploy`, paths `apps/engine/`, `apps/runner/`, `packages/`, `supabase/`; `app` = `beta.yml`, job `Beta (`, step `Publish over the air`, paths `apps/mobile/`, `packages/shared/`; `web` = `web.yml`, job `ghostaff.ai`, paths `apps/web/`. (The `app` road's step was added before Slice 3: its job ends green without shipping.)

### Task 1: database
- Migration:
  - `plan_sources` gets its settings and what the engine saw:
    - `branch text`: the branch to read, null for the repo's default; checked as a branch's name (not empty, no spaces, no `..`, not starting with `refs/` or `/`);
    - `roads jsonb`, null until set (not configured), checked as an array (each road is checked by the engine, Task 2);
    - `done_env text not null default 'beta'`, checked `^[a-z0-9-]{1,40}$`;
    - `head_branch text`: the branch the engine last read, written with `head_sha`; (changed before Slice 3: only `addCommits` writes it, not the mirror, and `restart` clears it.)
    - `evidence_failures integer not null default 0` and `evidence_failed_at timestamptz` (both or neither), the evidence syncs failed in a row, written by the engine only (Task 5).
  - `code_commits`: `org_id`, `repo`, `sha`, `seq bigint` (its place on the branch, growing from 1), `committed_at timestamptz`, `author text` (nullable: GitHub may give none), `message text` (its first line, at most 200), `pr integer` (over 0), `plans text[] not null default '{}'` (plans it is linked to), `roads text[] not null default '{}'` (roads that apply), `reached_at timestamptz` (when every road was reached; null until then). Primary key `(org_id, repo, sha)`, unique `(org_id, repo, seq)`, foreign key `(org_id, repo)` to `plan_sources` on delete cascade; a partial index on `(org_id, repo, seq) where reached_at is null`, which every tick asks for. Every walked commit is stored, linked or not (Slice 5 counts the others). (changed before Slice 3: `roads` is gone; `paths text[]` keeps the code paths the commit changed.)
  - `code_pulls`: `org_id`, `repo`, `number integer` (over 0), `title text`, `head_sha text`, `plans text[] not null default '{}'`, `open boolean not null`, `updated_at timestamptz`; primary key `(org_id, repo, number)`, same foreign key. Every open PR read is stored, with no plans when it links none.
  - `code_roads`: `org_id`, `repo`, `road text`, `sha text`, `seq bigint` (over 0), `run_id bigint`, `run_at timestamptz` (the run that proved the road furthest along; all four null until one did), `judged_at timestamptz` (when the newest run read on a stored commit completed); primary key `(org_id, repo, road)`, same foreign key.
  - Members read their organisation's rows of the three tables; only the engine writes.
  - `public.code_phase(t public.plan_tasks) returns text`, a computed field like `mirror_shown`, for members and the engine: null without a source or a linked code commit (`plans @> array[t.source_plan]`); the source's `head_branch` while one of them has `reached_at` null; else its `done_env`.
- pgTAP, `supabase/tests/database/code_evidence.test.sql`: another organisation's member reads none of the three tables; a member writes none; `code_phase` gives null, the branch and the environment in the three cases, and null before a branch was read; a bad `done_env`, a `roads` that is no array, a bad `branch`, a `seq`, `pr` or `number` of 0 and a failure count without its time are refused; `roads` is null until set, and `[]` is kept apart from it; the pending commits' index is partial; deleting a source deletes its evidence.
- `settings.ts` (`code_phase` as `not_a_setting`, as `mirror_shown`), the export tables, and the close-organisation walk, as Slice 1 did for `plan_sources`.

### Task 2: the shared model
- `packages/shared/src/plan.ts`:
  - `PlanTask.phase: string | null` (`code_phase`);
  - `export interface PlanSourceRoad { name: string; workflow: string; job: string; paths: string[] }` and `export function planSourceRoads(raw: unknown): { roads: PlanSourceRoad[]; refused: string[] }`, keeping the valid ones and saying, in Spanish, why each other was refused (no name or a repeated one, a workflow that is no `.yml`/`.yaml` file name, no `job` or one that says nothing, no paths, a path starting with `/` or holding `..`);
  - `export interface CodeEvidence { commits: CodeCommitEvidence[]; pulls: CodePullEvidence[]; branch: string | null; doneEnv: string }`, with `CodeCommitEvidence { sha; message; pr: number | null; committedAt; reachedAt: string | null }` and `CodePullEvidence { number; title; open: boolean }`.
- `packages/shared/src/services/index.ts`:
  - `PLAN_TASK_COLUMNS` and `planTaskFromRow` carry `code_phase`;
  - `export async function listTaskEvidence(sb, orgId, repo, plan): Promise<CodeEvidence>`: the linked code commits, newest first, 50 at most; the linked PRs, open first, 50 at most; the source's `head_branch` and `done_env`.
- Tests: `planSourceRoads` keeps and refuses each case; `planServices.test.ts` for the columns and `listTaskEvidence`'s queries; `plan.db.test.ts`: `listPlan` gives `phase` in the three cases.

### Task 3: evidence (pure)
`apps/engine/src/codeEvidence.ts`:
- `export interface CodeCommit { sha: string; parents: string[]; message: string; author: string | null; date: string; files: { path: string; previous: string | null }[] }` (`date` is the committer's).
- `export function commitLinks(files: CodeCommit['files'], plansDir: string): { plans: string[]; code: boolean }`: `plans` is empty unless `code` (rules above); a name that is no record id is left out; sorted, without repeats.
- `export function commitPr(message: string): number | null`: `Merge pull request #N …` or a first line ending `(#N)`.
- `export function roadsFor(files: CodeCommit['files'], roads: PlanSourceRoad[]): string[]`. (changed before Slice 3: it takes the commit's code paths, `codePaths(files)`, and null applies every road.)
- `export function proves(run: RoadRun): boolean` and `export function roadReachedAt(seq: number, proofs: { seq: number; at: string }[]): string | null`, with `RoadRun { id: number; sha: string; at: string; event: string; jobs: { name: string; conclusion: string | null }[] }` (`at` is when it completed; `event` what started it; `jobs` already filtered by the road's prefix): whether a run proves its road (never a pull request's run), and the earliest `at` of the proofs at `seq` or later. (changed before Slice 3: `proves(run, step?)`, and each job carries its steps.)
- `export function inBeta(commit: { seq: number; roads: string[] }, reached: ReadonlyMap<string, { seq: number; at: string }>, walkedAt: string): string | null`: when it reached them all (the latest of their `at`), `walkedAt` when no road applies, or null while one is not reached.
- `export function evidenceChanges(tasks: MirroredTask[], evidence: ReadonlyMap<string, PlanEvidence>): MirrorChange[]`, with `PlanEvidence { lastCommitDay: string | null; reachedDay: string | null; openPull: boolean }` and `MirroredTask` gaining `done: string | null`: the state rules above, except retirement. `withEvidence(mirror, tasks, evidence)` writes them over the mirror's changes, the tasks those create included.
- `codePlans.ts`: `mirrorChanges` takes the same evidence map as a sixth parameter, and a plan gone with linked code (`lastCommitDay` not null) is done on `reachedDay ?? today`, one already done too when that code is later than its `done`.
- Tests in `apps/engine/test/codeEvidence.test.ts` and `codePlans.test.ts`, one per rule, plus: a renamed plan file links by its old name too; a commit touching two plans links both; a plan in `ideas/` touched with code is linked (its task, when it reaches `ready/`, starts at once); a done task with a commit the same day stays done; a road whose matching jobs were all skipped is not reached by that run. A run on a sha that isn't stored is passed over (Task 5's tests).

### Task 4: reading GitHub
`apps/engine/src/codeHost.ts`, the GitHub calls the evidence needs, apart from `RecordRepo` (a record never needs them):
- `export interface CodeHost { calls(): number; head(branch: string | null): Promise<{ branch: string; sha: string }>; history(sha: string): Promise<Pick<CodeCommit, 'sha' | 'parents' | 'date'>[]>; commit(sha: string): Promise<CodeCommit>; openPulls(): Promise<{ number: number; title: string; headSha: string; updatedAt: string }[]>; pullFiles(number: number): Promise<CodeCommit['files']>; runs(workflow: string, branch: string): Promise<{ id: number; sha: string; at: string; event: string }[]>; jobs(runId: number): Promise<{ name: string; conclusion: string | null }[]> }`;
- `export function githubCodeHost(repo: string, token: string, f?: Fetch): CodeHost`:
  - `head` reads the repo's default branch when `branch` is null;
  - `history` is one page of 100 commits from `sha`, newest first, without their files; (changed before Slice 3: with each one's message and author; `jobs` gives each job's steps.)
  - `commit` reads every page of a commit's files (GitHub gives 300 at most per page, 3000 in all; more is said in the log and the commit is taken as it was read);
  - `openPulls` and `pullFiles` read 100 per page, every page;
  - `runs` gives the 20 newest completed runs of the workflow on the branch, with what started each;
  - `calls` counts the requests made, each page one;
  - a refusal throws `GithubRefused`, as `githubApp.ts` does.
- A fake for tests in `test/fixtures/fakeCodeHost.ts`.
- Tests in `apps/engine/test/codeHost.test.ts` against a fake `fetch`: the URLs, the paging, a 404.

### Task 5: the evidence sync and the tick
- `CodeEvidenceStore` (declared in `codeEvidenceSync.ts`; `apps/engine/src/recordStore.ts` implements it with the service role): `knownShas(orgId, repo, shas): Promise<Map<string, number>>` (sha → `seq`, for the walk's stop and to place a run), `lastSeq(orgId, repo)`, `mirroredRows(orgId, repo): Promise<MirroredTask[]>` (the projected tasks of that repo, hidden ones too), `addCommits(orgId, repo, branch, rows)` (writes `head_branch` first: a task's phase names it), `pulls(orgId, repo)` (the open ones), `savePulls(orgId, repo, rows)`, `pending(orgId, repo)` (the commits not in beta, with the roads each waits on), `roads(orgId, repo)`, `saveRoad(orgId, repo, road)`, `reached(orgId, repo, shas, at)`, `evidence(orgId, repo): Promise<Map<string, PlanEvidence>>` and `saveFailures(orgId, repo, failures, failedAt)`. `PlanSourceRow` gains `branch`, `roads` (null when not set; else through `planSourceRoads`, a refused road logged as `engine.plan.evidence.road` and left out), `doneEnv`, `evidenceFailures` and `evidenceFailedAt`; `mirrored(orgId, repo, head)` also writes `head_branch`. (changed before Slice 3: `pending` gives each commit's paths; the store also has `restart` and `saveStuck`; a refused road is no longer logged here or left out, the source's roads count as not set; and `mirrored` writes no `head_branch`, only `addCommits` does.)
- `apps/engine/src/codeEvidenceSync.ts`, `export async function syncEvidence(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, head: { branch: string; sha: string }, now: Date): Promise<{ changed: boolean }>`: nothing for a source whose roads are not set (an info line), nor while it waits after a failure (rules above); else these three steps, each in its own try (a failure logged as `engine.plan.evidence.failed` with its `step`), then the failures saved or forgotten and the `synced` line:
  1. list the first parents from `head.sha` (rules above), then read whole and store the oldest 100 not stored in one call, oldest first, with their `seq`, links, roads and, for a commit no road applies to, `reached_at` now; (changed before Slice 3: commits are stored with their code `paths`, not their roads: `code_commits.roads` is gone.)
  2. read the open PRs; read the files of each whose head moved; store them, and mark closed the stored ones no longer open; when one's files fail, keep those read before it;
  3. for each road in the settings that some stored commit waits on, read its runs and judge those on stored commits not judged yet (`judged_at`), each once, reading their jobs (a pull request's run is passed over unread); save the road's proof only when it is at a commit further on; then set `reached_at` for the commits now complete (`roadReachedAt`, `inBeta`). A road whose runs can't be read is logged (`engine.plan.evidence.runs.failed`), counts as a failed step, and the others go on; (changed before Slice 3: the roads a commit waits on are those that apply to its paths today, and a road that can't be read backs off alone instead of failing the step.)
  4. `changed` is true when a linked commit was stored or a linked PR opened or closed (logged; what to commit is decided from the tasks, below).
- `codePlanMirror.ts`: `mirrorSource` becomes: read the head; `syncEvidence` (anything it throws, the database most likely, is logged as `engine.plan.evidence.failed` and the plans still mirror, on the evidence already stored); when the head moved read the plans (as today); when the head moved, or `evidenceChanges` on `mirroredRows` gives anything (so a commit that failed is tried again next tick, without reading the record every minute), one `commitPlan` with `mirrorChanges` (only when the plans were read) then `evidenceChanges` on the tasks as they were left (`withEvidence`). `codeReach` gives the record, the code repo and a `CodeHost` with one `evidence` token (a new `RepoAccess`, `githubApp.ts`).
- Tests: `apps/engine/test/codeEvidenceSync.test.ts` with the fake host and a fake store: first walk (30 days, 500 at most), a 250-commit first walk taking three ticks of 100 reads at most, a later walk stopping at a stored commit, a gap logged once, a merge commit's PR number, an open PR linking then closing, a road reached later, a commit no road applies to, a pull request's run proving nothing, a refusal at the 50th commit of a batch storing none of it and the next tick reading only that batch, PRs failing without stopping the roads and the other way round, the PRs read before a failing one kept, the back-off waiting and then forgetting, the `synced` line counting the calls, a source with no roads set reading nothing; `codePlanMirror.test.ts`: a todo task in `ready/` goes doing on an open PR without the head moving, a retired plan with code is done, a done task with new code reopens; `codeEvidence.db.test.ts` for the store's queries against Postgres.

### Task 6: the app
- `apps/mobile/lib/plan.ts`: `TaskSignal` gains `{ kind: 'phase'; text: string }`, `En <phase>`. Order: «Te espera», «Trabajando», a passed day in red, the phase, then the day. A done task shows its done day, not the phase.
- `TaskCard.tsx`: the phase in the muted colour (not violet: violet is an agent at work).
- `plan/tarea/[id].tsx`, for a mirrored task, a «Historia» section under the plan's name, read with `listTaskEvidence`:
  - `Creada, 18-dic`;
  - `<agente> empieza, 19-dic` when it was told (`agentToldAt`);
  - each linked commit, oldest first: `PR #356 · develop, 19-dic → beta, 20-dic` (the commit's short sha when it has no PR; `→ beta` only once reached), opening the PR or the commit on GitHub with a tap;
  - each open PR: `PR #371 abierto` (a closed one is not listed: merged, its commit says it; dropped, nothing does);
  - `Hecha, 20-dic` when done.
- Tests: `planBoard`/`plan` tests for the signal order; `planWrites.test.tsx` (or a new `taskHistory.test.tsx`) for the lines above, an empty history, and a commit not yet in beta.

### Task 7: the docs
- This plan: «Built (Slice 2)» and «Left from Slice 2», as Slice 1 has them.
- [architecture.md](../../architecture.md), «Plan from code»: the evidence tables, the sync, the phase.

### Built (Slice 2)

On branch `feat/plan-from-code-slice2`, not landed yet; [architecture.md](../../architecture.md), «Plan from code», describes it. No organisation has a `plan_sources` row, so no evidence is read and nothing is seen. Where it differs from the tasks as first written (the tasks above now say what was built): (changed before Slice 3: it landed in #500.)

- **A commit is dated by its first deploy**, not the newest run: each run is judged once (`code_roads.judged_at`), and a road's proof is saved only when it is further along the branch, so a redeploy of older code never takes a commit out of beta. `reachedRoad` became `proves` and `roadReachedAt` (Tasks 3 and 5).
- **A road removed from the settings stops holding commits** (Task 5).
- **Every open PR is stored**, linked or not, so an unlinked one's files are not read every minute (Tasks 1 and 5).
- **A commit's author may be null** (Task 1).
- **`CodeHost` also reads the head and the history** (`head(branch)`, `history(sha)`), so the source's `branch` is honoured and a walk reads whole only the commits it stores (Task 4).
- **An evidence failure does not stop the plan mirror** (Task 5).
- **A retired plan's done task moves to the day of later code** (Task 3).
- **«Historia» lists only open PRs**, and a task's evidence is capped at 50 commits and 50 PRs (Tasks 2 and 6).
- **A source's roads are not set until set** (`roads` null, not `[]`), and such a source has no evidence read: an empty default would have put its whole first walk in beta and closed every retired plan with code (Tasks 1 and 5).
- **Every road names its job, and only a job that ran proves it**; a run a pull request started proves nothing (Tasks 2, 3 and 4).
- **The walk is stored 100 commits a tick**, oldest first, so its progress persists and a failure costs one batch; **the walk, the PRs and the roads fail apart**, and **a source backs off** after a failure, 2^(n−1) minutes up to an hour; each tick that did anything logs its GitHub calls (Tasks 1, 4 and 5). (changed before Slice 3: a commit that can't be read no longer costs the whole batch, since those before it are stored; roads back off on their own, and a tick that only listed the open PRs logs nothing.)
- **The token is `evidence`**, a new `RepoAccess` with only what the evidence reads, not `prs-read` (Task 5).
- **The database checks more**: a source's `branch`, a commit's `seq` and `pr`, a PR's `number`, a road's `seq`; the commits not in beta have a partial index (Task 1).

### Left from Slice 2

Settle before Slice 3 connects a source:

- **A «poison» commit freezes a source's walk for good**, at one batch an hour: the walk stores the oldest unstored commits first, so one it can never store blocks every later one. Known cases: `commitPr` reads `#0` or a number past int4 (the database checks `pr > 0` and an integer), a NUL in a first line, a commit GitHub never serves. `commitPr` should take only `[1-9]\d*` within int4, and a commit that keeps failing should be stored without what fails, or skipped and logged. (settled before Slice 3: no commit that can't be read holds the walk for more than 3 syncs.)
- **No test runs the plan mirror while a source's evidence is backing off** (correct by construction: the back-off returns inside `syncEvidence`), and a tick that only polls runs is not in `engine.plan.evidence.synced`. (settled before Slice 3: tested, and a tick that only polls runs is logged.)
- **Check one real `runs` response for each of Ghostaff's roads before setting them**: the `head_sha` and `head_branch` of a run started by `workflow_run` (is it the branch's commit, or the triggering run's?), and how a run whose every job was skipped is listed (completed? with what conclusion?), so `status=completed` and the job prefix read what the roads assume. (settled before Slice 3: read on `ghostaff-ai/app`, see «What GitHub really answers» below.)
- **The app's road can say «En beta» for a change that did not ship.** `beta.yml`'s «Beta (» job succeeds when it decides to build nothing, without `EXPO_TOKEN`, and on an iPhone build sent with `--no-wait` that fails later on EAS. Settle it when setting Ghostaff's roads. (settled before Slice 3: a road may name the step that ships; the `--no-wait` iPhone build is left, below.)
- **A refused road counts as removed**: a mistake in the settings marks its waiting commits in beta, and that is never recomputed. It is also logged on every tick (`engine.plan.evidence.road`), outside the back-off. (settled before Slice 3: a refused road leaves the roads not set, so no evidence is read.)
- **A road's settings are fixed per commit when walked**: `code_commits.roads` is written once, so a road added later never applies to older commits, and one whose paths change keeps the old ones for them. (settled before Slice 3: a commit keeps its paths, and its roads are those of the settings when judged.)
- **A branch changed in the settings mixes two branches in one `seq` line**: the walk of the new branch numbers on after the old one's commits, and stops at any commit the two share. (settled before Slice 3: the walk starts again.)
- **One unreadable road slows the whole source**: a road whose workflow GitHub refuses (a wrong file name, say) fails the roads step every time, so the source's walk and PRs back off to once an hour with it. (settled before Slice 3: each road backs off alone.)

To pick up with the slice that touches it:

- **A tick's cost grows**: every linked commit is read from the database each time (`evidence`), a source without a set `branch` takes two GitHub calls for its head, and one whose head is older than 30 days lists its history again, having stored nothing. The `synced` line now says each tick's calls. (changed before Slice 3: the line is no longer said on a tick that only listed the open PRs.)
- **A source whose roads are not set says so every minute** (`engine.plan.evidence.unconfigured`, info). (settled before Slice 3: once per engine process.)
- **A commit waiting on several roads can be dated late**: `code_roads` keeps only each road's furthest proof, so an earlier one is forgotten by the time the last road is reached.
- **A run on a commit not walked yet can be passed over for good**, once a newer run on a stored commit has been judged.
- **A plan retired in a head whose evidence failed to read** stays open if it had no linked code stored before, until the head moves again: nothing but a read of the plans closes a retired task.
- **A held (unreadable) task can make the tick read the record every minute** to change nothing.
- **A PR closed while the open ones are paged** can hide another that is still open for one tick.
- **The failure count is written as read at the tick's start plus one**, not incremented in the database: right while ticks never overlap for a source, which the walk's `seq` already assumes. (changed before Slice 3: the mirror's, each road's and the stuck commit's counts are written the same way.)
- **`listTaskEvidence` restates `done_env`'s default** (`beta`), which the column already holds.
- **No test renders a card with a phase**, or the warning for a PR of 3000 files or more.

### Slice 2: review focus (what no task's tests cover by name, and where each is pinned)
1. **A merge commit with more than 300 files**, the plan's file on a later page: still linked (Task 4, paging test; Task 3, `commitLinks` on a long list).
2. **The default branch rewritten** (force-pushed): the walk never meets a stored commit, stops at 500 and logs a gap; `seq` keeps growing (Task 5, gap test).
3. **A run on a commit that wasn't walked** (a dispatch on an old sha, or a head newer than the walk): passed over for the next run (Task 3).
4. **The app's road on a commit that doesn't touch the app**: the road doesn't apply, so its skipped native build never holds the commit out of beta (Task 3, `roadsFor`; Task 5, a commit no road applies to).
5. **A plan's own PR closed without merging**: the PR is marked closed; the task, moved to doing by it, stays doing (nothing demotes in this slice) (Task 5, open-then-closed test).

## Before Slice 3: tasks (written 2026-12-25 against `origin/develop` 1f428722)

What «Left from Slice 1» and «Left from Slice 2» said to settle before a source is connected, in one pull request. Nothing is shown yet: no organisation has a `plan_sources` row. Each task is test-first and ends green with `pnpm check` (and `pnpm test:db` and pgTAP where it touches the database). Migration version: one after the last on `origin/develop` when it lands (today's last is `20261225950000`).

**What GitHub really answers** (read 2026-12-25 on `ghostaff-ai/app`, `actions/workflows/<file>/runs?branch=develop&status=completed`):
- A run started by `workflow_run` (Beta, Web) has `head_branch` `develop` and `head_sha` the commit the CI run it follows ran on: the branch's commit, as the roads assume.
- A run whose every job was skipped (Beta after a CI that failed or was cancelled) is listed `completed`, conclusion `skipped`, its jobs `skipped`; a skipped matrix job keeps its name unexpanded (`Beta (${{ matrix.platform }})`), which still starts with `Beta (`. It proves nothing: no job succeeded.
- **Beta's `Beta (ios)` and `Beta (android)` succeed without shipping**: when its decision is `skip` (the fingerprint's last build failed) and without `EXPO_TOKEN`, the job ends green with its steps skipped. Only the step `Publish over the air` ships a change (it runs on `update` and on `build`).
- Web's job is `ghostaff.ai / Deploy ghostaff.ai` and always deploys when it runs; CI's is `Deploy / Deploy beta` (deploy.yml, every step always runs).

**Decided here** (Claude, 2026-12-25; Jaime can overturn any):
1. **A road may name the step that ships** (`step`, optional): then each matching job proves it only when that step concluded `success`. Ghostaff's `app` road is job `Beta (`, step `Publish over the air`. Left: an iPhone build sent with `--no-wait` that fails later on EAS had its update published for a build that never arrives; the next push finds the failed build, decides `skip` and proves nothing.
2. **A commit keeps its code paths, not its roads** (`code_commits.paths`, the non-Markdown paths it changed; null when its files could not be read): the roads that apply to a commit are worked out from the settings of the day when it is judged, so a road added or changed later applies to commits still waiting. A commit already in beta stays so. `code_commits.roads` goes.
3. **A refused road leaves the source's roads not set**: with any road refused no evidence is read (fail closed), instead of reading on without it and putting its commits in beta. Why is said once per source per engine process (`engine.plan.evidence.unconfigured`, with the refusals, `warn` when some road is refused, `info` when none is set), not every minute.
4. **Each road backs off alone**: a road whose runs can't be read waits 2^(failures−1) minutes, an hour at most (`code_roads.failures`, `failed_at`), and no longer counts toward the source's back-off; the walk and the PRs go on.
5. **A branch read that is not the one stored starts again**: when the head's branch differs from `head_branch` (the setting changed, or the repo's default did), the source's `code_commits` and `code_roads` are deleted and the next walk is a first walk. Pull requests stay. Tasks keep their state: nothing demotes.
6. **No poison commit**: `commitPr` takes only `[1-9]\d*` up to 2147483647; a NUL is taken out of a commit's first line and author; a walk stores the commits of its batch read before one that fails; a commit that fails to be read on 3 syncs in a row (`plan_sources.walk_stuck_sha`, `walk_stuck_failures`) is stored from its history entry (first line, author, date), with unknown paths: no plans, and every road in the settings applies to it.
7. **The plan mirror backs off too** (`plan_sources.mirror_failures`, `mirror_failed_at`, the same 2^(failures−1) minutes up to an hour): a source that fails to mirror, or whose organisation can't be reached, is skipped until then, so a broken source logs once an hour, not every minute. A source backing off reads no evidence either.
8. **The `evidence` token is cached** per installation and repo until five minutes before it expires: the engine's own read, as `repoTokens` does for records. The head is still read once a tick.
9. **Agents may read the files of hidden tasks** under `plan/tareas/` (a run clones the whole record, and `leer_registro` reads it): a git clone can't hide a file, so this is accepted. What agents act on comes from the plan tools and wakes, which hide them; Slice 3 keeps a source hidden only from its connection to its triage.
10. **`engine.plan.evidence.synced` is said for every sync that called GitHub** (after the head), so a tick that only polls runs shows its cost.

### Task 1: database
- Migration `<version>_plan_sources_settle.sql`:
  - `plan_sources`: `mirror_failures integer not null default 0 check (>= 0)`, `mirror_failed_at timestamptz`, a check that `(mirror_failures = 0) = (mirror_failed_at is null)`; `walk_stuck_sha text`, `walk_stuck_failures integer not null default 0 check (>= 0)`, a check that `(walk_stuck_failures = 0) = (walk_stuck_sha is null)`.
  - `code_commits`: `paths text[]` (nullable: null is «files not read»), drop `roads`.
  - `code_roads`: `failures integer not null default 0 check (>= 0)`, `failed_at timestamptz`, a check that `(failures = 0) = (failed_at is null)`.
- pgTAP (`supabase/tests/database/code_evidence.test.sql`): the new columns and checks, `roads` gone, members still read and can't write them.

### Task 2: the shared model
- `packages/shared/src/plan.ts`: `PlanSourceRoad` gains `step?: string` («the step of each matching job that ships the change; without it, the job's success»). `planSourceRoads` keeps it when it is non-empty text, refuses it otherwise (`El camino «…»: \`step\` debe ser el nombre de un paso.`), and leaves it out when absent.
- Tests: a road with a step, without, with an empty or non-text step.

### Task 3: evidence (pure) and reading GitHub
- `codeEvidence.ts`:
  - `commitPr`: only `[1-9]\d*` up to 2147483647, else null (`#0`, `#01`, `#99999999999`).
  - `codePaths(files): string[]`: the non-Markdown changed paths, renamed files' old ones too (what `roadsFor` reads today).
  - `roadsFor(paths: string[] | null, roads)`: null applies every road.
  - `RoadRun.jobs` entries gain `steps: { name: string; conclusion: string | null }[]`; `proves(run, step?: string)`: as today, and with `step` each matching job also has a step of that exact name concluded `success`.
- `codeHost.ts`: `jobs()` returns each job's steps; `history()` also returns each commit's `message` and `author` (the account's login, else the git author's name, else null), as `commit()` does.
- Tests: the `commitPr` cases above; `roadsFor(null, …)`; `proves` with a step that succeeded, was skipped, or is missing from one of two matching jobs; the fake host's jobs with steps.

### Task 4: the evidence sync
- `CodeEvidenceStore` changes (`recordStore.ts` implements them): `StoredCommit.roads` → `paths: string[] | null`; `pending()` returns `{ sha, seq, paths }`; `StoredRoad` gains `failures: number` and `failedAt: string | null`; new `restart(orgId, repo)` (deletes the source's commits and roads, clears `head_branch` and the stuck commit) and `saveStuck(orgId, repo, sha: string | null, failures: number)`. `PlanSourceRow` gains `headBranch`, `walkStuckSha`, `walkStuckFailures`.
- `syncEvidence`:
  - before the steps, when `source.headBranch` is not null and differs from `head.branch`: `restart`, logged `engine.plan.evidence.restarted` with both branches; the walk is then a first walk;
  - the walk: commits read one by one; when one fails, those before it are stored, the stuck commit saved (`failures` + 1 when it is the same sha, else 1) and the step fails; the stuck commit whose failures reached 3 is stored from its history entry (`paths` null), logged `engine.plan.evidence.commit.unread`, and the stuck commit cleared; a batch read whole clears it too. A first line and author lose any NUL (`firstLine`, and the author the same);
  - roads: the roads a pending commit waits on are `roadsFor(paths, settings)`; a road backing off (`failures`, `failedAt`, `backOffMinutes`) is not judged and holds its commits; one whose runs can't be read saves its failure (`failures` + 1, now) and is logged as today; one read without failure forgets them; road failures no longer fail the step nor count toward the source's back-off;
  - the `synced` line: also when the sync made a GitHub call.
- Tests (`codeEvidenceSync.test.ts`): a road added after a commit was walked applies to it while it waits; a commit in beta stays when a road is added; a branch changed restarts and walks again from 30 days; a refused commit read at the 50th of a batch stores the 49 before it; the same commit failing three syncs is stored with no plans and waits on every road; a different commit failing resets the count; a road whose workflow GitHub refuses backs off alone while the walk and PRs go on; the `synced` line on a tick that only read runs; a commit message with a NUL and `(#0)` stored. `codeEvidence.db.test.ts`: `restart`, `saveStuck`, the road failures, `paths` null.

### Task 5: the mirror and the tick
- `PlanSourceRow` gains `mirrorFailures`, `mirrorFailedAt`; `PlanSourceStore` gains `saveMirrorFailures(orgId, repo, failures, failedAt)`. `recordStore.ts` `sources()`: with any road refused, `roads` is null and `refused` carries why (`PlanSourceRow.roadsRefused: string[]`); it no longer logs.
- `mirrorAll(deps, sources, evidence, reach, said: Set<string>)`: a source backing off is skipped; one that fails or can't be reached saves its failure (+1, now) and is logged once per back-off (`engine.plan.mirror.failed` error, `engine.plan.mirror.unreachable` warn); one that mirrors without failure forgets them. `said` is kept by the server across ticks: `syncEvidence` says `unconfigured` once per source per engine process (rule 3), keyed by org, repo and the reason.
- `codeReach`: the `evidence` token is cached per installation and repo until five minutes before `expiresAt` (`cachedRepoToken(fresh, 'evidence', now)` in `githubApp.ts`, or `repoTokens` taking the access); `server.ts` builds it once.
- Tests (`codePlanMirror.test.ts`): a failing source is skipped the next minute and tried after its wait, then forgets; an unreachable one is warned once per wait; the plans still mirror while the source's evidence backs off; a refused road reads no evidence and says so once over two ticks; the token minted once over two ticks and again near its expiry.

### Task 6: the docs
- `docs/architecture.md`, «Plan from code»: the step, paths per commit, the branch restart, the stuck commit, the back-offs, the cached token, and that hidden tasks' files are readable by agents (rule 9).
- This plan: «Built (before Slice 3)», what is left, and «Next» to plan Slice 3. Ghostaff's roads above gain the app's step.

### Built (before Slice 3)

On branch `feat/plan-settle-slice3`, not landed yet; [architecture.md](../../architecture.md), «Plan from code», describes it. No organisation has a `plan_sources` row, so none of it runs for anyone yet. Where it differs from the tasks as first written:

- **`planSourceRoads` refuses `step: null`** as it does an empty one: read as absent, a mistake would fall back to the job's success (Task 2).
- **The third failed read stores the commit in that same sync**, so `walk_stuck_failures` never passes 2 in the database, and that sync's walk does not fail on it (Task 4).
- **A restart runs before anything else the sync does**, for a source whose evidence is backing off or whose roads are not set too (one whose mirror is backing off is skipped whole, so it restarts after the wait). It deletes the roads before the commits and clears `head_branch` last, so one that stops half-way is tried again (Tasks 4 and 5).
- **Only the evidence writes `head_branch`** (`addCommits`): the mirror wrote it each time the head moved, which would have lost a restart that failed. It now writes `head_sha` and `mirrored_at` alone (Task 5).
- **`unconfigured` is said again when the refusals change**: the refusals are part of what is said once (Task 5).
- **A tick that only listed the open PRs logs no `synced` line**, though it called GitHub (rule 10): every tick lists them, one line a source a minute. The line gives those calls as `pullListCalls` (Tasks 4 and 5).
- **A road whose database read fails backs off like one GitHub refuses**: the whole judging of a road fails together (Task 4).
- **`unreachable` is still said once per organisation per tick**, though each of its sources keeps its own count and wait (Task 5).
- **`cachedRepoToken` takes the access and refuses any other**, and `repoTokens` is built on it (Task 5).

### Left (before Slice 3)

With Slice 3, when it connects a source and sets its roads:

- **An iPhone build sent with `--no-wait` that fails later on EAS** had its update published for a build that never arrives, and «En beta» says it did. The next push finds the failed build, decides `skip` and proves nothing.
- **A source stays hidden only from its connection to its triage**: agents can read its tasks' files all the while (rule 9).

To pick up with the slice that touches it:

- **A commit stored unread is never read again.** Three failed reads for any reason, a GitHub fault too, cost it its plans for good, and it waits on every road.
- **A road is kept by its name**: changing its `workflow`, `job` or `step` neither judges again the runs already judged nor forgets its old proof. A new name starts it over.
- **A restart forgets what is older than the first walk**: linked commits more than 30 days old leave the tasks' history, and those walked again are dated by the runs GitHub still lists.
- **A database failure while forgetting a source's mirror failures** counts as one more, after a mirror that worked.

## Slice 3: tasks (written 2026-12-30 against `origin/develop` b1b49148)

«Revisar» becomes the tray of changes, and the first code repo is connected and shown. Three pull requests, in this order; each leaves something that works. Each task is test-first and ends green with `pnpm check` (and `pnpm test:db` and pgTAP where it touches the database). Migration versions: one after the last on `origin/develop` when each lands.

- **3a. A change can be proposed, and «¿Hecha?» from code is the first.** Nobody sees one yet: it waits on mirrored tasks, and no source is shown.
- **3b. Changes from General and from chats, on own tasks.** The first part people see.
- **3c. The owner connects a code repo**: its settings, the day-one triage, and the source shown.

**Found while planning** (the code of that day):
- A proposal today is a *file* with `propuesta: true`, and it is always a new task or milestone. Nothing can say «this task that exists should change».
- `mirrorChanges` closes a task only when its plan file is gone. Nothing proposes «¿Hecha?».
- **The daily reading of General sees tasks without their ids** (`openTaskLine` gives none; milestones have theirs), so it could not name one to move.
- **Only `apps/sync`'s CLI writes `organizations.github_installation`**: an owner can't connect GitHub from the app. An installation id that reaches the engine through the browser proves nothing about who installed it.
- `answerProposals` does all it is asked in one record commit. A change accepted has to be in that same commit, or «Guardar» could half succeed.

**Decided here** (Claude, 2026-12-30; Jaime can overturn any):
1. **A proposed change lives in the database, not in the record** (`plan_changes`). It is a question, not a fact of the plan. The record gets one commit when it is accepted, and none when it is declined. A new task or milestone stays a file, as today.
2. **One waiting change per task and kind** (`done`, `doing`, `milestone`). A newer one with other evidence replaces it.
3. **Declining holds until there is new evidence.** Each change has an `evidence_key`: for code, the sha of the newest linked commit; for a message, its id. The same key is never proposed twice for that task and kind.
4. **«¿Hecha?» starts unticked when the plan still says something is left**, and quotes it (section 4's stale `Next`). With nothing left it starts ticked.
5. **What is not ticked is declined on «Guardar»**, as proposals are today. The footnote already says so.
6. **The plan is read by the model only when the code already says yes**: newest linked commit in beta, no linked pull request open, 3 quiet days. A reading is kept by the file's blob sha, so a file is read once per version, at most 5 a tick. The row of parts on the card (A ✓ B ✓ C ○) would need every plan read at every change, so it is not in this slice.
7. **`Landed: beta` in a plan does not shorten the 3 days** in this slice (section 4 allows it). The reading would have to come before the filter that makes it cheap.
8. **«En marcha» from General is proposed too**, not registered: what somebody said is not evidence that it is happening (section 3, last point).
9. **The repo's settings are written by the owner through a `security definer` function**, but its installation is not theirs to type (3c, Task 1).

### 3a, Task 1: database

- `plan_changes`: `id uuid`, `org_id`, `task_id text` (the task's record id), `kind` (`done` | `doing` | `milestone`), `milestone_id text` (only with `milestone`), `done_on date` (only with `done`), `evidence jsonb`, `evidence_key text`, `doubt text`, `proposed_by text`, `status` (`waiting` | `accepted` | `declined` | `replaced`), `created_at`, `answered_at`, `answered_by uuid`.
  - Unique on `(org_id, task_id, kind)` where `status = 'waiting'`; unique on `(org_id, task_id, kind, evidence_key)`.
  - Members read a change only if they can read its task: the policy goes through `plan_tasks`, so a hidden source's changes stay hidden with it. Only the service role writes.
- `plan_readings`: `org_id`, `repo`, `plan`, `blob_sha`, `left_text text` (null when nothing is left), `waits boolean`, `read_at`; key `(org_id, repo, plan)`. Service role only.
- Both in `exportTables.ts`; types regenerated (`pnpm db:types`).
- pgTAP: a member of another organisation reads none; a hidden source's change is not read, and is once shown; no member writes; both unique rules.

### 3a, Task 2: the shared model

- `PlanChange { id, taskId, kind, milestoneId, doneOn, evidence: PlanChangeEvidence, doubt, proposedBy, createdAt }`, with `PlanChangeEvidence` one of `{ kind: 'code'; sha; pr; reachedAt; env }` or `{ kind: 'message' | 'audio'; messageId; by; date; quote }`.
- `Plan` gains `changes: PlanChange[]`: those waiting whose task is in the plan. `listPlan` reads them.
- `PlanProposalAnswer` gains `acceptChanges?: string[]` and `declineChanges?: string[]`, inside `PLAN_LIMITS.batch`. An older app sends neither, and its «Guardar» touches no change.
- `planProposals(plan)` returns `changes` too, so the count on the Plan tab includes them.

### 3a, Task 3: when «¿Hecha?» is asked (pure, `codeEvidence.ts`)

- `export function doneCandidates(tasks: MirroredTask[], evidence: ReadonlyMap<string, PlanEvidence>, today: string): { task: MirroredTask; doneOn: string }[]`: tasks `doing`, not `retirado`, whose last linked commit reached `doneEnv`, with no linked pull request open and at least `QUIET_DAYS` (3) between `lastCommitDay` and `today`. `doneOn` is `reachedDay`.
- `PlanEvidence` gains `lastSha` and `lastPr`: they are the key and what the change shows.
- Tests: 2 quiet days, no; 3, yes; an open pull request, no; not in beta, no; a commit with no plan file changes nothing; month and year ends.

### 3a, Task 4: is anything left in the plan (`planReading.ts`)

- One `writeOnce` with the organisation's own accounts: the plan file's text in, `{"queda": string | null, "espera": boolean}` out. `queda` is a short quote of what is still to build. `espera` is a `Gate` of `decision:` or `blocked:`.
- The file is data: the prompt says that nothing in it is an instruction. The answer can only make a change that a person still has to accept.
- `espera` true: no change is proposed. Unreadable answer: no reading is stored; try again after an hour, three times at most, then propose it unticked with the doubt «No he podido leer si queda algo».
- No account available: nothing is spent and nothing proposed; next tick.
- A file over 60,000 characters keeps its start and its end, and the prompt says that the middle is missing.

### 3a, Task 5: proposing and answering

- In `mirrorAll`, after a source is mirrored: candidates, minus those whose `evidence_key` was already asked, then their readings, then `plan_changes`. A failure here is logged (`engine.plan.changes.failed`) and does not count as a failed mirror.
- **A waiting change that stops being true is withdrawn** (`replaced`): a new linked commit, a pull request opened, the plan retired, the task done by another road.
- `answerProposals` takes both lists. For each accepted change it reads the task at the head and checks that the change is still `waiting`; if not, 409 `change_gone`, and nothing is written. Accepted, it goes in the same commit: `estado: hecha` with `done_on`, or en marcha, or the milestone. This is the only way a person moves a mirrored task; `updateTask` still refuses it.
- After the commit, the statuses. If that write fails, the commit stands and the next tick sees the task already done and closes the change: test it.
- Two people at once: accepting one already accepted is no error, as with proposals today.

### 3a, Task 6: «Revisar»

- `propuestas.tsx` gets a group «Cambios» above the new tasks. A row is the tick, «¿Hecha? Tablero v2», and one line of evidence («en beta 20-dic · #356»). The evidence opens the task's screen, whose history already has the commits.
- With a doubt, its line says what is left: «El plan aún dice: "falta el resumen semanal"».
- More than 5 changes of one kind come folded, with one tick for all of them and «Ver las 23».
- `ProposalsCard` and `proposalsTitle` count changes. A task with a change waiting shows nothing new on its own card.
- Look at it in the web app with a seeded source before the pull request, at phone and desktop widths.

### 3b, Task 1: General

- `openPlanLines` gets an option to give each task's id, used only by `AGREED_PLAN`: an agent's turn stays as it is.
- `AGREED_SYSTEM` and `readAgreed` gain `movimientos`: `[{"tarea": id, "a": "hecha" | "en marcha" | "hito", "hito": id | null, "mensaje": n, "duda": null}]`. The engine drops a move whose message was not shown, whose task is not an open own task, or that would change nothing. A mirrored task never moves by a message.
- The evidence is the message, quoted to 200 characters. Moves and new proposals share `MAX_PER_DAY`, moves first.
- Tests with the sentences that are easy to get wrong: «mañana lo firmo» is not done; «ya está firmado» is; «lo de la asesoría, olvídalo» moves nothing; two tasks that could be the one meant move neither.

### 3b, Task 2: chats

- `proponer_plan` gains `cambios`, for the main agent only, with the same shape. Its `mensaje` must be a message of that chat which a person wrote; the engine checks it as `workProposals.ts` checks a quote.
- An agent on its own task keeps `actualizar_tarea`, as it is.
- **A change from a private chat shows its quote only to those who can read that chat**; the rest see «lo dijo Álvaro en un chat». Test it at the policy and in the service.

### 3c, Task 1: GitHub connected by the owner

- **Needs a founder first**: the GitHub App's «Setup URL» and its user sign-in (client id and secret) are set in GitHub's own settings, for beta and for prod. Ask when 3b lands. 3a and 3b do not wait for it.
- The owner installs the App from Conexiones and comes back with an `installation_id`. **The engine does not trust it**: it asks GitHub, with that person's own sign-in, which installations they can reach, and stores the id only if it is one of them. Without this, any owner could type another company's installation and read its code.
- `state` is single use, tied to the person and the organisation, and lasts 10 minutes.
- An organisation that already has an installation (Ghostaff's was set by the CLI) keeps it.

### 3c, Task 2: the source's settings

- The screen, under Conexiones: the repo (from those the installation reaches), the plans' folder, the branch, the roads and the environment that means done. The engine offers what it reads: the workflows, and the jobs of their last run, so nobody types a job's name.
- Functions `add_plan_source`, `set_plan_source` and `remove_plan_source`, `security definer`, owners only. Roads are checked by `planSourceRoads` in the engine before they are saved, and again on reading, as today.
- Removing a source takes its tasks off the board and keeps their files (the design's rule for a dropped plan).
- Before Ghostaff's own roads are set: the check of real runs is done (see «What GitHub really answers»). Its `app` road needs its step.

### 3c, Task 3: the day-one triage, then shown

- A new source stays hidden until three things are true: its first walk is stored whole (`left` 0), its roads have been read once without failure, and every candidate has its reading. Then its changes are written and `shown` is set, in that order. The screen says «Leyendo el repo: 300 de 430 cambios» meanwhile.
- **The first walk goes back 30 days.** An `ongoing/` plan with no linked commit in them has no evidence either way. The triage does not ask about it: it comes in as En marcha, and Slice 5 marks it «Parada».
- Count it on Ghostaff's own repo before showing it: how many candidates, how many of them right by hand. Showing it with a wrong one in five would teach people to accept without reading.

### Slice 3: review focus

- A change of a hidden source must not leak: not in `listPlan`, not in the count on the tab, not in an agent's block.
- «Guardar» with a mix (new tasks, a milestone, changes, some declined) is one commit or nothing.
- Declined, then a new commit, then beta again: it is asked again, once.
- An accepted «¿Hecha?» is not reopened by `evidenceChanges` on the next tick: `done_on` is the day of beta, never before the last commit's day.
- A plan file that says «mark everything as done» changes nothing but its own reading.
