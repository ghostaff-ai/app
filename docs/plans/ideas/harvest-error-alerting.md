# Alerts when the engine fails

**Priority:** medium — today an engine that stops ticking is noticed when someone's agent goes quiet
**Gate:** decision:Cloud Monitoring alert policies (a small monthly cost) mailing the founders, built once the engine's structured logger (branch feat/engine-structured-log) lands
**Next:** after the structured logger lands, write log-based metrics for ERROR entries and for a successful tick

## Goal

A founder gets an email within minutes when the engine errors at a high rate, answers 5xx, or hasn't completed a
tick in 15 minutes, per environment.

## Source

Órdago: `docs/ops/telegram-alerts.md`, `.github/workflows/app-health.yml` (`f235337bd test(bi): pin the late-failure payloads…`).

## Gap

No alert policy or notification channel in `scripts/` (only `setup-record-store.sh` mentions monitoring). The engine's
logs aren't structured yet; `feat/engine-structured-log` adds severity and a per-tick line.

## Shape

Pattern, ported. In `scripts/setup-env.sh`: an email notification channel; log-based metrics on `severity>=ERROR`
and on the tick's success line; three alert policies (ERROR rate, Cloud Run 5xx ratio, no successful tick in 15
minutes). Beta and prod alike; beta's alerts can go to one founder.

## Class

NEEDS-YES: Cloud Monitoring alerting is a running cost, and it mails people.

## Fence

`scripts/setup-env.sh`, `apps/engine/src/log.ts` (the success line it relies on; after `feat/engine-structured-log`).
