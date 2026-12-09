-- «Deshacer» on a done settings card (docs/plans/ongoing/agent-settings.md). When an owner approves a
-- settings change that can be put back, the engine keeps what was there before (the same tool's input
-- that sets it again) and what the change left (to refuse undoing once someone changed it since).
-- Undoing runs as whoever presses it, through the same tool, and is recorded here once.
-- Only the engine writes these, with the service role: people still cannot update agent_actions.

alter table public.agent_actions
  add column undo jsonb check (
    undo is null
    or (jsonb_typeof(undo -> 'input') = 'object' and jsonb_typeof(undo -> 'after') = 'object')
  ),
  add column undone_by uuid references auth.users (id) on delete set null,
  add column undone_by_name text,
  add column undone_at timestamptz,
  add constraint agent_actions_undone_needs_undo check (undone_at is null or undo is not null);
