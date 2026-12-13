-- An agent on our runner wakes when a person answers a decision it opened (docs/plans/ready/agent-wake-ups.md,
-- step 1; apps/engine/src/runner.ts startAnswered). Once the answer given in the app is in the record, the
-- engine's tick starts a run of the agent with what was answered, and claims the decision with the same
-- `agent_woken_at` a chat agent's wake uses (20261209200000_decision_wakes.sql), so an answer wakes it once.
--
-- - agent_runs.origin `answer`: those runs, apart from the timetable's daily cap (`ritmo`) and from spare use's.
-- - Answers given before this woke nobody: none of them starts a run now.

alter table public.agent_runs drop constraint agent_runs_origin_check;
alter table public.agent_runs
  add constraint agent_runs_origin_check check (origin in ('person', 'schedule', 'routine', 'fill', 'answer'));

update public.decisions set agent_woken_at = coalesce(answered_at, now())
  where answer is not null and origin_message is null and agent_woken_at is null;

-- What the tick looks for: answered in the app (`answered_by`: the sync marks an answer written back as the
-- record's, but keeps who gave it), opened in the record, and not yet woken.
create index decisions_to_wake_run_idx on public.decisions (answered_at)
  where answer is not null and answered_by is not null and origin_message is null and agent_woken_at is null;
