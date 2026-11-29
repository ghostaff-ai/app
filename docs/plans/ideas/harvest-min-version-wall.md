# A minimum app version, and a wall that asks to update

**Priority:** medium — the first breaking backend change will strand old builds with nothing to tell them
**Gate:** decision:a blocking «Actualiza la app» screen below a minimum native version, set per environment
**Next:** on a yes, write the `app_config` migration (min version per platform, readable by anyone) and its pgTAP test

## Goal

When a backend change can't keep an old build working («Breaking changes» in AGENTS.md), the old build stops and
asks to update instead of failing in odd ways; and CI catches a breaking change that isn't declared.

## Source

Órdago: `docs/decisions/breaking-change-and-hard-wall.md`, `docs/decisions/hard-wall-replaces-app-tree.md`,
`scripts/set-app-update-config.js`, `scripts/check-callable-removal.js` (`ea7b5bf14 ci(guards): fail an undeclared
stored-schema change`, `25d7520bc feat(app): optional update without the startup popup`).

## Gap

No `app_config`, no minimum version and no update screen in `apps/mobile` or `supabase/migrations/`; nothing in
`ci.yml` reads a `Breaking-Client:` trailer. The latest `create_agent` migration (`20261129500000_agent_description.sql`)
already drops a signature an older build calls.

## Shape

Pattern, ported. (1) `app_config` table: `platform`, `min_native_version`, `store_url`; select for `anon`; written
only by an administrator (`scripts/db-admin.sh`). (2) The app reads it at start (through a service), compares with its
native version, and shows a full-screen wall with one button to the store. Fail open if the read fails. (3) A CI
check: a PR whose migration drops or renames a public function (`drop function`, `alter function … rename`) or
removes an engine route fails unless a commit carries `Breaking-Client:`.

## Class

NEEDS-YES: people see a blocking screen.

## Fence

`supabase/migrations/<new>_app_config.sql`, `supabase/tests/database/app_config.test.sql`, `packages/shared/src/services/index.ts`, `apps/mobile/app/_layout.tsx`, a new `apps/mobile/components/UpdateWall.tsx`, `scripts/check-breaking-client.*`, `.github/workflows/ci.yml`, `.agents/land.config.json`.

## Open questions

1. Also a soft prompt (optional update) below a recommended version, or only the wall.
