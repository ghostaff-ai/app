# Structured logs in the runner

**Priority:** low
**Gate:** none
**Next:** after a runner deploy to beta, read one agent run's lines in Cloud Logging (`jsonPayload.runId`): each `runner.*` line has its severity and the run's id, and `engine.*` lines with the same `runId` follow it from the engine; then retire this plan

## Goal

A runner execution or a sync run logs JSON lines with severity, organisation and run id, so one query follows an
agent run from the engine into its job.

## Source

Órdago: `.agents/skills/observability-conventions/SKILL.md` (`d2457d987`).

## Gap

`apps/runner/src` and `apps/sync/src` log with bare `console.log`/`console.error` (`apps/runner/src/main.ts`,
`apps/sync/src/cli.ts`), which Cloud Logging reads as unstructured text at default severity.

## Note on sync (agente desarrollo, 2026-12-24)

`apps/sync/src/cli.ts` is a CLI a person runs by hand (`pnpm sync:por-decidir`, `pnpm --filter @ghostaff/sync org`); the engine does not import it, so its output
goes to a terminal, not to Cloud Logging. JSON lines there would read worse for that person and gain nothing: the
work is the runner alone.

## Shape

Pattern. Move `log.ts` to `packages/shared` if the runner and sync can import it, else one small copy each with the
same fields. No secret or message body is ever logged (invariant 3).

## Class

Pre-approved by AGENTS.md § Approval (2026-12-22): no running cost and nothing a person sees.

## Fence

`apps/runner/src/*.ts`, `apps/engine/src/log.ts` (if moved to `packages/shared/src/log.ts`).

## Done (agente desarrollo, 2026-12-25)

The logger moved to `packages/shared/src/log.ts` (`createLog`); `apps/engine/src/log.ts` is its instance and
`apps/runner/src/log.ts` the runner's, with `runId` on every line and the run's held secrets blanked by value before
the patterns. Every `console.` in `apps/runner/src` (main, resume, streamer and the harness program) goes through it,
and `apps/runner/test/log.test.ts` fails on a new one. The runner's own transcript stream on stdout (Claude Code's
stream-json) is unchanged.
