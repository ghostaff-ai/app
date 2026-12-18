-- Trays where each person answers for themselves (docs/plans/ready/tray-answers-per-person.md): a tray file with
-- `cada_uno: true` asks every person for their own answer to each item, and an item goes on waiting for whoever
-- hasn't answered it. The agent, not Ghostaff, takes it out of the tray.
--
-- - trays.each_person: the file's `cada_uno`, written by the sync.
-- - tray_item_answers: one person's answer to one item of such a tray, a row each, read as tray_items are; the
--   item's own single answer stays empty. The sync writes each into the file's `respuestas` and marks it written back.
-- - my_waiting_tray_items: the items waiting for the caller: an ordinary tray's that nobody answered, and an
--   each-person tray's that the caller hasn't.
-- - answer_tray_item, unanswer_tray_item: as 20261212700000_answers_record.sql's, the same calls and the same
--   refusals, taking and taking back the caller's own answer in an each-person tray.
-- - autonomy_streaks: as 20261213350000_autonomy_streaks.sql's, never counting an each-person tray: a person
--   marking a notice seen is not a yes to the agent.

alter table public.trays add column each_person boolean not null default false;

-- What tray_item_answers points at, so an answer is always in its item's organisation and agent.
alter table public.tray_items add constraint tray_items_id_org_agent unique (id, org_id, agent_id);

create table public.tray_item_answers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  tray_item_id uuid not null,
  agent_id uuid not null,
  -- The id of one of the tray's actions, a note, who and when.
  answer text not null,
  answer_note text check (length(answer_note) <= 2000),
  answered_by uuid not null references auth.users (id) on delete cascade,
  answered_by_name text,
  answered_at timestamptz not null default now(),
  -- When it reached the agent's file; until then its person may take it back.
  written_back_at timestamptz,
  unique (tray_item_id, answered_by),
  foreign key (tray_item_id, org_id, agent_id) references public.tray_items (id, org_id, agent_id) on delete cascade
);

create index tray_item_answers_by on public.tray_item_answers (answered_by);
create index tray_item_answers_pending on public.tray_item_answers (org_id) where written_back_at is null;

alter table public.tray_item_answers enable row level security;

create policy "who may see an agent reads each person's answers to its trays"
  on public.tray_item_answers for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

revoke insert, update, delete, truncate on public.tray_item_answers from anon, authenticated;
grant select on public.tray_item_answers to authenticated;

-- The caller's row-level security on tray_items, trays and tray_item_answers applies.
create view public.my_waiting_tray_items with (security_invoker = true) as
select i.*
from public.tray_items i
join public.trays t on t.id = i.tray_id
where (not t.each_person and i.answer is null)
   or (t.each_person and not exists (
         select 1 from public.tray_item_answers a where a.tray_item_id = i.id and a.answered_by = auth.uid()));

revoke all on public.my_waiting_tray_items from anon, authenticated;
grant select on public.my_waiting_tray_items to authenticated;

/**
 * As 20261212700000_answers_record.sql's. In an each-person tray the answer is the caller's own, a row of
 * tray_item_answers, and the item is returned as the caller now sees it, carrying that answer.
 */
create or replace function public.answer_tray_item(item uuid, action text, note text default null)
returns public.tray_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.tray_items;
  mine public.tray_item_answers;
  per_person boolean;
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
  select t.each_person into per_person from public.trays t where t.id = i.tray_id;
  if (not per_person and i.answer is not null)
     or (per_person and exists (select 1 from public.tray_item_answers a where a.tray_item_id = i.id and a.answered_by = auth.uid())) then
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

  if per_person then
    insert into public.tray_item_answers (org_id, tray_item_id, agent_id, answer, answer_note, answered_by, answered_by_name, answered_at)
    values (i.org_id, i.id, i.agent_id, action, nullif(trim(note), ''), auth.uid(), signer, now())
    returning * into mine;

    i.answer := mine.answer;
    i.answer_note := mine.answer_note;
    i.answered_by := mine.answered_by;
    i.answered_by_name := mine.answered_by_name;
    i.answered_at := mine.answered_at;
    i.written_back_at := mine.written_back_at;
  else
    update public.tray_items set
      answer = action,
      answer_note = nullif(trim(note), ''),
      answered_by = auth.uid(),
      answered_by_name = signer,
      answered_at = now(),
      written_back_at = null
    where id = item
    returning * into i;
  end if;

  insert into public.answers (org_id, agent_id, source, tray, item, action, note, answered_by, answered_by_name, answered_at)
  select i.org_id, i.agent_id, 'tray', t.name, i.item_id, i.answer, i.answer_note, i.answered_by, i.answered_by_name, i.answered_at
  from public.trays t where t.id = i.tray_id;

  return i;
end;
$$;

/**
 * As 20261212700000_answers_record.sql's. In an each-person tray the answer taken back is the caller's own;
 * another person's answer is refused as in an ordinary tray, and the item is returned waiting for the caller.
 */
create or replace function public.unanswer_tray_item(item uuid)
returns public.tray_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.tray_items;
  before public.tray_items;
  mine public.tray_item_answers;
  per_person boolean;
begin
  select * into i from public.tray_items where id = item for update;
  if not found or public.agent_level(i.agent_id) = 'none' then
    raise exception 'tray item not found' using errcode = 'P0002';
  end if;
  select t.each_person into per_person from public.trays t where t.id = i.tray_id;

  if per_person then
    select * into mine from public.tray_item_answers a where a.tray_item_id = i.id and a.answered_by = auth.uid() for update;
    if not found then
      if exists (select 1 from public.tray_item_answers a where a.tray_item_id = i.id) then
        raise exception 'only who answered can take it back' using errcode = '42501';
      end if;
      raise exception 'tray item not answered' using errcode = '22023';
    end if;
    if mine.written_back_at is not null then
      raise exception 'the agent already has the answer' using errcode = '22023';
    end if;

    delete from public.tray_item_answers where id = mine.id;

    update public.answers a set undone_at = now()
    from public.trays t
    where t.id = i.tray_id
      and a.source = 'tray' and a.org_id = i.org_id and a.agent_id = i.agent_id
      and a.tray = t.name and a.item = i.item_id
      and a.answered_by = mine.answered_by and a.answered_at = mine.answered_at and a.undone_at is null;

    i.answer := null;
    i.answer_note := null;
    i.answered_by := null;
    i.answered_by_name := null;
    i.answered_at := null;
    i.written_back_at := null;
    return i;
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

/** As 20261213350000_autonomy_streaks.sql's, never counting a tray where each person answers for themselves. */
create or replace function public.autonomy_streaks(target_org uuid, streak integer)
returns table (agent_id uuid, kind text, title text, level text, yes text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, k.kind, k.title, s.level, coalesce(t.actions -> 0 ->> 'label', 'OK')
  from public.agents a
  cross join lateral public.agent_kinds(a.id) k
  left join public.agent_autonomy s on s.agent_id = a.id and s.kind = k.kind
  left join public.trays t on t.agent_id = a.id and 'tray:' || t.name = k.kind
  cross join lateral (
    select count(*) as n, bool_and(l.plain) as plain
    from (
      select x.plain
      from (
        select d.answered_at, d.answer = 'ok' and nullif(trim(d.answer_note), '') is null as plain
        from public.decisions d
        where d.agent_id = a.id and 'decision:' || d.kind = k.kind and d.answer is not null
        union all
        select w.answered_at, w.action = t.actions -> 0 ->> 'id' and nullif(trim(w.note), '') is null
        from public.answers w
        where w.org_id = a.org_id and w.agent_id = a.id and w.source = 'tray' and w.tray = t.name and w.undone_at is null
          and (t.created_at is null or w.answered_at > t.created_at)
      ) x
      where s.updated_at is null or x.answered_at > s.updated_at
      -- The record keeps minutes: of two answers in the same one, the one that breaks the streak goes first.
      order by x.answered_at desc, x.plain
      limit streak
    ) l
  ) latest
  where a.org_id = target_org
    and not a.is_main
    and s.level is distinct from 'alone'
    and t.each_person is not true
    and latest.n = streak
    and latest.plain
  order by a.id, k.kind;
$$;
