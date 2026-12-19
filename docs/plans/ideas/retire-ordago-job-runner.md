# Retire the `ordago_job` runner

**Priority:** low — debt left once Órdago's Releaser moved onto Ghostaff's own runner (2026-12-17) and its legacy Cloud Run job and schedule were deleted (2026-12-19)
**Gate:** a founder's yes: removing it shuts out any other legacy job and the sync's import of agent yamls from `ghostaff-ai/agents`
**Next:** confirm no beta or prod `agents` row has `runner = 'ordago_job'`, then remove it in one PR

No agent on beta runs as `ordago_job` any more, but the runner type is still wired through about 200
places in 53 files (a survey on 2026-12-19, which changed nothing):

- the engine's identity auth for legacy jobs: `jobsStore.agentByIdentity`, `/runs/may-start`, `/runs/report`;
- about ten database functions and the stray-jobs feature (`supabase/migrations/20261213300000_stray_jobs.sql`);
- the sync's importer of agent yamls, eight database test suites, and the app's `runner !== 'ordago_job'` checks.

Removing it follows «Breaking changes between the app and the backend»: the app's checks go first
(they are readers, and must tolerate the value disappearing), then the engine routes, then the
database functions in a later migration. Once the sync no longer imports from `ghostaff-ai/agents`,
that repo can be archived, and the unused `ordago-claude-token` secret in the `ordago-agents`
project deleted if it isn't already.
