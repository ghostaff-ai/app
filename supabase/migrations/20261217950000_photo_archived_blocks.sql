-- The blocks people put away from an agent's photo (docs/plans/ongoing/agent-photo.md, PR 5): out of sight
-- and kept whole, so they can come back. They live in the agent's file as `archivados`; the engine projects
-- them here. Who reads the row (whoever may see the agent) and who writes it (only the engine) don't change.

alter table public.agent_photos
  add column archived jsonb not null default '[]'::jsonb
    check (jsonb_typeof(archived) = 'array' and jsonb_array_length(archived) <= 30);
