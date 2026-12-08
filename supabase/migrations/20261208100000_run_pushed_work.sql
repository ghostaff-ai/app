-- Whether a run left work behind even with nothing to tell (docs/plans/ongoing/ordago-agents-in-ghostaff.md,
-- «Spare credit», Álvaro 2026-12-08): a commit pushed to a repo the agent writes, or a file added to the
-- record (a finding, a plan). The spare-credit brake (apps/engine/src/runner.ts fillHeld) stops an agent's
-- extra runs for the day after one that found nothing to do; a quiet run that left work did find something.
-- Our runner reports it (apps/runner leftWork); an older runner never does, which reads as false: the brake
-- as it was. Read with the rest of the row by the policies agent_runs already has.
alter table public.agent_runs add column pushed_work boolean not null default false;
