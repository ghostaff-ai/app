# Alerts when the engine fails

**Priority:** medium — today an engine that stops ticking is noticed when someone's agent goes quiet
**Gate:** none
**Next:** run `scripts/setup-alerts.sh beta` once the engine that logs `engine.tick.run.finished` is on beta, and check it

## Goal

A founder gets an email within minutes when the engine errors at a high rate, answers 5xx, or hasn't completed a
tick in 15 minutes, per environment.

## Source

Órdago: `docs/ops/telegram-alerts.md`, `.github/workflows/app-health.yml` (`f235337bd test(bi): pin the late-failure payloads…`).

## Shape

`scripts/setup-alerts.sh beta|prod`, on its own and not in `setup-env.sh`, because it needs an engine that already
ticks: one email channel, two metrics counted from the engine's logs, three policies. The address is an argument.

The thresholds come from beta's logs of 2026-12-08 to 22 (4029 ticks, all answered 200; Madrid time):

| Policy | Emails when | In those two weeks |
|---|---|---|
| `engine-errors` | more than 10 ERROR lines in 10 minutes, Cloud Run's own request lines aside | once: 2026-12-22, 07:20 to 07:30, 11 lines |
| `engine-5xx` | over 20% of answers are 5xx for 10 minutes on end | once: 2026-12-14, for 40 minutes from 11:59; shorter bursts on 14, 16 and 22 December stay under it |
| `engine-no-tick` | no `engine.tick.run.finished` in 15 minutes, for 5 more | no gap reached it, the longest was 11 minutes; Google says a log metric can come [up to 10 minutes late](https://docs.cloud.google.com/logging/docs/logs-based-metrics/troubleshooting), so such a gap with the worst delay could still email |

The engine had no line for a whole tick, only for its steps, so `apps/engine/src/tick.ts` now logs one at the end. It
is written though a step failed: a step that fails on every tick is one ERROR each five minutes, under the first
policy's threshold, and emails nobody.

## Class

Approved (Álvaro, 2026-12-22, «go ahead»). Cost: Google charges nothing for alerting before 1 September 2027; from then $0.35 a month per metric a policy names, so about $1 a month per environment for three policies, plus $0.50 per million points read ([pricing](https://cloud.google.com/products/observability/pricing), read 2026-12-22). Applying it to production stays a founder's step.

## Fence

`scripts/setup-alerts.sh`, `apps/engine/src/tick.ts` (the line it counts).
