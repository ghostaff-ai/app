-- A bank's session and a broker's login live in the vault (bankSecretName, loginSecretName and
-- pendingLoginSecretName, apps/engine/src/vault.ts), the row that leads to each in the database: a
-- bank's or Trade Republic's row of `connections` (method `psd2` or `login`, 20261211000000), a login
-- in progress's row of `connection_attempts` (20261211200000). An organisation deleted whole takes those
-- rows with it (on delete cascade), and nothing removed the secrets: a session at the bank, a phone and a
-- PIN left in the vault with nothing to read them (personal-finance.md, final review). The same for a
-- secret written whose row then failed to be written.
--
-- Each such row that goes queues its secret here, and the engine queues one before it writes a secret
-- (connectionSecretOrphans.ts); the engine's minute tick removes from the vault the secrets nothing still
-- uses, and forgets the rest. In use: a bank while a `psd2` row of its organisation names it (by `hint`,
-- as the vault's name hashes it: trimmed, lower case), a login while its provider's `login` row is there,
-- a login in progress while its `connection_attempts` row is. The engine's alone: row-level security on
-- and no policy. No foreign key to the organisation, so the queue outlives an organisation deleted whole.
create table public.connection_secret_orphans (
  org_id uuid not null,
  kind text not null check (kind in ('bank', 'login', 'login-pending')),
  -- The bank's name, the broker's provider, or the login in progress's state: what the vault's name is made of.
  key text not null,
  queued_at timestamptz not null default now(),
  primary key (org_id, kind, key)
);

alter table public.connection_secret_orphans enable row level security;
revoke all on public.connection_secret_orphans from anon, authenticated;

create function public.queue_connection_secret()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'connections' then
    if old.kind = 'account' and old.method = 'psd2' and old.hint is not null then
      insert into public.connection_secret_orphans (org_id, kind, key) values (old.org_id, 'bank', old.hint)
      on conflict do nothing;
    elsif old.kind = 'account' and old.method = 'login' then
      insert into public.connection_secret_orphans (org_id, kind, key) values (old.org_id, 'login', old.provider)
      on conflict do nothing;
    end if;
  elsif old.provider = 'traderepublic' then
    insert into public.connection_secret_orphans (org_id, kind, key) values (old.org_id, 'login-pending', old.state)
    on conflict do nothing;
  end if;
  return old;
end;
$$;

create trigger connections_queue_connection_secret
  after delete on public.connections
  for each row execute function public.queue_connection_secret();

create trigger connection_attempts_queue_connection_secret
  after delete on public.connection_attempts
  for each row execute function public.queue_connection_secret();

revoke execute on function public.queue_connection_secret() from public, anon, authenticated;

-- Up to `max_rows` secrets queued before `queued_before` that nothing uses any more, oldest first, for the
-- engine to remove from the vault and then delete from the queue (sweepConnectionSecrets). The engine asks
-- only for those queued a while ago: a connect under way (its secret queued and written, its row not yet)
-- has finished by then. The queued ones in use are forgotten here, whatever their age: whatever removes
-- their row later queues them again. The queue stays small, so the comparisons need no index.
create function public.connection_secret_orphans_due(max_rows integer, queued_before timestamptz)
returns table (org_id uuid, kind text, key text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.connection_secret_orphans q
  where (q.kind = 'bank' and exists (
          select 1 from public.connections c
          where c.org_id = q.org_id and c.kind = 'account' and c.method = 'psd2' and lower(trim(c.hint)) = lower(trim(q.key))))
     or (q.kind = 'login' and exists (
          select 1 from public.connections c
          where c.org_id = q.org_id and c.kind = 'account' and c.method = 'login' and c.provider = q.key))
     or (q.kind = 'login-pending' and exists (
          select 1 from public.connection_attempts a where a.org_id = q.org_id and a.state = q.key));
  return query
    select q.org_id, q.kind, q.key from public.connection_secret_orphans q
    where q.queued_at < queued_before
    order by q.queued_at, q.kind, q.key
    limit greatest(max_rows, 0);
end;
$$;

revoke execute on function public.connection_secret_orphans_due(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.connection_secret_orphans_due(integer, timestamptz) to service_role;
