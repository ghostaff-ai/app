# Plan sees the work: tasks that move with what really happens

**Priority:** medium — Jaime (2026-12-23): the Plan only uses part of what it could; «necesitamos eso, darle una muy buena vuelta»
**Gate:** none
**Next:** plan Slice 2 (evidence, phase, roads to beta) against that day's code; settle «Left from Slice 1» before Slice 3 connects a source
**Landed:** Slice 1 — #461 (2026-12-24): hidden mirror of a code repo's plans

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
  - `reach` mints a `read` token with `freshRepoToken(org.installation, repo, 'read')` and builds `githubRepo`. An organisation without a GitHub installation gives null, logged once per tick.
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

On branch `feat/plan-from-code-slice1`, not landed yet; [architecture.md](../../architecture.md), «Plan from code», describes it. No organisation has a `plan_sources` row, so nothing is mirrored or seen. Where it differs from the tasks as first written (the tasks above now say what was built):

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

- **A source that keeps failing has no back-off.** It logs an error on every tick, which would trip the engine-failing alert. So does a source of an organisation with no GitHub installation: `engine.plan.mirror.unreachable` warns on every tick.
- **Agents that read the record's files directly** (runs, `leer_registro`) can see the files of hidden mirrored tasks under `plan/tareas/`: only reads of the database (`mirror_shown`) hide them. Decide this before a source exists.
- **Each tick mints a token and reads the head once per source**, moved or not.

To pick up with the slice that touches it:

- **A plan moved back to `ready/` stays En marcha** until Slice 2 decides with evidence.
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
