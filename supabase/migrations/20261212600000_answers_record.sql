-- A person's answers, kept for good, and keys a customer's own system reads them with
-- (approvals-and-autonomy.md PR 1, Álvaro 2026-12-12). A decision's or a tray item's row holds only the
-- answer it waits on: the sync clears it when the agent asks again, and drops the item when it leaves
-- the file. The proof that a person said yes lives here instead, written by the same functions that take
-- the answer, never by the sync, and never rewritten: taking an answer back marks its row undone.
--
-- - answers: one row per answer given in the app, to a decision or a tray item, with stable keys (the
--   decision's id and record id; the tray's name and the item's id in its file) that outlive the rows.
-- - answer_keys: read-only keys an owner makes for a system outside Ghostaff (Órdago's reels publisher):
--   only their sha-256 is kept; the engine's GET /answers reads with one, within its scope.
-- - answer_tray_item, unanswer_tray_item, answer_decision, unanswer_decision: as their newest versions,
--   writing the row in the same call.
-- - answers_backfill: brings in the answers on rows that `answers` lacks, once, here.

create table public.answers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid references public.agents (id) on delete set null,
  source text not null check (source in ('decision', 'tray')),
  decision_id uuid,
  record_id text,
  tray text,
  item text,
  -- The tray's action id; for a decision its option id, or ok / no when it has no options.
  action text not null,
  -- A decision's ok or no.
  answer text check (answer in ('ok', 'no')),
  note text check (length(note) <= 2000),
  -- A rule's text, as the person signed it.
  answer_text text check (length(answer_text) <= 2000),
  answered_by uuid references auth.users (id) on delete set null,
  answered_by_name text,
  answered_at timestamptz not null,
  undone_at timestamptz,
  -- When it last changed, given or taken back: what GET /answers pages by.
  changed_at timestamptz generated always as (greatest(answered_at, coalesce(undone_at, answered_at))) stored,
  constraint answers_source_keys check (
    (source = 'decision' and decision_id is not null and tray is null and item is null)
    or (source = 'tray' and tray is not null and item is not null and decision_id is null)
  )
);

create index answers_org_time on public.answers (org_id, answered_at desc);
create index answers_org_changed on public.answers (org_id, changed_at, id);
create index answers_tray_item on public.answers (org_id, agent_id, tray, item) where source = 'tray';
create index answers_decision on public.answers (decision_id) where source = 'decision';

alter table public.answers enable row level security;

-- A decision without an agent is every member's, as the decision is; a tray answer whose agent was removed
-- is nobody's in the app (it was never every member's).
create policy "members read answers of the agents they may see"
  on public.answers for select to authenticated
  using (
    public.is_member(org_id)
    and ((source = 'decision' and agent_id is null) or (agent_id is not null and public.agent_level(agent_id) <> 'none'))
  );

revoke insert, update, delete on public.answers from anon, authenticated;
grant select on public.answers to authenticated;

/** The answers given in the app and still on their rows, that `answers` lacks: run once here; safe to run again. */
create function public.answers_backfill()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  trays_added integer;
  decisions_added integer;
begin
  insert into public.answers (org_id, agent_id, source, tray, item, action, note, answered_by, answered_by_name, answered_at)
  select i.org_id, i.agent_id, 'tray', t.name, i.item_id, i.answer, i.answer_note, i.answered_by, i.answered_by_name, i.answered_at
  from public.tray_items i join public.trays t on t.id = i.tray_id
  where i.answer is not null and i.answered_at is not null
    and not exists (
      select 1 from public.answers a
      where a.source = 'tray' and a.org_id = i.org_id and a.agent_id = i.agent_id and a.tray = t.name and a.item = i.item_id
        and a.answered_at = i.answered_at
    );
  get diagnostics trays_added = row_count;

  insert into public.answers (org_id, agent_id, source, decision_id, record_id, action, answer, note, answer_text, answered_by, answered_by_name, answered_at)
  select d.org_id, d.agent_id, 'decision', d.id, d.record_id, coalesce(d.answer_option, d.answer), d.answer, d.answer_note, d.answer_text,
         d.answered_by, d.answered_by_name, d.answered_at
  from public.decisions d
  where d.answer is not null and d.answered_at is not null and d.answer_source = 'app'
    and not exists (select 1 from public.answers a where a.source = 'decision' and a.decision_id = d.id and a.answered_at = d.answered_at);
  get diagnostics decisions_added = row_count;

  return trays_added + decisions_added;
end;
$$;

revoke execute on function public.answers_backfill() from public, anon, authenticated;

select public.answers_backfill();

-- Keys ------------------------------------------------------------------------------------

create table public.answer_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  -- 'decisions', or 'tray:<agent id>/<tray name>'.
  scope text[] not null check (cardinality(scope) between 1 and 20),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index answer_keys_org on public.answer_keys (org_id);

-- Nobody reads the table from the app, not even its hashes: owners list their keys through list_answer_keys.
alter table public.answer_keys enable row level security;
revoke all on public.answer_keys from anon, authenticated;

/** A new read key for the organisation's answers within `key_scope`; its plain text is returned once, never kept. */
create function public.create_answer_key(target_org uuid, key_name text, key_scope text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry text;
  plain text;
begin
  if target_org is null or not public.is_owner(target_org) then
    raise exception 'only an owner makes a read key' using errcode = '42501';
  end if;
  if key_name is null or length(trim(key_name)) not between 1 and 80 then
    raise exception 'a key has a name of up to 80 characters' using errcode = '22023';
  end if;
  if key_scope is null or cardinality(key_scope) not between 1 and 20 then
    raise exception 'a key reads 1 to 20 things' using errcode = '22023';
  end if;
  foreach entry in array key_scope loop
    if entry is null or not (
      entry = 'decisions'
      or (entry ~ '^tray:[0-9a-f-]{36}/[a-z0-9][a-z0-9-]{0,59}$'
          and exists (select 1 from public.agents a where a.org_id = target_org and a.id::text = substring(entry from 6 for 36)))
    ) then
      raise exception 'a key reads decisions or a tray of this organisation''s agents' using errcode = '22023';
    end if;
  end loop;
  if (select count(*) from public.answer_keys k where k.org_id = target_org and k.revoked_at is null) >= 20 then
    raise exception 'at most 20 live keys' using errcode = '22023';
  end if;

  plain := 'gak_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.answer_keys (org_id, name, key_hash, scope, created_by)
  values (target_org, trim(key_name), encode(sha256(convert_to(plain, 'UTF8')), 'hex'),
          (select array_agg(distinct e order by e) from unnest(key_scope) e), auth.uid());
  return plain;
end;
$$;

revoke execute on function public.create_answer_key(uuid, text, text[]) from public, anon;
grant execute on function public.create_answer_key(uuid, text, text[]) to authenticated;

/** A key stops working at once. Its row stays, revoked, so the list says what was made and when. */
create function public.revoke_answer_key(key_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
begin
  select k.org_id into target_org from public.answer_keys k where k.id = key_id for update;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner revokes a read key' using errcode = '42501';
  end if;
  update public.answer_keys set revoked_at = coalesce(revoked_at, now()) where id = key_id;
end;
$$;

revoke execute on function public.revoke_answer_key(uuid) from public, anon;
grant execute on function public.revoke_answer_key(uuid) to authenticated;

/** An organisation's keys, for its owners: never the hash. */
create function public.list_answer_keys(target_org uuid)
returns table (id uuid, name text, scope text[], created_by_name text, created_at timestamptz, last_used_at timestamptz, revoked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if target_org is null or not public.is_owner(target_org) then
    raise exception 'only an owner reads the read keys' using errcode = '42501';
  end if;
  return query
    select k.id, k.name, k.scope,
           (select m.display_name from public.memberships m where m.org_id = k.org_id and m.user_id = k.created_by),
           k.created_at, k.last_used_at, k.revoked_at
    from public.answer_keys k
    where k.org_id = target_org
    order by k.revoked_at is not null, k.created_at desc;
end;
$$;

revoke execute on function public.list_answer_keys(uuid) from public, anon;
grant execute on function public.list_answer_keys(uuid) to authenticated;

-- The functions that take an answer ------------------------------------------------------------

/** As 20261212500000_tray_note_action.sql's, keeping the answer in `answers`. */
create or replace function public.answer_tray_item(item uuid, action text, note text default null)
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
  if nullif(trim(coalesce(note, '')), '') is null and exists (
    select 1 from public.trays t, jsonb_array_elements(t.actions) a
    where t.id = i.tray_id and a->>'id' = action and a->'needsNote' = 'true'::jsonb
  ) then
    raise exception 'this answer needs a note' using errcode = '22023';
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

  insert into public.answers (org_id, agent_id, source, tray, item, action, note, answered_by, answered_by_name, answered_at)
  select i.org_id, i.agent_id, 'tray', t.name, i.item_id, i.answer, i.answer_note, i.answered_by, i.answered_by_name, i.answered_at
  from public.trays t where t.id = i.tray_id;

  return i;
end;
$$;

/** As 20261209950000_trays.sql's, marking the kept answer undone. */
create or replace function public.unanswer_tray_item(item uuid)
returns public.tray_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.tray_items;
  before public.tray_items;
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
  before := i;

  update public.tray_items set
    answer = null,
    answer_note = null,
    answered_by = null,
    answered_by_name = null,
    answered_at = null
  where id = item
  returning * into i;

  update public.answers a set undone_at = now()
  from public.trays t
  where t.id = before.tray_id
    and a.source = 'tray' and a.org_id = before.org_id and a.agent_id = before.agent_id
    and a.tray = t.name and a.item = before.item_id
    and a.answered_at = before.answered_at and a.undone_at is null;

  return i;
end;
$$;

/** As 20261126100000_decision_options.sql's, keeping the answer in `answers`. */
create or replace function public.answer_decision(
  decision_id uuid,
  answer text default null,
  note text default null,
  signed_text text default null,
  option_id text default null
)
returns public.decisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  signer text;
  chosen_answer text := answer;
  chosen_option text := nullif(trim(option_id), '');
begin
  select * into d from public.decisions where id = decision_id for update;
  if not found or not public.is_member(d.org_id) then
    -- Same error either way: a non-member learns nothing about the row.
    raise exception 'decision not found' using errcode = 'P0002';
  end if;

  if chosen_option is not null then
    if not exists (select 1 from jsonb_array_elements(d.options) o where o->>'id' = chosen_option) then
      raise exception 'not one of the options' using errcode = '22023';
    end if;
    chosen_answer := case when chosen_option = d.recommended_option then 'ok' else 'no' end;
    if answer is not null and answer <> chosen_answer then
      raise exception 'ok is the recommended option, no any other' using errcode = '22023';
    end if;
  elsif jsonb_array_length(d.options) > 0 and chosen_answer = 'ok' then
    chosen_option := d.recommended_option;
  end if;

  if chosen_answer is null or chosen_answer not in ('ok', 'no') then
    raise exception 'answer must be ok or no' using errcode = '22023';
  end if;
  if d.closed_at is not null then
    raise exception 'decision is closed' using errcode = '22023';
  end if;
  if d.answer is not null then
    raise exception 'decision already answered' using errcode = '22023';
  end if;

  if length(coalesce(note, '')) > 2000 or length(coalesce(signed_text, '')) > 2000 then
    raise exception 'note too long' using errcode = '22001';
  end if;
  if nullif(trim(signed_text), '') is not null and d.kind <> 'regla' then
    raise exception 'only a rule carries signed text' using errcode = '22023';
  end if;
  if d.kind = 'regla' and chosen_answer = 'ok' and nullif(trim(signed_text), '') is null then
    raise exception 'a rule is signed with its text' using errcode = '22023';
  end if;

  select m.display_name into signer
  from public.memberships m
  where m.org_id = d.org_id and m.user_id = auth.uid();

  update public.decisions set
    answer = chosen_answer,
    answer_option = chosen_option,
    answered_by = auth.uid(),
    answered_by_name = signer,
    answered_at = now(),
    answer_note = nullif(trim(note), ''),
    answer_text = case when chosen_answer = 'ok' then nullif(trim(signed_text), '') end,
    answer_source = 'app',
    written_back_at = null
  where id = decision_id
  returning * into d;

  insert into public.answers (org_id, agent_id, source, decision_id, record_id, action, answer, note, answer_text, answered_by, answered_by_name, answered_at)
  values (d.org_id, d.agent_id, 'decision', d.id, d.record_id, coalesce(d.answer_option, d.answer), d.answer, d.answer_note, d.answer_text,
          d.answered_by, d.answered_by_name, d.answered_at);

  return d;
end;
$$;

/** As 20261126100000_decision_options.sql's, marking the kept answer undone. */
create or replace function public.unanswer_decision(decision_id uuid)
returns public.decisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  given timestamptz;
begin
  select * into d from public.decisions where id = decision_id for update;
  if not found or not public.is_member(d.org_id) then
    raise exception 'decision not found' using errcode = 'P0002';
  end if;
  if d.answer is null then
    raise exception 'decision not answered' using errcode = '22023';
  end if;
  if d.answer_source <> 'app' or d.written_back_at is not null or d.closed_at is not null then
    raise exception 'the agent already has the answer' using errcode = '22023';
  end if;
  if d.answered_by is distinct from auth.uid() then
    raise exception 'only who answered can take it back' using errcode = '42501';
  end if;
  given := d.answered_at;

  update public.decisions set
    answer = null,
    answer_option = null,
    answered_by = null,
    answered_by_name = null,
    answered_at = null,
    answer_note = null,
    answer_text = null,
    answer_source = null
  where id = decision_id
  returning * into d;

  update public.answers a set undone_at = now()
  where a.source = 'decision' and a.decision_id = d.id and a.answered_at = given and a.undone_at is null;

  return d;
end;
$$;
