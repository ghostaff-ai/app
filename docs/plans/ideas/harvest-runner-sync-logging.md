# Structured logs in the runner and sync

**Priority:** low — after the engine's logger, so the three read alike in Cloud Logging
**Gate:** blocked:feat/engine-structured-log (recheck 2026-12-06)
**Next:** once `apps/engine/src/log.ts` lands, use the same convention in `apps/runner/src/main.ts` and `apps/sync/src/cli.ts`

## Goal

A runner execution or a sync run logs JSON lines with severity, organisation and run id, so one query follows an
agent run from the engine into its job.

## Source

Órdago: `.agents/skills/observability-conventions/SKILL.md` (`d2457d987`).

## Gap

`apps/runner/src` and `apps/sync/src` log with bare `console.log`/`console.error` (`apps/runner/src/main.ts`,
`apps/sync/src/cli.ts`), which Cloud Logging reads as unstructured text at default severity.

## Shape

Pattern. Move `log.ts` to `packages/shared` if the runner and sync can import it, else one small copy each with the
same fields. No secret or message body is ever logged (invariant 3).

## Class

NEEDS-YES only because AGENTS.md has no `## Approval` yet («absent → nothing is pre-approved»); it adds no running cost and nothing a person sees, so either founder's go builds it.

## Fence

`apps/runner/src/*.ts`, `apps/sync/src/*.ts`, `apps/engine/src/log.ts` (if moved to `packages/shared/src/log.ts`).
