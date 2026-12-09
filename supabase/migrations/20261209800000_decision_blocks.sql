-- What an agent draws on a decision (docs/plans/ongoing/empresa-equipo-decision.md, decision 10):
-- por-decidir `bloques`, read by the sync into the blocks the app draws (record/decisionBlocks.ts).
-- Added only: nullable, a list of blocks when there is one. Read under the row's own policy, like
-- every other column of decisions; nothing new to grant.
alter table public.decisions
  add column blocks jsonb
    constraint decisions_blocks_list check (blocks is null or jsonb_typeof(blocks) = 'array');

comment on column public.decisions.blocks is 'What the agent drew (por-decidir `bloques`), as the app draws it; null when none.';
