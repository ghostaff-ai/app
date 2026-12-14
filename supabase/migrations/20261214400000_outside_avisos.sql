-- A system of the company's own fires an agent's aviso (ordago-notices-off-telegram.md, Álvaro 2026-12-14): Órdago's
-- monitoring says the app is crashing, and Desarrollo's «Fallo grave» reaches whoever wants it, with no model run.
--
-- - answer_keys take one more scope, `aviso:<agent id>/<aviso key>`: the same owner's keys, kept and revoked the same
--   way. A key fires only the avisos its scope names, and one that only reads fires none.
-- - outside_avisos: the events already posted, so a sender that retries posts once.
-- - fire_outside_aviso: the engine's only, for POST /avisos. Posts in the agent's chat, saying which system sent it, and
--   leaves the push to messages_take_ping and messages_notify, as for an aviso the agent fires. Quiet: no push.

create or replace function public.create_answer_key(target_org uuid, key_name text, key_scope text[])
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
      or exists (select 1 from public.agent_avisos v where v.org_id = target_org and entry = 'aviso:' || v.agent_id || '/' || v.key)
    ) then
      raise exception 'a key reads decisions or a tray of this organisation''s agents, or fires one of their avisos' using errcode = '22023';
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

create table public.outside_avisos (
  -- Its own id, not the four columns below: with both foreign keys in the primary key the API takes this for a join
  -- table and refuses every query that embeds an organisation's agents.
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  aviso_key text not null,
  -- The sender's own name for what happened: the same one twice is the same event, sent again.
  event text not null check (length(event) between 1 and 200),
  key_id uuid references public.answer_keys (id) on delete set null,
  message_id uuid references public.messages (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint outside_avisos_once unique (org_id, agent_id, aviso_key, event)
);

create index outside_avisos_agent on public.outside_avisos (agent_id);
create index outside_avisos_key on public.outside_avisos (key_id);
create index outside_avisos_message on public.outside_avisos (message_id);

-- Bookkeeping of the engine's: people read the message in the chat.
alter table public.outside_avisos enable row level security;
revoke all on public.outside_avisos from anon, authenticated;

/**
 * Posts an event of an outside system in the agent's chat and fires the aviso (or, `quiet`, pushes nobody). The message's
 * id; null when that event was already posted. Refused (42501) when the key is revoked or its scope doesn't name an
 * aviso the agent still has.
 */
create function public.fire_outside_aviso(with_key uuid, target_agent uuid, aviso text, event_id text, words text, quiet boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  k public.answer_keys;
  posted uuid;
begin
  select * into k from public.answer_keys x where x.id = with_key and x.revoked_at is null;
  if not found
     or not ('aviso:' || target_agent || '/' || aviso = any (k.scope))
     or not exists (select 1 from public.agent_avisos v where v.org_id = k.org_id and v.agent_id = target_agent and v.key = aviso) then
    raise exception 'this key does not fire that aviso' using errcode = '42501';
  end if;
  if words is null or length(trim(words)) not between 1 and 4000 then
    raise exception 'an aviso says 1 to 4000 characters' using errcode = '22023';
  end if;

  -- One transaction with the message: an event is marked posted only if it was.
  insert into public.outside_avisos (org_id, agent_id, aviso_key, event, key_id)
  values (k.org_id, target_agent, aviso, event_id, k.id)
  on conflict do nothing;
  if not found then
    return null;
  end if;

  -- The level is ours: one written in the sender's words is taken out.
  posted := public.post_to_agent_chat(
    target_agent,
    'Aviso automático de «' || regexp_replace(k.name, '</?(nivel|aviso)>', '', 'gi') || '»' || E'\n\n'
      || trim(regexp_replace(words, '</?(nivel|aviso)>', '', 'gi')) || E'\n\n'
      || case when quiet then '<nivel>informa</nivel>' else '<aviso>' || aviso || '</aviso>' end
  );
  update public.outside_avisos o set message_id = posted
  where o.org_id = k.org_id and o.agent_id = target_agent and o.aviso_key = aviso and o.event = event_id;
  update public.answer_keys x set last_used_at = now() where x.id = k.id;
  return posted;
end;
$$;

revoke execute on function public.fire_outside_aviso(uuid, uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.fire_outside_aviso(uuid, uuid, text, text, text, boolean) to service_role;
