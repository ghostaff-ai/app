# Database types generated from the schema

**Priority:** medium — 44 hand-written `.returns<T>()` casts trust that a row looks like its type
**Gate:** none
**Next:** the rest of the engine and `apps/sync` move from `SupabaseClient` and `.returns<T>()` to `Db` and `rowsAs`/`rowAs`, a few files at a time (left: see «Found moving the engine»); the guard (`apps/engine/test/dbCasts.test.ts`) already holds every engine file that takes a `Db`. The types, the check in CI and `packages/shared` are done (2026-12-30), and thirty-one engine files, `recordStore.ts` among them (2026-12-30 to 2027-01-02, agent desarrollo)

## Goal

A column renamed or dropped in a migration fails typecheck in every service that reads it.

## Source

Órdago: `docs/decisions/firestore-typed-converters.md`, `scripts/check-converter-strictness.js` (`8627ed9c2`, `5a360e766 feat(backfills): gate-side hardening — … converter-gate`).

## Gap

No generated types: rows are cast with `.returns<T>()`, 24 times in `packages/shared/src/services/index.ts`, 10 in
`apps/engine/src/recordStore.ts`, the rest in the engine and `apps/sync/src/cli.ts` (44 in all).

## Shape

Pattern, ported. Generate into `packages/shared`; `createClient<Database>` in the app, engine and sync; move the
services off the casts one domain at a time. The `Row-level security (pgTAP)` lane, which already starts the
database, regenerates and fails on a diff (drift check), so a migration lands with its types.

**Found building it (2026-12-30):** a typed client is not enough. `.returns<T>()`, `.overrideTypes<T>()` and
`.maybeSingle<T>()` replace the result type, supabase-js's own «no such column» with it, so a renamed column would still
pass. `rowsAs<T>()` and `rowAs<T>()` (`packages/shared/src/db.ts`) compare the row with T column by column instead. What
they can't check: what is inside a json column, whether that column may be null, and which few texts a column holds.

**Found moving the engine (2026-12-30):** where a cast only restated the row the query reads, dropping it is the
whole change: the typed client already gives that row, from the schema. `rowAs`/`rowsAs` are for rows of a narrower
type (a json column's shape, the few texts a column holds) and for what a function returns. Moved: `autonomy.ts`,
`bossWakes.ts`, `claudeLimits.ts`, `covers.ts`, `episodeComments.ts`, `leads.ts`, `lessons.ts`, `messageReports.ts`,
`photo.ts`, `wordsExpire.ts`, `workProposals.ts`. Left for later: `cardMedia.ts` (its select is built at run time, so
nothing is inferred) and `cloudAccounts.ts` (one query over either of two tables). `brokers.ts` stops at its upsert into
`connections`: the generator makes `for_agents` required on insert, though a trigger fills it
(`20261216100000_ai_account_for_agents.sql`).

**Moved on 2026-12-31:** `db.ts` lists the columns a trigger fills (`FilledByTrigger`, today only
`connections.for_agents`), which are optional on insert; the other required columns stay required
(`packages/shared/test/db.test.ts`). With it, `accounts.ts`, `banks.ts`, `brokers.ts`, `connections.ts`,
`decisionAsks.ts`, `googleResources.ts` and `orgSecrets.ts` moved. What is left is every engine file that still imports
`SupabaseClient` (`grep -rl SupabaseClient apps/engine/src`). Then `apps/sync`.

**Moved on 2027-01-01 (agent desarrollo):** `recordStore.ts`, the largest (28 casts, and four `as` over what a
function returns). Its `allRows` pager now gives the rows the query reads, not a T it is told, so a page read as
another type goes through `rowsAs` too. Where a filter the types can't follow (an embedded table's `not null`, a row of
one repo) and a check constraint, or every function that writes the column, promise it isn't null, the code now says
so and skips the row that breaks it instead of passing a null on (trays, collections, a repo's mirrored tasks, a
decision's answer time).

**Moved on 2027-01-01, later (agent desarrollo):** `channels/store.ts`, `emulators.ts`, `mailboxes.ts`,
`myInvestorTools.ts` and `ownTools.ts`. The typed client found one thing the casts hid: the mail and MyInvestor stores
passed a membership's `role` on as whatever text the column held; it now goes through `rowAs` as `owner` or `member`,
as `orgSecrets.ts` already did.

**Moved on 2027-01-02 (agent desarrollo):** `teamReview.ts` (23 `as` over its rows), `notify.ts` and
`guidedAccounts.ts`. Two rows the types read wider than the casts said: a guided row's `agent_id` (never null, by
`connections_guided_check`; the row is skipped if it were) and the `daily_push_candidates` news columns: `news_agent`
and `news_agent_id` are null unless exactly one agent has news, though the generated types make them non-null, and an
older database returns none of the three (read as `unknown`, as the code already checked them). PostgREST's
`.not(col, 'is', null)` already narrows the column, so those reads needed nothing.

**Moved on 2027-01-02, later (agent desarrollo):** `guides.ts`, `usageExport.ts`, `episodes.ts` and `runOutbox.ts`.
A guide's `status` and its membership's `role` go through `rowAs` as the few texts they hold; what `usage_day` and
`publish_episode` return (json) goes through `rowAs` too, and an empty answer from either now fails where it happens
instead of later. `usage_first_day` is `min()` over the organisations, so null on an empty database though the
generator says a date that never is: the code keeps its `?? null`.
Left: the other 40 that import `SupabaseClient`, 14 of them with `.returns<T>()` or `.maybeSingle<T>()` and more with
`as`; the ones with most are `jobsStore.ts` (9) and `healthTools.ts` (6). `export.ts` reads tables by name at run time. `agentDrafts.ts` and `delegation.ts` read as
the person, through `AsPerson` (`settings.ts`), which still gives a `SupabaseClient`: they move with it.

## Class

Pre-approved by AGENTS.md § Approval (2026-12-22): no running cost and nothing a person sees.

## Fence

`packages/shared/src/database.types.ts` (new), `packages/shared/src/services/*.ts`, `apps/engine/src/*.ts` (the stores, wherever they are), `apps/engine/test/dbCasts.test.ts`, `apps/sync/src/cli.ts` and its guard (`apps/sync/test/dbCasts.test.ts`), the database job in `.github/workflows/ci.yml`, `package.json` (a `db:types` script).

## apps/sync

**Moved on 2026-12-31 (agent desarrollo):** `cli.ts` takes a `Db` (`createClient<Database>`), and
`apps/sync/test/dbCasts.test.ts` keeps it, and any sync file that takes a `Db` after it, off supabase-js's casts.
`healthImport.ts` can't follow yet: it writes `health.*`, and `pnpm db:types` generates only `public`
(`--schema public`). It moves once the generator also names `health`, a regeneration on a local Supabase.
