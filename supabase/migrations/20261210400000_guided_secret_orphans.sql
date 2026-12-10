-- A guided access's credential lives in the vault under its guide's id
-- (guidedSecretName, apps/engine/src/vault.ts). Deleting an agent, a thread, a
-- message or the whole organisation takes its guides and guided connections
-- with it (on delete cascade), and nothing removed the credential: it stayed in
-- the vault with nothing left to read it (guided-access.md, review follow-ups).
--
-- Each guide or guided connection that goes, or an access that a later guide
-- replaces, queues its guide's id here; the engine's minute tick removes from
-- the vault the credentials nothing still uses, and forgets the rest (a guide's
-- message deleted while its access lives on keeps the credential the access
-- reads). A credential is in use while a guided connection names it, or while
-- its guide is open or checked (a check writing it, an owner yet to approve).
-- The engine's alone: row-level security on and no policy. No foreign key to
-- the organisation, so the queue outlives an organisation deleted whole.
create table public.guided_secret_orphans (
  org_id uuid not null,
  -- Text, as a guided connection keeps it in `settings` (a value that is not a
  -- uuid must not abort the delete that queues it).
  guide_id text not null,
  queued_at timestamptz not null default now(),
  primary key (org_id, guide_id)
);

alter table public.guided_secret_orphans enable row level security;
revoke all on public.guided_secret_orphans from anon, authenticated;

create function public.queue_guided_secret_of_guide()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.guided_secret_orphans (org_id, guide_id)
  values (old.org_id, old.id::text)
  on conflict do nothing;
  return old;
end;
$$;

create trigger guides_queue_secret
  after delete on public.guides
  for each row execute function public.queue_guided_secret_of_guide();

create function public.queue_guided_secret_of_connection()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.kind = 'guided' and jsonb_typeof(old.settings -> 'guideId') = 'string' then
    insert into public.guided_secret_orphans (org_id, guide_id)
    values (old.org_id, old.settings ->> 'guideId')
    on conflict do nothing;
  end if;
  return old;
end;
$$;

create trigger connections_queue_guided_secret
  after delete on public.connections
  for each row execute function public.queue_guided_secret_of_connection();

-- An access replaced by a later guide for the same agent and app names the new
-- guide; the old credential is queued too, in case its removal in the engine failed.
create trigger connections_queue_replaced_guided_secret
  after update of settings on public.connections
  for each row
  when (old.settings ->> 'guideId' is distinct from new.settings ->> 'guideId')
  execute function public.queue_guided_secret_of_connection();

revoke execute on function public.queue_guided_secret_of_guide() from public, anon, authenticated;
revoke execute on function public.queue_guided_secret_of_connection() from public, anon, authenticated;

-- Up to `max_rows` credentials queued before `queued_before` that nothing
-- uses any more, oldest first, for the engine to remove from the vault and
-- then delete from the queue (sweepGuidedSecrets, apps/engine/src/guides.ts).
-- The engine asks only for those queued a while ago: a grant already under way
-- when its guide went (the guide read, the vault written, the access not yet
-- inserted) has finished by then, so a credential an access is about to read
-- is never due. The queued ones still in use are forgotten here, whatever their
-- age: whatever removes that guide or connection later queues it again (a
-- guide that leaves `checked` without being deleted holds its credential only
-- when it ends in an access, which queues it when it goes). The queue stays
-- small (deleted guides), so the text comparisons need no index.
create function public.guided_secret_orphans_due(max_rows integer, queued_before timestamptz)
returns table (org_id uuid, guide_id text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.guided_secret_orphans q
  where exists (select 1 from public.guides g where g.id::text = q.guide_id and g.status in ('open', 'checked'))
     or exists (
       select 1 from public.connections c
       where c.kind = 'guided' and c.org_id = q.org_id and c.settings ->> 'guideId' = q.guide_id
     );
  return query
    select q.org_id, q.guide_id from public.guided_secret_orphans q
    where q.queued_at < queued_before
    order by q.queued_at, q.guide_id
    limit greatest(max_rows, 0);
end;
$$;

revoke execute on function public.guided_secret_orphans_due(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.guided_secret_orphans_due(integer, timestamptz) to service_role;
