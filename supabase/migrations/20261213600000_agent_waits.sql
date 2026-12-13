-- An agent on our runner asks to be started again at a time (docs/plans/ongoing/agent-wake-ups.md, step 2;
-- apps/engine/src/waits.ts). At the end of a turn that waits on something outside (a CI run, a reply), it calls the
-- run's `esperar` tool with when and a note to itself; once that time comes, the engine's tick starts a run of it
-- with the note in its prompt (runner.ts startWaited), instead of leaving it until its timetable.
--
-- - agents.wake_at, wake_note: the agent's one wait (a new one replaces it), cleared by the tick that starts it.
--   Only the engine writes them, with the service role; a member reads them as the rest of the agent's row.
-- - agent_runs.origin `wake`: those runs, apart from the timetable's daily cap (`ritmo`), with a cap of their own.

alter table public.agents
  add column wake_at timestamptz,
  add column wake_note text check (char_length(wake_note) <= 2000),
  add constraint agents_wake_has_note check ((wake_at is null) = (wake_note is null));

alter table public.agent_runs drop constraint agent_runs_origin_check;
alter table public.agent_runs
  add constraint agent_runs_origin_check check (origin in ('person', 'schedule', 'routine', 'fill', 'answer', 'wake'));

-- What the tick looks for: the waits that are due.
create index agents_wake_due_idx on public.agents (wake_at) where wake_at is not null;
