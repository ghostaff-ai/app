# A drift check between beta, prod and the repo

**Priority:** medium — a setting changed by hand on one environment is found only when something breaks there
**Gate:** none
**Next:** write `scripts/check-env-parity` that reads Supabase's auth config for beta and prod and diffs it with `supabase/config.toml`

## Goal

One command (and a weekly CI run) says where beta and prod differ from each other and from what the repo declares:
Supabase auth config, Secret Manager secret names, IAM bindings of the engine and runner service accounts.

## Source

Órdago: `scripts/check-env-parity.js`, `docs/decisions/environment-parity.md` (`d5c82700e fix(parity): load with nothing installed, excuse only what a baseline states, compare IAM conditions`, `56dcf19d9`).

## Gap

Nothing compares the environments: `scripts/setup-env.sh` sets them up once, `supabase/config.toml` holds the local
auth config, and the hosted ones are changed in Supabase's dashboard or by `scripts/db-admin.sh`.

## Shape

Pattern, ported. Read-only: Supabase's management API for auth config, `gcloud secrets list` and
`get-iam-policy` with a named configuration (`scripts/env.sh`). Compare names and settings, never secret values.
A baseline file lists the differences that are meant (prod's redirect URLs, say), each with why; anything else fails.

## Class

NEEDS-YES only because AGENTS.md has no `## Approval` yet («absent → nothing is pre-approved»); it adds no running cost and nothing a person sees, so either founder's go builds it. A scheduled CI run would be running cost (small); start with the command alone.

## Fence

`scripts/check-env-parity.*` (new) and its test, `scripts/env-parity-baseline.json` (new), `package.json`.
