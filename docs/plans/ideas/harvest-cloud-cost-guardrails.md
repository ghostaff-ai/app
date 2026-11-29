# Cloud cost guardrails: image cleanup and budget alerts

**Priority:** medium — every engine and runner deploy adds an image that is never deleted
**Gate:** decision:the monthly budget per project (beta, prod) and who holds billing permissions to set it
**Next:** on a yes, add Artifact Registry cleanup policies to `scripts/setup-env.sh` and a budget with alerts at 50/90/100 %

## Goal

Storage doesn't grow without end, and a cost spike reaches a founder's mail the day it starts.

## Source

Órdago: `scripts/setup-artifact-cleanup.sh`, `scripts/setup-billing-guardrails.sh`, `docs/ops/gcp-billing.md`
(`8be557cf0 feat(ops): atribuir el gasto GCP por cron y recortar la línea dominante`, `d9ac23858 chore(billing): … budgets default to 0176FE`).

## Gap

`scripts/setup-env.sh` creates the Artifact Registry repository with no cleanup policy, and no budget exists for either
project (no `budgets` or cleanup policy anywhere in `scripts/`).

## Shape

Pattern, ported into `scripts/setup-env.sh` (idempotent, a named gcloud configuration per `scripts/env.sh`): keep the
last N tagged images and the ones a live revision uses, delete untagged after 7 days; `gcloud billing budgets create`
per project with email alerts to both founders.

## Class

NEEDS-YES: the amount is a founder's call, and setting a budget needs billing permissions an agent doesn't hold.

## Fence

`scripts/setup-env.sh`, `docs/plans/ongoing/environments.md` (the one-time setup it describes).
