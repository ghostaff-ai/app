# Alerts when the engine fails

**Priority:** medium — today an engine that stops ticking is noticed when someone's agent goes quiet
**Gate:** blocked:the production engine deployed with `engine.tick.run.finished` and its tick turned on
**Next:** a founder runs the production command below

## What is left: production, a founder's step

Beta has its alerts since 2026-12-22. Once the production engine runs a version with this change and its tick
(Cloud Scheduler, project `ghostaff-prod`) is on, from the repo's root:

```bash
CLOUDSDK_ACTIVE_CONFIG_NAME=ghostaff ALERT_EMAIL=ghostaff.ai@gmail.com bash scripts/setup-alerts.sh prod
```

`ghostaff` is the gcloud configuration signed in as ghostaff.ai@gmail.com on Álvaro's computer; on Jaime's it is
`ghostaff-prod`. It takes up to 20 minutes, and before the engine ticks it stops without making anything.

## Checked on beta (2026-12-22)

- The channel, the two metrics and the four policies are there, read back from Google with the conditions below. A
  second run updated them and made nothing twice.
- `engine_ticks` counts the ticks: 2 to 4 in every 15 minutes; the three followed as they came
  could be read within a minute and a half of their log line.
  So the longest gap seen, 11 minutes, stays well inside the 20 that email.
- None of the first three policies opened an alert in the 28 minutes watched, on an engine with no errors;
  `engine-failing` was added that night and not watched.
- **Not proven:** that an email arrives (none was sent, and no failure was caused to see one), and that
  `engine_errors` counts, since the engine wrote no ERROR line after it was made; its filter does find beta's earlier ones.

## Goal

A founder gets an email within minutes when the engine errors at a high rate, answers 5xx, or hasn't completed a
tick in 15 minutes, per environment.

## Source

Órdago: `docs/ops/telegram-alerts.md`, `.github/workflows/app-health.yml` (`f235337bd test(bi): pin the late-failure payloads…`).

## Shape

`scripts/setup-alerts.sh beta|prod`, on its own and not in `setup-env.sh`, because it needs an engine that already
ticks: one email channel, two metrics counted from the engine's logs, four policies. The address is an argument.

The thresholds come from beta's logs of 2026-12-08 to 22 (4029 ticks, all 200 in Cloud Run's log, though Cloud Scheduler gave up on three; Madrid time):

| Policy | Emails when | In those two weeks |
|---|---|---|
| `engine-errors` | more than 10 ERROR lines in 10 minutes, Cloud Run's own request lines aside | once: 2026-12-22, 11 lines from 07:19 to 07:29 |
| `engine-failing` | some ERROR line in every 10 minutes, for 30 minutes on end | once at most: 2026-12-22, errors from 07:16 to 07:42, at its limit |
| `engine-5xx` | over 20% of answers are 5xx for 10 minutes on end | once: 2026-12-14, for 40 minutes from 11:59; shorter bursts on 12, 14, 16 and 22 December stay under it |
| `engine-no-tick` | no `engine.tick.run.finished` in 15 minutes, for 5 more | no gap reached it, the longest was 11 minutes; it could still email after such a gap if the metric came [10 minutes late](https://docs.cloud.google.com/logging/docs/logs-based-metrics/troubleshooting), the worst Google names |

The engine had no line for a whole tick, only for its steps, so `apps/engine/src/tick.ts` now logs one at the end. It
is written though a step failed. A step that fails on every tick is one ERROR each five minutes, under the first
policy's threshold: `engine-failing` is for that (Álvaro, 2026-12-22).

## Class

Approved (Álvaro, 2026-12-22, «go ahead»). Cost: Google charges nothing for alerting before 1 September 2027; from then $0.35 a month per metric a policy names, so about $1.40 a month per environment for four policies, plus $0.50 per million points read ([pricing](https://cloud.google.com/products/observability/pricing), read 2026-12-22). Applying it to production stays a founder's step.

## Fence

`scripts/setup-alerts.sh`, `apps/engine/src/tick.ts` (the line it counts).
