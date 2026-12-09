-- Usage data (docs/plans/ongoing/usage-data.md): what people do in the app, never what they
-- write, so Ghostaff's own Producto can learn how the product is used. The app records an
-- event through track_event only; no app role reads or writes the table. The engine exports it
-- to BigQuery each night and keeps 90 days here.
--
-- Content-free by construction: the name and every attribute value are short lowercase
-- identifiers (the catalog in packages/shared/src/usage.ts), so free text can't get in. The
-- person is a pseudonym, a hash of their user id that only this database could link back.

create table public.product_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  actor text not null check (actor ~ '^[0-9a-f]{16}$'),
  name text not null check (name ~ '^[a-z][a-z0-9_]{0,39}$'),
  attrs jsonb not null default '{}'::jsonb check (jsonb_typeof(attrs) = 'object'),
  at timestamptz not null default now()
);

create index product_events_at on public.product_events (at);
create index product_events_recent on public.product_events (org_id, actor, name, at desc);

alter table public.product_events enable row level security;
revoke all on public.product_events from anon, authenticated;

-- A person's pseudonym: the same for them in every organisation and on every day, so the
-- data can say «3 people used it this week» without naming anyone.
create function public.usage_actor(person uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(encode(sha256(convert_to('ghostaff-usage:' || person::text, 'UTF8')), 'hex'), 16)
$$;

revoke execute on function public.usage_actor(uuid) from public, anon, authenticated;

-- Records one event for the caller in an organisation they belong to. The same event from the
-- same person within a minute is recorded once: a screen drawn twice is one visit.
create function public.track_event(target_org uuid, event_name text, event_attrs jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  who text;
  k text;
  v jsonb;
begin
  if me is null or not public.is_member(target_org) then
    raise exception 'not a member of this organisation' using errcode = '42501';
  end if;
  if event_name is null or event_name !~ '^[a-z][a-z0-9_]{0,39}$' then
    raise exception 'an event name is a short lowercase identifier' using errcode = '22023';
  end if;
  if event_attrs is null or jsonb_typeof(event_attrs) <> 'object' then
    raise exception 'attributes are an object' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(event_attrs)) > 4 then
    raise exception 'at most four attributes' using errcode = '22023';
  end if;
  for k, v in select key, value from jsonb_each(event_attrs) loop
    if k !~ '^[a-z][a-z0-9_]{0,39}$' or jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[a-z][a-z0-9_]{0,39}$' then
      raise exception 'attributes are short lowercase identifiers, never free text' using errcode = '22023';
    end if;
  end loop;

  who := public.usage_actor(me);
  insert into public.product_events (org_id, actor, name, attrs)
  select target_org, who, event_name, event_attrs
  where not exists (
    select 1 from public.product_events e
    where e.org_id = target_org and e.actor = who and e.name = event_name and e.attrs = event_attrs
      and e.at > now() - interval '1 minute'
  );
end;
$$;

revoke execute on function public.track_event(uuid, text, jsonb) from public, anon;
grant execute on function public.track_event(uuid, text, jsonb) to authenticated;
