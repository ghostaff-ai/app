# Structured logs in the runner and sync

**Priority:** low — after the engine's logger, so the three read alike in Cloud Logging
**Gate:** none
**Next:** the engine's logger landed (`apps/engine/src/log.ts`): use the same convention in `apps/runner/src/main.ts`, once #468 (which rewrites `main.ts` and `resume.ts`) has landed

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
