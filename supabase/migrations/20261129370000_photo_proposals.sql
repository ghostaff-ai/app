-- A block an agent proposes for its photo (docs/plans/ongoing/agent-photo.md, PR 3): its file's
-- `propuesta`, projected by the engine like the blocks, drawn in Decisiones and on the agent's page
-- with «Añadir» and «Ahora no». The engine writes the answer into the record; nothing here changes
-- who reads the row (whoever may see the agent) or writes it (only the engine).

alter table public.agent_photos
  add column proposal jsonb check (proposal is null or jsonb_typeof(proposal) = 'object');

-- Decisiones looks for the organisation's proposals on every visit.
create index agent_photos_proposals on public.agent_photos (org_id) where proposal is not null;
