# Migrations renamed again and again to land after develop's newest

**When:** 2026-11-21 to 2026-11-29, about thirty commits (`git log --oneline origin/develop | grep -i migration`).
**Fix:** a migration-order gate in CI, being added on branch `ci/migration-order-gate`.

## What happened

A migration's file name is its version (`supabase/migrations/<yyyymmddhhmmss>_<name>.sql`), and `supabase db push`
refuses a local version older than the newest one already applied: «Found local migration files to be inserted
before the last migration on remote database». Several agents write migrations at once, each in its own branch, and
each picks a timestamp from what develop held when it started. When another branch with a later timestamp lands
first, the older one either lands and stops every later deploy, or is renamed by hand before it lands.

Two shapes, both seen on the beta:

- **A timestamp already taken.** `2386f8e` moved `photo_proposals` from `20261129200000` to `20261129300000`
  because `run_resume` had taken it; `7ae1e10` moved it again to `20261129370000`, on a timestamp of its own.
- **A version older than one already applied.** `c33fec4` (PR #135): `20261129000000_organization_name_and_logo`
  landed after `20261129100000_direccion_main_agent` had been applied on the beta, so every beta deploy after it
  stopped at `supabase db push`. It became `20261129150000`, after the last applied one.

The rest of the series is the same rename, one migration at a time (`fix(db): <x> after the newest migration on
develop`): general chat, its digests, read ticks, routines, agent audio, agent secrets, org secrets, chat files,
chat actions, profile photos, the runner, the record store and others.

## Scope

No data was lost: `db push` refuses before it writes. What was lost is time: deploys to the beta blocked until
someone renamed a file, about thirty fix commits, PRs superseded (#130), and pgTAP tests and code comments that name
the file updated with each rename.

## Recovery

Each time: rename the migration to a timestamp after develop's newest (and after any applied on the beta), update the
tests and comments that name it, land it. The migrations were independent, so order between them did not matter.

## The fix

A CI check that fails a PR whose new migrations are not all later than the newest on `origin/develop`, run in the
`ci.yml` lanes and mirrored in `.agents/land.config.json`, so the rename happens before the merge, not after a
failed deploy. Until it lands: give a new migration a timestamp later than develop's newest right before landing
(the `touch-data` skill).
