-- Each agent's trays (docs/plans/ongoing/sede-and-trays.md, decision 6): items it leaves for a person
-- to answer in a row, from its record's `agentes/<slug>/bandejas/<nombre>.yaml`. The engine's sync
-- projects each file here, already read and checked (packages/shared/src/record/trays.ts), and writes a
-- person's answer back into it, as a decision's. Whoever may see the agent reads them; whoever may
-- talk to it answers, through answer_tray_item; only the engine writes the rows.

create table public.trays (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  agent_id uuid not null,
  -- The file's name without `.yaml`.
  name text not null check (name ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  title text not null check (length(title) between 1 and 600),
  explanation text check (length(explanation) <= 600),
  -- [{"id": "embudo", "label": "Al embudo"}, …], two or three, the first the yes.
  actions jsonb not null check (jsonb_typeof(actions) = 'array' and jsonb_array_length(actions) between 2 and 3),
  -- The file's items Ghostaff could not show, with why: [{"index": 0, "reason": "…"}].
  skipped jsonb not null default '[]'::jsonb check (jsonb_typeof(skipped) = 'array'),
  -- The file's blob the rows come from: what the sync compares to read it again only when it changes.
  sha text not null,
  -- Why the last version of the file could not be read; the items stay those of the last good one.
  error text check (error is null or length(error) <= 500),
  updated_at timestamptz not null default now(),
  unique (agent_id, name),
  -- What tray_items points at, so an item is always in its tray's organisation and agent.
  unique (id, org_id, agent_id),
  -- Always in its agent's organisation.
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade
);

create index trays_org on public.trays (org_id);

create table public.tray_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  tray_id uuid not null,
  agent_id uuid not null,
  -- The item's id in the file, stable across the agent's runs.
  item_id text not null check (item_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  -- Its place in the file, for the order it is shown in.
  position int not null,
  -- What it shows, in the app's words (packages/shared/src/trays.ts TrayItemContent).
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  -- A person's answer: the id of one of the tray's actions, a note, who and when.
  answer text,
  answer_note text check (length(answer_note) <= 2000),
  answered_by uuid references auth.users (id) on delete set null,
  answered_by_name text,
  answered_at timestamptz,
  -- When the answer reached the agent's file; until then the person may take it back.
  written_back_at timestamptz,
  unique (tray_id, item_id),
  foreign key (tray_id, org_id, agent_id) references public.trays (id, org_id, agent_id) on delete cascade,
  constraint tray_items_answer check (answer is not null or (answered_at is null and answer_note is null and written_back_at is null))
);

create index tray_items_tray on public.tray_items (tray_id, position);
create index tray_items_waiting on public.tray_items (org_id) where answer is null;

alter table public.trays enable row level security;
alter table public.tray_items enable row level security;

create policy "who may see an agent reads its trays"
  on public.trays for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

create policy "who may see an agent reads its trays' items"
  on public.tray_items for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

revoke insert, update, delete on public.trays, public.tray_items from anon, authenticated;
grant select on public.trays, public.tray_items to authenticated;

-- A person's answer to one item: one of its tray's actions, and a note. Whoever may talk to the agent
-- answers; an item already answered, or gone from the tray, is refused. The sync writes it into the
-- agent's file and marks it written back.
create function public.answer_tray_item(item uuid, action text, note text default null)
returns public.tray_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.tray_items;
  signer text;
begin
  select * into i from public.tray_items where id = item for update;
  if not found or public.agent_level(i.agent_id) = 'none' then
    -- Same error either way: who may not see the agent learns nothing about the item.
    raise exception 'tray item not found' using errcode = 'P0002';
  end if;
  if public.agent_level(i.agent_id) <> 'talk' then
    raise exception 'only who may talk to the agent answers its trays' using errcode = '42501';
  end if;
  if i.answer is not null then
    raise exception 'tray item already answered' using errcode = '22023';
  end if;
  if not exists (select 1 from public.trays t, jsonb_array_elements(t.actions) a where t.id = i.tray_id and a->>'id' = action) then
    raise exception 'not one of the tray''s actions' using errcode = '22023';
  end if;
  if length(coalesce(note, '')) > 2000 then
    raise exception 'note too long' using errcode = '22001';
  end if;

  select m.display_name into signer
  from public.memberships m
  where m.org_id = i.org_id and m.user_id = auth.uid();

  update public.tray_items set
    answer = action,
    answer_note = nullif(trim(note), ''),
    answered_by = auth.uid(),
    answered_by_name = signer,
    answered_at = now(),
    written_back_at = null
  where id = item
  returning * into i;

  return i;
end;
$$;

revoke execute on function public.answer_tray_item(uuid, text, text) from public, anon;
grant execute on function public.answer_tray_item(uuid, text, text) to authenticated;

-- Takes an answer back, while the agent does not have it yet; only who gave it.
create function public.unanswer_tray_item(item uuid)
returns public.tray_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.tray_items;
begin
  select * into i from public.tray_items where id = item for update;
  if not found or public.agent_level(i.agent_id) = 'none' then
    raise exception 'tray item not found' using errcode = 'P0002';
  end if;
  if i.answer is null then
    raise exception 'tray item not answered' using errcode = '22023';
  end if;
  if i.written_back_at is not null then
    raise exception 'the agent already has the answer' using errcode = '22023';
  end if;
  if i.answered_by is distinct from auth.uid() then
    raise exception 'only who answered can take it back' using errcode = '42501';
  end if;

  update public.tray_items set
    answer = null,
    answer_note = null,
    answered_by = null,
    answered_by_name = null,
    answered_at = null
  where id = item
  returning * into i;

  return i;
end;
$$;

revoke execute on function public.unanswer_tray_item(uuid) from public, anon;
grant execute on function public.unanswer_tray_item(uuid) to authenticated;
