-- Every call a person's own tools (Claude Code…) make to Ghostaff's MCP server at /mcp
-- (docs/plans/ongoing/use-from-your-own-tools.md): who, through which client, in which organisation and which
-- tool. Never the call's input or what it read. The engine notes each before it runs it, and refuses a call it
-- can't note. Only the engine reads it for now; showing a person their own calls is a later slice.

create table public.outside_tool_calls (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The OAuth client Supabase issued the token to (its client_id claim).
  client_id text not null check (length(client_id) between 1 and 200),
  tool text not null check (length(tool) between 1 and 200),
  called_at timestamptz not null default now()
);

create index outside_tool_calls_org on public.outside_tool_calls (org_id, called_at desc);
create index outside_tool_calls_user on public.outside_tool_calls (user_id, called_at desc);

alter table public.outside_tool_calls enable row level security;
revoke all on public.outside_tool_calls from anon, authenticated;
