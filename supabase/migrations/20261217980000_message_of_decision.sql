-- The message that carries a decision's card (docs/plans/ongoing/decision-in-chat.md): decisionMessage asks for it each
-- time a decision is opened. On org_id, not on parts: row-level security keeps `parts @>` from being looked up in an
-- index, and without one it runs for every message of the organisation.
create index messages_with_decision on public.messages (org_id) where author_kind = 'agent' and parts @> '[{"type": "decision"}]'::jsonb;
