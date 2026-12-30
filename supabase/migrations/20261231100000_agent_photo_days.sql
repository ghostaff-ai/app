-- An agent's panel of a day (docs/plans/ongoing/agent-photo.md, «Days»): the same blocks as its photo, one set per
-- day, from its record's `agentes/<slug>/dias/AAAA-MM-DD.yaml`. The app moves between them. As with
-- `agent_photos`, whoever may see the agent reads them; only the engine writes them.

create table public.agent_photo_days (
  agent_id uuid not null,
  org_id uuid not null,
  day date not null,
  blocks jsonb not null default '[]'::jsonb check (jsonb_typeof(blocks) = 'array' and jsonb_array_length(blocks) <= 12),
  -- The file's blocks Ghostaff could not draw, with why: [{"index": 0, "reason": "…"}].
  skipped jsonb not null default '[]'::jsonb check (jsonb_typeof(skipped) = 'array'),
  -- The file's blob: what the sync compares to read it again only when it changes.
  sha text not null,
  -- Why the last version of the file could not be read; the blocks stay those of the last good one.
  error text check (error is null or length(error) <= 500),
  updated_at timestamptz not null default now(),
  primary key (agent_id, day),
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade
);

create index agent_photo_days_org on public.agent_photo_days (org_id);

alter table public.agent_photo_days enable row level security;

create policy "who may see an agent reads its days"
  on public.agent_photo_days for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

revoke all on public.agent_photo_days from anon, authenticated;
grant select on public.agent_photo_days to authenticated;
