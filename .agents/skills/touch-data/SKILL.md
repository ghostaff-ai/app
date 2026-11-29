---
name: touch-data
description: Use when adding, changing or removing a function in packages/shared/src/services, a table, a policy or a `security definer` function in supabase/migrations, or a write the engine makes for an organisation; and when asked to audit a feature, a service or a PR for checks that live only in the UI ("audit X for guardrails", "is Y enforced in the database"). Covers the migration's timestamp, org_id and row-level security, the pgTAP test that another organisation's member is refused, rule 6's classification in settings.ts, the callers, and the breaking-change rule. Audit mode ends in a GAP / RULE-BACKED / DEAD table.
---

# Touch the data layer

The app reads and writes only through `@ghostaff/shared/services` (rule 1), and writes only through `security definer`
functions that check the caller (rule 2). The database is the **trust boundary**: the app's anon key is public, so
anything the service or the screen checks, a hostile caller skips. The service is a **consistency layer** (the same
friendly error on every screen); the UI is cosmetic. A check that protects one organisation, person or role from
another lives in the database, and the others may mirror it.

## Before the change

1. **Grep every caller** of what you change: `git grep -n '<name>'` over `apps/` and `packages/`. The app, the engine's
   tools (Secretaría's `settings_*`) and `apps/sync` may all call the same function.
2. **Read the newest migration that defines it.** A function is replaced by a later `create or replace` (or a
   `drop` + `create`); the newest file wins, and that is the body to start from.
3. **Models first.** A shape lives in `packages/shared/src/models/`; don't widen a service signature with an inline type.

## A table or a database function

4. **A new migration, never an edit of one already applied.** Its timestamp is later than the newest on
   `origin/develop` **at the moment you land**, not when you started: `git fetch origin && git ls-tree --name-only
   origin/develop supabase/migrations/ | tail -1`. Other branches land migrations all day
   ([incident](../../../docs/incidents/2026-11-migration-order.md)); rename yours before `pnpm pr:land` if one
   overtook it, and fix the tests and comments that name the file.
5. **Every table with an organisation's data has `org_id`, row-level security on**, and policies that read
   `public.is_member(org_id)` or `public.is_owner(org_id)`. The app gets `select` at most; writes go through functions.
6. **A function the app calls is `security definer`, `set search_path = ''`**, checks the caller first
   (`auth.uid()`, `is_member`/`is_owner` of the target organisation, the row's own `org_id`), never trusts an id from
   its arguments to say who is calling, and raises with an errcode (`42501` not allowed, `22023` bad input). Then
   `revoke execute … from public, anon; grant execute … to authenticated;`. A read-then-write is one statement or one
   function, never two round trips from the service.
7. **A pgTAP test** in `supabase/tests/database/<table>.test.sql`: the allowed caller succeeds and the row is what it
   should be; **another organisation's member is refused** (`throws_ok … '42501'`) and sees nothing; a member who
   isn't an owner is refused where only owners may act. Set the caller with `set local role authenticated` and
   `set local request.jwt.claims`. `pnpm db:start && pnpm db:test`.
8. **Classify the function** in `DATABASE_FUNCTIONS` in `packages/shared/src/services/settings.ts` (rule 6): `agent`
   with the tool that proposes it, `never` with why, or `not_a_setting`. A setting a person can change has a tool the
   main agent can propose it with; `apps/engine/test/settings.test.ts` fails on an unclassified function.

## A service function

9. One exported function per operation, explicit input and return types, in the domain's existing file. It calls the
   function with `client.rpc(...)` or reads a table; it never writes a table.
10. **No silent fallback.** Throw the error, or return `null` / `[]` only when that is a real answer.
11. **A test that fails on revert**: `packages/shared/test/<name>.test.ts` for the shape and the errors; for a store
    over Supabase in the engine, `<name>.db.test.ts` against the local Postgres, asserting the stored row.

## Breaking-change check

The installed app doesn't update when the migration deploys (AGENTS.md, «Breaking changes»). Dropping or renaming a
function or a column the app calls, changing a signature it calls, or tightening what a function accepts breaks the
previous build: add the new one beside the old and remove the old later, or carry `Breaking-Client: <why>` and get a
founder's yes. A `drop function` in a migration is the line to look at twice.

## Audit mode

For "audit X", or a PR that adds writes. Three passes; each can go to a read-only subagent per area.

1. **Candidates in the UI.** Grep `apps/mobile/{app,components,lib}` for gates: `disabled=`, `canX`/`isOwner`/
   `isMember`/`role ===`, status checks before a service call, `Alert…; return` before one. Each is a rule the UI cares
   about. Add every mutating export of the service and every engine route or tool in scope.
2. **Find where it is enforced.** Follow each to its service function, then to the database function or policy that
   runs it (the newest migration), and to the engine where the engine writes with the service-role key. Check: is the
   target organisation constrained to the caller's membership? Does an owner-only action check `is_owner`? Are ids from
   arguments re-checked against the row's `org_id`? Is there a pgTAP test that another organisation is refused?
3. **Write the table.** Reads and subscriptions are out unless something points at them.

| Rule | UI gate | Database / engine enforcement | pgTAP | Status |
|---|---|---|---|---|
| Only an owner adds agents | `Empresa` add button | `create_agent` checks `is_owner(target_org)` | `agents.test.sql` | RULE-BACKED |
| … | … | … — `target_org` trusted as given | none | GAP (HIGH) |

- **GAP**: the database doesn't constrain it, or nothing proves it does. Severity HIGH when another organisation's or
  person's data can change, MED for a role inside one organisation, LOW for UX only. Fix per this skill, one PR each.
- **RULE-BACKED**: the database refuses; the app may show a cryptic error. Optional: mirror it in the service with a
  Spanish message.
- **DEAD**: a write that can't succeed from the app (a table with no grant, a function never called). Delete it.

Close with the open questions that need a founder's view of the threat.

## Don't

- Call a check in `packages/shared` or the engine "enforced" when the app's key can skip it.
- Reach Supabase from a screen, or `supabase.auth` outside `AuthContext.tsx`.
- Use the service-role key anywhere but `apps/engine` and `apps/sync` (rule 3).
- Edit an applied migration, or reuse its timestamp.
