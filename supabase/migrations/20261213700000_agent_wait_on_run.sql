-- An agent's wait may also end when a GitHub Actions run finishes (docs/plans/ongoing/agent-wake-ups.md, step 3;
-- apps/engine/src/waits.ts). The run's `esperar` names the run (one of the agent's repos and the run's id) beside
-- the time it already gave, which becomes the latest it waits: the tick looks at the run each minute through the
-- organisation's GitHub App installation, and starts the agent once it finished, or at that time if it never did.
--
-- - agents.wake_repo, wake_run: the run of the agent's one wait, or null for a wait on time alone. Both or neither,
--   and never without the wait itself. Only the engine writes them, with the service role, as wake_at.

alter table public.agents
  add column wake_repo text check (char_length(wake_repo) <= 200),
  add column wake_run bigint check (wake_run > 0),
  add constraint agents_wake_run_whole check ((wake_repo is null) = (wake_run is null)),
  add constraint agents_wake_run_has_time check (wake_run is null or wake_at is not null);
