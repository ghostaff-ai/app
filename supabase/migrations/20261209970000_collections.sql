-- Each agent's collections (docs/plans/ongoing/sede-and-trays.md, decision 6): items in stages a person
-- can move, from its record's `agentes/<slug>/colecciones/<nombre>.yaml`. The engine's sync projects
-- each file here, already read and checked (packages/shared/src/record/collections.ts), and writes a
-- person's move back into it, as a tray's answer. Whoever may see the agent reads them; whoever may talk
-- to it moves an item, through move_collection_item; only the engine writes the rows.

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  agent_id uuid not null,
  -- The file's name without `.yaml`.
  name text not null check (name ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  title text not null check (length(title) between 1 and 600),
  explanation text check (length(explanation) <= 600),
  -- [{"id": "activo", "name": "Activo", "explanation": "…"}, …], two to eight, in order.
  stages jsonb not null check (jsonb_typeof(stages) = 'array' and jsonb_array_length(stages) between 2 and 8),
  -- The keys of an item's data a person can filter by: ["provincia", …].
  filters jsonb not null default '[]'::jsonb check (jsonb_typeof(filters) = 'array'),
  -- The file's items Ghostaff could not show, with why: [{"index": 0, "reason": "…"}].
  skipped jsonb not null default '[]'::jsonb check (jsonb_typeof(skipped) = 'array'),
  -- The file's blob the rows come from: what the sync compares to read it again only when it changes.
  sha text not null,
  -- Why the last version of the file could not be read; the items stay those of the last good one.
  error text check (error is null or length(error) <= 500),
  updated_at timestamptz not null default now(),
  unique (agent_id, name),
  -- What collection_items points at, so an item is always in its collection's organisation and agent.
  unique (id, org_id, agent_id),
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade
);

create index collections_org on public.collections (org_id);

create table public.collection_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  collection_id uuid not null,
  agent_id uuid not null,
  -- The item's id in the file, stable across the agent's runs.
  item_id text not null check (item_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  -- Its place in the file, for the order it is shown in.
  position int not null,
  -- Its stage in the file, written only by the sync.
  stage text not null,
  -- What it shows, in the app's words (packages/shared/src/collections.ts CollectionItemContent).
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  -- A person's move: where to, from which stage of the file, who and when. It shows instead of `stage`
  -- until the file has it; the agent changing the stage meanwhile wins, and the sync clears it.
  moved_to text,
  moved_from text,
  moved_by uuid references auth.users (id) on delete set null,
  moved_by_name text,
  moved_at timestamptz,
  -- When the move reached the agent's file.
  written_back_at timestamptz,
  unique (collection_id, item_id),
  foreign key (collection_id, org_id, agent_id) references public.collections (id, org_id, agent_id) on delete cascade,
  constraint collection_items_move check (
    (moved_to is null and moved_from is null and moved_at is null and moved_by_name is null and written_back_at is null)
    or (moved_to is not null and moved_from is not null and moved_at is not null)
  )
);

create index collection_items_collection on public.collection_items (collection_id, position);
create index collection_items_agent on public.collection_items (agent_id);

alter table public.collections enable row level security;
alter table public.collection_items enable row level security;

create policy "who may see an agent reads its collections"
  on public.collections for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

create policy "who may see an agent reads its collections' items"
  on public.collection_items for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

revoke insert, update, delete on public.collections, public.collection_items from anon, authenticated;
grant select on public.collections, public.collection_items to authenticated;

-- A person moves one item to another of its collection's stages. Whoever may talk to the agent moves
-- it. Moving it back to the stage the agent's file has takes the move away, which is how the app
-- undoes one. The sync writes it into the file and marks it written back.
create function public.move_collection_item(item uuid, to_stage text)
returns public.collection_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.collection_items;
  signer text;
  -- The stage the agent's file has, or will once a written move is read again.
  base text;
begin
  select * into i from public.collection_items where id = item for update;
  if not found or public.agent_level(i.agent_id) = 'none' then
    -- Same error either way: who may not see the agent learns nothing about the item.
    raise exception 'collection item not found' using errcode = 'P0002';
  end if;
  if public.agent_level(i.agent_id) <> 'talk' then
    raise exception 'only who may talk to the agent moves its collections' using errcode = '42501';
  end if;
  if not exists (select 1 from public.collections c, jsonb_array_elements(c.stages) s where c.id = i.collection_id and s->>'id' = to_stage) then
    raise exception 'not one of the collection''s stages' using errcode = '22023';
  end if;
  if to_stage = coalesce(i.moved_to, i.stage) then
    return i;
  end if;

  -- No move: the file's stage. One written back: its stage, which the file has now. One waiting: where it was moved from.
  base := case when i.moved_to is null then i.stage when i.written_back_at is not null then i.moved_to else i.moved_from end;
  if to_stage = base then
    update public.collection_items set
      moved_to = null, moved_from = null, moved_by = null, moved_by_name = null, moved_at = null, written_back_at = null
    where id = item
    returning * into i;
    return i;
  end if;

  select m.display_name into signer
  from public.memberships m
  where m.org_id = i.org_id and m.user_id = auth.uid();

  update public.collection_items set
    moved_to = to_stage,
    moved_from = base,
    moved_by = auth.uid(),
    moved_by_name = signer,
    moved_at = now(),
    written_back_at = null
  where id = item
  returning * into i;

  return i;
end;
$$;

revoke execute on function public.move_collection_item(uuid, text) from public, anon;
grant execute on function public.move_collection_item(uuid, text) to authenticated;

-- The sync wrote these moves into the agents' files (the engine only). Each names its row, the move's
-- time and the stage the file has now: [{"row": "…", "at": "…", "stage": "activo"}]. The move written
-- is marked. One made again while the sync wrote now starts from the stage the file has (and goes, if
-- it went back there); one taken back meanwhile becomes a move back from it, so neither is taken for
-- the agent's on the next read. Either way the collection is read again on the next sync, so whatever
-- else reached the file meanwhile (a chat agent's write) shows.
create function public.mark_collection_moves_written(moves jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m jsonb;
  i public.collection_items;
  written text;
begin
  for m in select value from jsonb_array_elements(moves) loop
    select * into i from public.collection_items where id = (m->>'row')::uuid for update;
    if not found then
      continue;
    end if;
    written := m->>'stage';
    if i.moved_at = (m->>'at')::timestamptz then
      update public.collection_items set written_back_at = now() where id = i.id;
    elsif i.moved_to is null then
      -- Taken back: `stage` is still what the file had before; the file has `written` now.
      if written is distinct from i.stage then
        update public.collection_items set
          moved_to = i.stage, moved_from = written, moved_by = null, moved_by_name = null, moved_at = now(), written_back_at = null
        where id = i.id;
      end if;
    elsif i.written_back_at is null then
      if i.moved_to = written then
        update public.collection_items set
          moved_to = null, moved_from = null, moved_by = null, moved_by_name = null, moved_at = null
        where id = i.id;
      else
        update public.collection_items set moved_from = written where id = i.id;
      end if;
    end if;
    update public.collections set sha = '' where id = i.collection_id;
  end loop;
end;
$$;

revoke execute on function public.mark_collection_moves_written(jsonb) from public, anon, authenticated;
grant execute on function public.mark_collection_moves_written(jsonb) to service_role;
