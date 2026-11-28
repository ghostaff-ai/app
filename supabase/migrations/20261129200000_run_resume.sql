-- A run on our runner that reaches its Claude subscription's limit pauses and carries on by itself
-- (docs/plans/ongoing/multiple-ai-accounts.md, «A limit never stops a run»).
--
-- The run stays `running` while it waits, so the agent still does one thing at a time
-- (agent_runs_one_running) and a person who writes meanwhile is told it is busy:
-- - `resume_at`: when the tick starts it again, on the first subscription that has use left; null while
--   it works. The tick also starts it earlier, as soon as any subscription of its organisation is free.
-- - `resumes`: how many times it has been paused, so one that keeps reaching limits ends.
-- - `resume_path`: where its saved state is in the private bucket `run-transcripts` (Claude Code's
--   conversation and what it had not pushed), for the next execution to carry on from.

alter table public.agent_runs
  add column resume_at timestamptz,
  add column resumes integer not null default 0 check (resumes between 0 and 50),
  add column resume_path text check (resume_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.resume-[0-9]{1,2}\.tar\.gz$'),
  add constraint agent_runs_paused_running check (resume_at is null or state = 'running');

-- The tick's look for paused runs.
create index agent_runs_paused on public.agent_runs (resume_at) where resume_at is not null;

-- Members may see that a run is paused and until when; where its state is kept stays the engine's.
grant select (resume_at, resumes) on public.agent_runs to authenticated;
