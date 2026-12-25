-- Deleting a message empties the columns that point at it, and each of these read its whole table to find them
-- (app-speed.md, step 8). Partial: most rows point at none.
create index agent_runs_message on public.agent_runs (message_id) where message_id is not null;
create index agent_runs_asked_message on public.agent_runs (asked_message) where asked_message is not null;
create index decisions_origin_message on public.decisions (origin_message) where origin_message is not null;
