---
name: fix-bug
description: Use when a defect is reported, a test fails for real, or a beta or prod problem is being chased in ghostaff-ai/app. RED/GREEN — the failing test first, in the right harness here (vitest per workspace, jest + Testing Library in apps/mobile, pgTAP in supabase/tests/database, Maestro in .maestro/flows/ci), then the fix at the layer the cause lives in, then a `fix(scope)` commit landed with `pnpm pr:land`. Not for new features, refactors or "while I'm here" cleanups.
---

# Fix a bug

Red, then green. The test that reproduces the bug is written **before** the fix and lands in the same PR: it is the
proof, and what stops the bug coming back.

## 1. Reproduce

Pin down the entry point (screen, service function, database function, engine route, runner job), the inputs (which
organisation, which person and role), expected against actual, and where (local, beta, prod). If you can't reproduce
it, don't code: ask, or read the logs (`bash scripts/db-admin.sh beta GET …` reads the database; the engine logs are in
Cloud Logging, with a named configuration per `scripts/env.sh`). Works locally and fails on the beta is usually config
or data, not code.

## 2. RED: the failing test first

Use the harness that already exists. **The smallest scope that can show the bug**: vitest and jest run in seconds,
Maestro takes the slow `End-to-end (Android)` lane.

| Bug in | Test goes in | Harness | Run |
|---|---|---|---|
| A shared model, record format or service | `packages/shared/test/<name>.test.ts` | vitest | `pnpm shared:test` |
| The engine (routes, stores, tools) | `apps/engine/test/<name>.test.ts`; a store over Supabase in `<name>.db.test.ts` | vitest; `*.db.test.ts` against the local Postgres | `pnpm engine:test`; the db test with `SUPABASE_TEST_URL` and `SUPABASE_TEST_SERVICE_KEY` set (its header says how) |
| The runner or sync | `apps/runner/test/`, `apps/sync/test/` | vitest | `pnpm runner:test`, `pnpm sync:test` |
| A screen, component or hook | `apps/mobile/__tests__/<Name>.test.tsx` | jest-expo + `@testing-library/react-native` | `pnpm app:test` |
| Who may see or change a row; a `security definer` function | `supabase/tests/database/<table>.test.sql` | pgTAP, with another organisation's member | `pnpm db:start && pnpm db:test` |
| A whole flow (sign in → screens → the broken action) | `.maestro/flows/ci/<flow>.yaml` (extend the flow it belongs to) | Maestro on the Android emulator | `pnpm e2e` |

Name the test after the symptom, so it is found by it (`'keeps the draft when the send fails'`). **Run it and watch
it fail.** A test that passes before the fix is the wrong test.

There is no screenshot tooling: a visual bug is an assertion on the rendered tree (`getByText`, `queryByText(...)
toBeNull()`), or a Maestro flow when it only shows across screens. A pure layout bug neither can show is written up as
a manual repro in the PR body, and said so.

## 3. Fix where the cause is

| Cause | Layer | Rules |
|---|---|---|
| Wrong shape, a missing filter, a silent fallback in what the app reads or writes | `packages/shared/src/services/` | the `touch-data` skill |
| Someone can see or change what isn't theirs, or can't what is | a new migration with the `security definer` function or policy, and its pgTAP test | `touch-data`, rule 2 |
| An agent's tool, a route, a store, a tick | `apps/engine/src/` | rule 3, rule 6 for a setting |
| An agent run: the container, its settings, its job | `apps/runner/` | [docs/architecture.md](../../../docs/architecture.md) |
| Works locally, fails on the beta | config or data first: Secret Manager, Supabase auth config, the applied migrations | `scripts/env.sh`, `scripts/db-admin.sh` |

Fix the layer the cause lives in, not the one the symptom shows in. The rules bug fixes break most:

- **No silent fallback.** Don't catch the failure and return a default; surface it.
- **Screens never talk to the database** (rule 1). Don't reach Supabase from a screen to get round the bug.
- **No compatibility shim** unless asked. Existing data that is now invalid gets a migration, named in the PR.
- **A backend fix keeps the installed app working** (AGENTS.md, «Breaking changes»), or carries `Breaking-Client:`.

## 4. GREEN

The new test passes, and so does `pnpm check` (and `pnpm db:test` for a migration). Walk the repro from step 1 again:
for a screen, in the dev build; for the engine, against `pnpm engine:dev`. Then review your own diff (AGENTS.md,
«Before you push»).

## 5. Land it

- Branch `fix/<slug>` in its own worktree off `origin/develop` (AGENTS.md, «Branches»).
- Commit `fix(<scope>): <the symptom, fixed>`; the body says the cause in one sentence and how to reproduce it.
- The test and the fix in one PR, so the diff shows a test that fails without the change.
- `pnpm pr:land`, until it exits `0`.
- A bug that reached people, or cost real time, also gets `docs/incidents/<date>-<slug>.md`.

## Don't

- Ship a fix without a test, or write the test after the fix (it will already pass).
- Skip or delete a red test to get green.
- Add a try/catch to make the error go away.
- Bundle a refactor into the fix. Open another PR, or write it in a plan.
