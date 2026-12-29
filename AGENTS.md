# AGENTS.md

The guide for anyone (human or AI) working in this repo. Short and load-bearing. When this file disagrees with the code, fix one of them in the same change.

## What this project is

Ghostaff gives a small company or organisation a team of AI agents, grouped into departments (Dirección, Finanzas, Marketing to start), that keeps its shared record, runs its routine work and brings people only the decisions that are theirs to take.

This repo is the product code: the app (iPhone, Android and web from one codebase) and its backend. The first slice is being built: sign in, pick an organisation, a decision inbox fed by Órdago's `por-decidir/` ([the plan](docs/plans/ongoing/build-first-version.md)).

**Ghostaff uses Ghostaff** (Álvaro, 2026-11-12). Ghostaff is the platform, and also one of the organisations on it, with its own record and agents: its bookkeeping, its mail, and the agents that build it. Every agent working for Ghostaff runs through the platform as organisation Ghostaff, with no back door a customer wouldn't have. When one of them needs something the platform lacks, build it into the platform rather than around it, or write it down as a product gap. That is how we learn, as users, what to build next ([decision 14](https://github.com/ordago-app/business/blob/main/docs/plans/ideas/ghostaff-producto.md#ghostaff-usa-ghostaff)).

**The product decisions live outside this repo**, in the private Órdago business repo: [`ghostaff-producto.md`](https://github.com/ordago-app/business/blob/main/docs/plans/ideas/ghostaff-producto.md) (what we build and why) and [`ghostaff.md`](https://github.com/ordago-app/business/blob/main/docs/plans/ideas/ghostaff.md) (the company). Until Ghostaff is a company of its own, that stays the source of truth for the *why*; this repo holds the *how*. Read it before planning anything here.

**Álvaro and Jaime each decide on their own what gets built here and when** (Álvaro, 2026-11-22; it replaces «decide together» of 2026-11-21). Either founder's word is enough: what one of them asks for gets built, and an agent never waits for, asks about or notes the other's agreement. They talk to each other directly. Building waits for no one's review: a UI-only change is pushed straight to `develop` after its local gates, and anything else lands with `pnpm pr:land`, which merges the PR when its checks are green (Branches).

## Repo health

- **Each change leaves the repo cheaper to change.** Delete rather than deprecate, merge duplicates, fix the docs it made stale.
- **Known debt you can't fix now goes in a plan** (`docs/plans/ideas/`), never a `// TODO` or only a PR message: those are never read again.
- **Explicit errors over silent fallbacks.** Don't catch a failure and return a default; surface it where it happened.
- **Names over comments; dead code is deleted**, not commented out. Git keeps it.
- **Conventional Commits** (`feat(scope): …`, `fix(scope): …`); commitlint enforces it on every commit (`.husky/commit-msg`).

## Sibling repos

Checked out side by side under `~/githubs/ghostaff-ai/`:

```bash
git clone --recurse-submodules git@github.com:ghostaff-ai/app.git ~/githubs/ghostaff-ai/app
```

- `ghostaff-ai/agents` is today's agent engine (Claude Code on Cloud Run Jobs), moved here from `ordago-app` on 2026-11-15 with Jaime's OK. It still runs Órdago's agents (`proyectos/ordago/`) unchanged; whether this repo's engine replaces it or grows from it is still to decide, by either founder. Read it, don't copy from it blindly. Clone it beside this one: `git clone git@github.com:ghostaff-ai/agents.git ~/githubs/ghostaff-ai/agents`.
- `cultuvilla/app` is the reference for an Expo app with the store release pipeline already working. Reuse its patterns.
- **Apple and Expo access:** the iOS app is on Álvaro's Apple team `8HWS4483VD`, where Jaime is Admin with his own Apple ID; each founder signs into Apple and Expo as himself and makes his own API key, never a copied `.p8`. Who holds what: `ordago-app/ordago-apps/docs/ops/apple-developer-access.md`.

Start a session in the repo the work belongs to, never in the parent folder.

## Layout

```
apps/mobile/       the app: Expo + expo-router + NativeWind, iPhone, Android and web
apps/sync/         record → database job (run by hand today, Cloud Run Jobs later)
apps/engine/       the engine's HTTP service on Cloud Run: an organisation's AI keys, Claude subscription (through the unmodified Claude Code) and connected accounts (Google, the makers' MCP servers) into the vault, agents answering in the team chat with their tools
apps/runner/       our agent runner: the unmodified Claude Code in a container, one Cloud Run job execution per agent run, started by the engine
packages/shared/   models, the record's file formats (por-decidir/), the data services
packages/harness/  our own harness's AI makers (Anthropic, OpenAI) behind one interface; the chat's loop is in apps/engine/src/harness
supabase/          migrations, row-level-security tests (pgTAP), local config
```

Commands from the repo root: `pnpm check` (typecheck + unit tests), `pnpm pr:land` (land the current branch: Branches), `pnpm engine:dev` (the engine locally), `bash scripts/deploy-engine.sh beta|prod` (the engine to Cloud Run), `bash scripts/deploy-runner.sh beta|prod` (the runner's job; both run by CI on merge, [environments.md](docs/plans/ongoing/environments.md)), `bash scripts/setup-env.sh beta|prod` (a project's one-time setup), `bash scripts/setup-record-store.sh beta|prod` (its record store, [record-store.md](docs/plans/ongoing/record-store.md)), `ALERT_EMAIL=<address> bash scripts/setup-alerts.sh beta|prod` (emails a founder when its engine fails; once the engine is deployed and ticking), `bash scripts/setup-emulators.sh beta` and `bash scripts/build-emulator-image.sh beta` (the agents' Android emulators: their project, and the image to rebuild after changing `scripts/emulator-image/`), `pnpm db:start` / `pnpm db:test`
(Postgres and the policy tests; the emulator and the local Supabase are one per machine, so `pnpm db:reset`, `pnpm db:stop` and `pnpm e2e` take a machine-wide lock, `scripts/lib/stack-lock.sh`, and wait for another worktree's run instead of wiping it), `pnpm test:db` (the engine's stores, `apps/engine/test/*.db.test.ts`, against that local Supabase; CI's database lane runs both), `bash scripts/db-admin.sh beta|prod GET|POST|PATCH|DELETE <path>` (an environment's database and accounts as
administrator, through Supabase's APIs with the service-role key from Secret Manager: read freely, change only on a founder's word), `pnpm e2e:covered-chat` (in a real browser, that a covered chat keeps few rows drawn: after touching the chat's list or `@legendapp/list`; not in CI), `pnpm app:start` / `pnpm app:web` (Metro on the first free port of 8083, 8093 … 8173, from
`scripts/metro-port.sh`; never a bare `expo start`). Setup is in the [README](README.md#setup).

## We build our own harness

**Ghostaff's agents run on a harness of our own, with any AI maker behind it** (Álvaro, 2026-12-16; [own-harness](docs/decisions/own-harness.md)). A harness is the loop between the model and its tools. It replaces «Claude only for now». What exists and what comes next is in [the plan](docs/plans/ongoing/own-harness.md): chat first, then long jobs.

- **Don't embed or propose another vendor's harness** (Hermes, Codex, an agent framework). They are a yardstick and something to read, never a dependency.
- **Claude Code stays for Claude subscriptions**, unmodified, the only way Anthropic's terms leave for them, and for every long job until our harness does as well on the same real jobs.
- **Design nothing that works only with Claude.** Memory, how-tos, permissions, approvals and transcripts live in the engine, the database and the record, never in a harness or a maker's adapter.

## Rules for the code

1. **Screens never talk to the database.** All data goes through `@ghostaff/shared/services`; sign-in goes
   through `apps/mobile/lib/auth/AuthContext.tsx`, the only file that calls `supabase.auth`. Same rule as
   cultuvilla/app's service layer.
2. **Every table with an organisation's data has `org_id`, row-level security on, and a pgTAP test** in
   `supabase/tests/database/` proving another organisation's member cannot see or change it. The app writes
   only through `security definer` functions that check the caller (`answer_decision`, `create_organization`, `accept_invitation`, …), never a table.
3. **The service-role key never reaches the app.** Only `apps/sync` and `apps/engine` use it, from its
   environment. The app's anon key is public by design.
4. **The record's file formats are ported, not reinvented.** `packages/shared/src/record/` reads and writes
   Órdago's `por-decidir/` format exactly as the Órdago panel does; a change to the format starts there, in
   `ordago-app/business/por-decidir/README.md`.
5. Code and comments in English; everything a person sees in the app in Spanish.
6. **No setting ships unless the main agent can change it too** (Álvaro, 2026-11-23). Each setting is defined once, in
   `packages/shared/src/services/settings.ts`. The screen and Secretaría's tool both call the same service function, and
   a change runs only after an owner approves it, as that owner. A new database function is classified there: the agent
   may propose it, or `never`, with the reason, or `draft` when it only writes a draft that changes nothing live until a
   person starts it (`update_agent_draft`, which the main agent writes without an approval). A function left unclassified fails `apps/engine/test/settings.test.ts`.
   The hard limits, and why, are in [agent-settings.md](docs/decisions/agent-settings.md).
7. **Test at the boundary, against the real thing.** A store over Supabase gets a `*.db.test.ts` against the local
   Postgres (`pnpm db:start`); a fake is allowed only where it is held to the same conditions as the real one. A red
   test is fixed, never skipped. The `fix-bug` skill says which harness a bug's test goes in; `touch-data` covers a
   service or database function.
8. **The engine logs only through `apps/engine/src/log.ts`, the runner only through `apps/runner/src/log.ts`**: `log.info/warn/error('engine.<domain>.<action>.<outcome>', attrs)` (`runner.…` in the runner), one JSON line with a `severity`, a thrown value under `error` and redacted there, never by hand (`nameOnly(e)` where even a redacted message could quote a secret). Both are `createLog` from `packages/shared/src/log.ts`; the runner's adds the run's id to every line and blanks every secret the run holds by value. Each app's `test/log.test.ts` fails on any `console.` elsewhere in its `src`.

## Branches

- `develop` is the default branch and where work lands. `main` is what is released. How a change reaches `develop` depends on what its diff touches; classify it from the diff, never ask:
  - **Direct**: only Markdown (plans, `docs/**`, this file). Commit and push straight to `develop`.
  - **Visual**: only app UI files, plus any Direct paths. That is the screens (`apps/mobile/app/**`), the components (`apps/mobile/components/**`), the theme (`apps/mobile/lib/palette.ts`, `apps/mobile/lib/theme.ts`, `apps/mobile/tailwind.config.ts`, `apps/mobile/global.css`), their tests (`apps/mobile/__tests__/**`, `apps/mobile/test/**`) and the Maestro flows of those screens (`.maestro/flows/**`). **Commit and push straight to `develop`, at any size: no PR, no `pr:land`** (Álvaro, 2026-12-13: «if they are UI changes they can go directly to develop after local test, that is for all apps normally»). First run the local gates on the committed state: `pnpm app:typecheck` and `pnpm app:test`, plus `pnpm e2e` when the change touches a screen on a flow in `.maestro/flows/ci/`. Still work in a worktree (below), then `git push origin HEAD:develop`; Álvaro sees it on the beta app once `develop`'s CI passes. A red gate you push reddens `develop` and stops the beta for everyone: run them first, every time.
  - **Pull request**: everything else, landed with `pnpm pr:land` (below). **Never Visual for anything only CI verifies, at any size:** `packages/**` (services, models, the record formats, the harness), the rest of `apps/mobile/lib/**` (auth, `supabase.ts`, push, data hooks), `apps/engine`, `apps/runner`, `apps/sync`, `supabase/**` (migrations, row-level security), native code and config (`apps/mobile/{android,modules,plugins,targets}`, `app.config.ts`, `fingerprint.config.js`, `eas.json`, `apps/mobile/assets/**`), any `package.json` or the lockfile, `.github/**` and `scripts/**`. A diff that reaches into any of them is no longer Visual and takes a PR, even at one line.
- **The main checkout (`~/githubs/ghostaff-ai/app`) stays on `develop`, pulled** (Álvaro, 2026-11-17). Every session works on its own branch in its own worktree and never switches the main checkout's branch: Metro serves whatever branch that folder is on, and Álvaro runs it from there. Keep branches short-lived: a draft that lives for hours hides its work and everyone else's from what he sees.

  ```bash
  git worktree add .claude/worktrees/<name> -b <branch> origin/develop && git -C .claude/worktrees/<name> submodule update --init
  ```

  git doesn't populate submodules in a new worktree, and without `.agents/_shared` `pnpm pr:land` fails with `MODULE_NOT_FOUND`. To reap a landed worktree, use what `pr:land` prints (`rm -rf`, `git worktree prune`, `git branch -d`): `git worktree remove` refuses on a repo with submodules, and `--force` would discard uncommitted work without saying so.

### Landing a pull request: `pnpm pr:land`

**`pnpm pr:land` is the only way a pull request merges** (Direct and Visual changes take no pull request) (Jaime, 2026-11-22; it replaces the `automerge` label and its workflow). Run it from the branch's worktree once the work is committed: it pushes, opens the PR, waits for CI, handles a moving `develop` and merges. It is a resumable loop, not a merge command, so run it, act on its exit code and run it again until it exits `0`. Kill it anywhere and re-run it; it resumes from what it observes.

| Exit | Means | Do |
|---|---|---|
| `0` | Merged; the remote branch is gone. | Reap the worktree with the command it prints. |
| `10` | CI is red, or the merge result with today's `develop` fails `scripts/land-integration-check.sh`. | Read the log (an infrastructure failure isn't a regression), fix, commit, re-run. |
| `20` | A review requested changes. No reviewer is wired here today, so it shouldn't happen. | Fix the cause, re-run. |
| `30` | A human is needed: a draft or closed PR, CI never settled within its timeout, or the integration check couldn't run (a missing tool, not the PR's fault). | Read the reason it prints. Fix the machine or the PR state, or hand it to Álvaro or Jaime. |
| `40` | Preflight failed: a dirty tree, a protected branch, nothing to land, or a PR that **conflicts** with `develop` (which dispatches no CI at all). | Commit or clean, or rebase onto `origin/develop`, resolve, `git push --force-with-lease`, re-run. |

- **Never `gh pr merge` by hand**, nor `gh pr merge --auto`. A manual merge skips the guards `pr:land` carries: the required lanes (a skipped end-to-end lane is a failure, not an absence), the vacuous-green check and the staleness rule. Without required checks (a paid plan on a private repo), `--auto` merges at once, before the end-to-end tests (2026-11-21).
- **Land your own pull request as soon as its checks are green** (Álvaro, 2026-11-17). **The bar is green CI, with no review** (Jaime, 2026-11-22): the three lanes of `ci.yml` (`Typecheck and unit tests`, `Row-level security (pgTAP)`, `End-to-end (Android)`) must pass on the PR's latest commit. That is weaker than a review and accepted on purpose. Don't wait for anyone to test on the phone first: a problem found later gets its own fix PR. Stacked PRs land in order, the base first.
- **Don't rebase to stay fresh; `pr:land` owns staleness.** It rebases by itself when `develop` changed a file your PR changes, or moved a root manifest or a migration (`rebaseRadius`). When only `packages/shared/` moved under your PR, or your PR changes a root manifest, it runs `scripts/land-integration-check.sh` (install, typecheck, unit tests) on the merge result locally instead of re-running CI.
- **A new migration takes a version later than `develop`'s newest**, or `supabase db push` refuses it on deploy. `scripts/check-migration-order.sh` enforces it in CI's «Typecheck and unit tests» and in `pr:land`'s integration check, and names the next free version to rename to. When `develop` took your number first, `git fetch` and `bash scripts/check-migration-order.sh origin/develop HEAD --fix` rename your migration and commit it; push and land again.
- **A migration lands with its types:** `pnpm db:reset && pnpm db:types` writes `packages/shared/src/database.types.ts`; CI's database lane fails if it is behind. The services take a `Db` and read rows with `rowsAs`/`rowAs` (`packages/shared/src/db.ts`), never `.returns<T>()` or `.maybeSingle<T>()`, which hide a column that is gone.
- **A PR made only of Markdown waits for a CI run that never starts** (`ci.yml` ignores `**/*.md` and `docs/**`) until `pr:land` exits `30`. Commit those straight to `develop` instead. This goes away when `.agents/_shared` is bumped past [agent-skills#20](https://github.com/ghostaff-ai/agent-skills/pull/20) and the `ci.yml` gate in `.agents/land.config.json` gets `"pathsIgnore": ["**/*.md", "docs/"]`.
- **`pr:land` is shared code; this repo's values are data.** `scripts/pr-land.js` is a symlink into the `.agents/_shared` submodule ([ghostaff-ai/agent-skills](https://github.com/ghostaff-ai/agent-skills), also used by Órdago and Cultuvilla). Fix the procedure upstream there, through a PR Álvaro reviews, then bump the submodule here in a PR of its own. Everything specific to this repo goes in `.agents/land.config.json` (base branch, the CI gate mirroring `ci.yml`, the blast and rebase radii, the integration check). When `ci.yml`'s jobs or filters change, change that file in the same PR. The `landing-prs` skill has the details.
- **What Álvaro looks at is the beta app on his phone, not Metro.** Every push to `develop` reaches it on its own once CI passes, end-to-end tests included: GitHub publishes the change over the air, or starts a new beta build when the native side changed (`.github/workflows/beta.yml`).
- **A main flow has an end-to-end test** in `.maestro/flows/ci/` (Maestro on an Android emulator, a release build against the local Supabase; [.maestro/README.md](.maestro/README.md)). A screen that changes one updates its flow in the same change; run `pnpm e2e` before pushing it or opening its PR. Metro and the dev build are for agents while they build.

### Breaking changes between the app and the backend

Migrations, the engine and the runner deploy on merge; the apps people have installed don't update with them. A JS
change reaches them over the air, but a native change waits for a new build, and an over-the-air update reaches only
builds with the same fingerprint runtime (`apps/mobile/fingerprint.config.js`). So a backend change keeps the previous
app working:

- **An app that is too old says so** ([forced-updates.md](docs/decisions/forced-updates.md)): updates over the air apply
  themselves, and a native build that gets none is covered by «Hay una versión nueva». A native change asks everyone to install.
- **Add before you remove.** A new column, function or route comes first; the old one goes only once no supported build uses it.
- **A database function keeps its old signature** until no supported build calls it; add the new one beside it.
- **Readers are tolerant**: an unknown field or enum value is ignored or shown neutrally, never a crash.

A change that can't keep the previous app working says so in its commit, with a `Breaking-Client: <why>` trailer, and
needs a founder's yes before it lands.

### Before you push: review your own diff

No reviewer is wired here, so your own review is the only one. Read the whole diff (`git diff origin/develop...`) with
fresh eyes, or hand it to a fresh-context subagent with this list. These are the classes Órdago's reviewer raised most:

1. **A test that fails on revert** for each new branch, endpoint, function and store method. Assert what was stored
   (the row, the payload sent), never only that a mock was called.
2. **Edge cases**: null and empty input, limits and boundaries, keys built from strings that can collide.
3. **Races**: an awaited callback checks it is still current (same organisation, same screen) before it sets state. A
   read-then-write happens in one statement or one database function, never two round trips.
4. **Swallowed errors**: a catch on the only path that would repair something rethrows or records it. Retries are idempotent.
5. **Trust boundary**: a new rule in the engine or a service has its row-level security or `security definer` check in
   the database, and a pgTAP test that another organisation's member is refused.
6. **Docs**: plans, comments, `docs/` and this file that the diff made untrue are fixed in it.
7. **Your own fix**: after fixing one finding, re-check the fix against the same class.

## Architecture

[docs/architecture.md](docs/architecture.md) is the high-level design: the parts and where each runs, the three agent runners, how organisations are kept apart, and which identity reaches what. Read it before designing anything that touches the engine, the runner, a connector or a customer's systems, and update it in the same change when that changes.

## Plans

Design work lives in [docs/plans/](docs/plans/) by stage (`ideas/` → `ready/` → `ongoing/`), with the agent-plans v2 header (`Priority`, `Gate`, `Next`). Durable rationale for shipped work goes to [docs/decisions/](docs/decisions/). See the `managing-plans-lifecycle` skill.
Each decision opens with a `**Summary:**` / `**Binds:**` / `**Recheck:**` block; `docs/decisions/_index.md` is generated by `node ~/githubs/agent-skills/scripts/decisions-index.js` (never hand-edited) and is read before proposing anything in an area.

A production incident or a notable bug gets `docs/incidents/<date>-<slug>.md`: what happened, its scope, how it was
recovered, and a link to the fix. What Órdago taught us is in [docs/harvest/ordago.md](docs/harvest/ordago.md).

## Approval

What an agent starts without asking (Álvaro, 2026-12-22: the rule Órdago has).

- **Approved:** a plan in `docs/plans/ready/` or `docs/plans/ongoing/`, for what it states.
- **Pre-approved, no plan needed:** fixing a defect whose correct behaviour is not in dispute; refactors that change
  nothing a person can observe; tests and CI health; internal tooling and logging; docs that contradict the code.
- **Needs a founder's yes:** anything a person would see or do differently, and any choice of style in the app
  (layout, colour, wording, motion): that is where agents err most (Álvaro, 2026-12-22). Also anything that adds running
  cost, a new outside service or account, production, access rights and secrets. **Unsure: it needs a yes.**
- **Closing a plan that waits for a founder's check on the beta:** an agent that ran the check, and says how, may retire
  it. Not when the check is about an iPhone, sound, or how something looks or feels: those stay a founder's.

## Invariants (from the product plan)

1. **Every organisation is separate.** Its record, operational data, documents and keys never mix with another's.
2. **Data stays in the EU**, on storage we own, with a live copy the customer can switch on (their Drive or GitHub) and a full export at any time.
3. **Keys live in a vault**, apart from everything else. No secret is ever committed or pasted into a conversation.
4. **The agents work on files with history** (the record is git); the app reads the database, not the files.
5. **Made for people who aren't technical, open to those who are** (Álvaro, 2026-12-14). What a person can do in the app, they can also do from their own tools, such as Claude Code, as themselves and with the same permissions and approvals. Not built yet ([use-from-your-own-tools.md](docs/plans/ongoing/use-from-your-own-tools.md)); until it is, build each connector and tool so that a second door could serve it: the rules live in the engine and the database, never only in a screen.

## UI and UX

<!-- base:ui -->
Minimal by default: every screen asks as little of the person's attention as it can. The
repo's own design system, tokens and brand kit win wherever they differ from this.

- **One main action per screen.** Everything else on it is visibly quieter.
- **Show what most people need; fold the rest.** Advanced options, long lists and rare
  settings sit behind a "more", a details row or a second screen. Never fold what people
  use on every visit.
- **Fewer choices, good defaults.** Preselect the likely option. Keep the visible choices to
  about five to seven; past that, group, search or fold.
- **Remove before adding.** A new element earns its place; merging or deleting an existing
  one comes first.
- **Reuse what the app already has**: its components, tokens, spacing and patterns, no
  one-off styles. A new screen works the way the others do.
- **Hierarchy from spacing and type size, not boxes, borders and colour.** One accent
  colour, two or three text sizes per screen.
- **Plain words.** Buttons are verbs ("Save", "Send invite"). No jargon or internal names.
  An empty screen says what to do next.
- **Every state is designed**: loading, empty, error and success. An error says what
  happened and how to fix it, next to where it happened.
- **Accessibility is the floor.** Readable contrast, a visible focus, labels on icon-only
  buttons, tap targets of at least 44 px, everything reachable by keyboard on the web, and
  motion that respects the reduced-motion setting.
- **It feels instant** (Álvaro, 2026-12-21). What a person does shows on screen the moment they do it: their
  message in the chat marked as being sent, a pin, a switch, an answer. The server catches up behind it; if it
  refuses, the screen goes back, says why next to it and gives back what was typed. Wait with a spinner only where
  the outcome can't be guessed (a payment, a sign-in, a validation the server owns) or can't be undone. What is
  still waits, and why, is in [feels-instant.md](docs/plans/ideas/feels-instant.md).
- **Motion only explains a change** (where something came from or went), and stays short.
- **Review web UI against Vercel's Web Interface Guidelines** before calling it done: read
  `https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md`
  and check the changed files against it. Native screens take the rules that apply.
- **A public landing page may be bolder.** There the `frontend-design` skill sets the look;
  the product's own screens stay minimal.
<!-- /base:ui -->

## Enhance

Data for the `enhance-repo` skill.

- **Source:** `apps/mobile/{app,components,lib}`, `apps/engine/src`, `apps/runner/src`, `apps/sync/src`, `packages/{shared,harness}/src`, `supabase/migrations`.
- **Tests:** `packages/{shared,harness}/test`, `apps/{engine,runner,sync}/test` (vitest; `*.db.test.ts` against the local Postgres), `apps/mobile/__tests__` (jest + Testing Library), `supabase/tests/database` (pgTAP), `.maestro/flows/ci` (Maestro).
- **Commands:** `pnpm check`, `pnpm db:start && pnpm db:test`, `pnpm e2e`, `pnpm pr:land`.
- **Invariants:** this file's «Invariants» and «Rules for the code», and [docs/architecture.md](docs/architecture.md).
- **Never propose** a back door around the platform for Ghostaff's own agents («Ghostaff uses Ghostaff»), or a setting the main agent can't change (rule 6).
- **Gates:** `supabase/migrations/**` follows «Breaking changes between the app and the backend».

## Lessons our decisions paid for

<!-- base:principles -->
Lessons several repos paid for, each recorded as a decision there. They hold in any repo:

- **A rule holds only if something fails when it is broken.** When a decision or an incident gives a rule, add the test, lint or check that makes breaking it fail; prose alone drifts.
- **Guards fail closed.** A check that cannot find its input, a health probe that errors, an approval that times out: each answers "no", never "skipped" or "fine". A checker that says clean while the problem stands is worse than a noisy one.
- **One source per fact.** When two copies must exist (a mirrored list, a rule in code and in a config), a test compares them; separate tests for each copy let them drift.
- **Observe, don't infer.** Read state from the system that holds it, and say when. A green suite against a stub proves the stub; a real dependency gets a check against the real thing.
- **Non-production never reaches a real person.** Mail, push and messages from dev or beta are blocked by a check keyed on something environments never share.
- **Identifiers are permanent.** An id, slug or link once assigned, printed or shared is never reused or moved; when unsure whether two records are one, keep two.
- **Loops that spend need a stop and a pulse.** A background or paid loop stops itself after unproductive rounds, and shows it is alive; a silent crash looks like a quiet idle.
- **Amend the rule, not the margin.** When a decision changes, rewrite its rule; a note on top is what the next reader skips.
<!-- /base:principles -->
