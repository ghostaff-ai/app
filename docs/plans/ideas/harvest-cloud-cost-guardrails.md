# Cloud cost guardrails: budget alerts

**Priority:** medium — Ghostaff's first whole month cost EUR 79 against a EUR 10 budget
**Gate:** decision:the monthly budget per project (beta, prod) and who holds billing permissions to set it
**Next:** on a yes, a budget with alerts at 50/90/100 % per project; the image cleanup is built (`scripts/setup-image-cleanup.sh`, Álvaro, 2027-01-01)

## Goal

A cost spike reaches a founder's mail the day it starts.

## Source

Órdago: `scripts/setup-artifact-cleanup.sh`, `scripts/setup-billing-guardrails.sh`, `docs/ops/gcp-billing.md`
(`8be557cf0 feat(ops): atribuir el gasto GCP por cron y recortar la línea dominante`, `d9ac23858 chore(billing): … budgets default to 0176FE`).

## Gap

The image cleanup is done: `scripts/setup-image-cleanup.sh`, its rules in `scripts/image-cleanup.json`. The billing account
`0123CA-E3A377-575853` has one budget of EUR 10 a month whose alerts reach `ghostaff.ai@gmail.com`; December cost EUR 79,
so it says little. There is none per project.

**Check on 2027-01-08:** `agent-runner-large` went from 4 CPU and 16 GiB to 2 CPU and 8 GiB on 2027-01-02. If any run was
killed for memory since, put it back (`SIZES` in `scripts/deploy-runner.sh`). In the same look, `engine` and `runner` in
Artifact Registry should be near 10 GB, from 411.

## Shape

`gcloud billing budgets create` per project with email alerts to both founders.

## Class

NEEDS-YES: the amount is a founder's call, and setting a budget needs billing permissions an agent doesn't hold.

## Fence

`scripts/setup-env.sh`, `docs/plans/ongoing/environments.md` (the one-time setup it describes).
