# Database types generated from the schema

**Priority:** medium — 44 hand-written `.returns<T>()` casts trust that a row looks like its type
**Gate:** none
**Next:** generate `packages/shared/src/database.types.ts` with `supabase gen types typescript --local` and type the client with it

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

## Class

NEEDS-YES only because AGENTS.md has no `## Approval` yet («absent → nothing is pre-approved»); it adds no running cost and nothing a person sees, so either founder's go builds it.

## Fence

`packages/shared/src/database.types.ts` (new), `packages/shared/src/services/*.ts`, `apps/engine/src/*Store.ts`, `apps/engine/src/recordStore.ts`, `apps/sync/src/cli.ts`, the database job in `.github/workflows/ci.yml`, `package.json` (a `db:types` script).
