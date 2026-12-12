-- A run's headline: one short sentence saying what happened, written by the agent at the end of its
-- last message and taken out of it by the engine (apps/engine/src/jobs.ts). Equipo's cards show it
-- whole (docs/plans/ongoing/empresa-equipo-decision.md, decision 12). Null when the agent wrote none.
alter table public.agent_runs
  add column headline text check (char_length(headline) between 1 and 200);

-- Members read a run's public columns only, this one included; row-level security decides which runs.
grant select (headline) on public.agent_runs to authenticated;
