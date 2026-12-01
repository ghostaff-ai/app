-- Ghostaff in WhatsApp (docs/plans/ongoing/whatsapp-instagram-channels.md, PR 1): one Ghostaff number
-- for everyone, and a person's own WhatsApp linked to them once, with a code the app hands them. What
-- they forward there lands in their main agent's chat. These rows are a person's, like `profiles`, not
-- an organisation's: the person reads and removes their own link; only the engine links, from what Meta
-- tells it about the sender.

create table public.channel_links (
  user_id uuid not null references auth.users (id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'instagram')),
  -- The phone in E.164 («+34600111222»), or the Instagram-scoped id.
  external_id text not null check (length(external_id) between 1 and 64),
  -- Where what they send goes; null is the person's own default (their personal space).
  space_id uuid references public.organizations (id) on delete set null,
  linked_at timestamptz not null default now(),
  primary key (user_id, channel),
  unique (channel, external_id)
);

alter table public.channel_links enable row level security;
create policy "a person reads their own links" on public.channel_links
  for select to authenticated using (user_id = auth.uid());
revoke all on table public.channel_links from anon, authenticated;
grant select on table public.channel_links to authenticated;
grant select, insert, update, delete on table public.channel_links to service_role;

-- One live code per person and channel, for 15 minutes. Nobody but the engine reads them.
create table public.channel_link_codes (
  code text primary key check (code ~ '^[A-Z2-9]{6}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'instagram')),
  expires_at timestamptz not null,
  unique (user_id, channel)
);

alter table public.channel_link_codes enable row level security;
revoke all on table public.channel_link_codes from anon, authenticated;
grant select, insert, update, delete on table public.channel_link_codes to service_role;

-- Meta's message ids already handled: a webhook Meta sends twice is stored once. No content is kept here.
create table public.channel_messages (
  channel text not null check (channel in ('whatsapp', 'instagram')),
  external_message_id text not null check (length(external_message_id) between 1 and 256),
  received_at timestamptz not null default now(),
  primary key (channel, external_message_id)
);

alter table public.channel_messages enable row level security;
revoke all on table public.channel_messages from anon, authenticated;
grant select, insert, update, delete on table public.channel_messages to service_role;

-- A new code for the caller: six characters from an alphabet without look-alikes (no 0/O, 1/I), valid
-- for 15 minutes. It replaces the caller's previous code for that channel; expired ones go on the way.
create function public.start_channel_link(channel text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea;
  new_code text;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if channel is null or channel not in ('whatsapp', 'instagram') then
    raise exception 'unknown channel' using errcode = '22023';
  end if;

  delete from public.channel_link_codes c where c.expires_at < now();
  delete from public.channel_link_codes c where c.user_id = auth.uid() and c.channel = start_channel_link.channel;

  loop
    -- A v4 uuid's first six bytes are random; 256 is a multiple of 32, so each character is uniform.
    bytes := uuid_send(gen_random_uuid());
    new_code := '';
    for i in 0..5 loop
      new_code := new_code || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
    end loop;
    begin
      insert into public.channel_link_codes (code, user_id, channel, expires_at)
      values (new_code, auth.uid(), start_channel_link.channel, now() + interval '15 minutes');
      return new_code;
    exception when unique_violation then
      -- Another person's live code: draw again.
    end;
  end loop;
end;
$$;

revoke execute on function public.start_channel_link(text) from public, anon;
grant execute on function public.start_channel_link(text) to authenticated;

-- The person disconnects their own WhatsApp or Instagram.
create function public.remove_channel_link(channel text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.channel_links l where l.user_id = auth.uid() and l.channel = remove_channel_link.channel;
$$;

revoke execute on function public.remove_channel_link(text) from public, anon;
grant execute on function public.remove_channel_link(text) to authenticated;

-- The engine, when a live code arrives from a sender: in one statement it spends the code, takes the
-- sender away from whoever had them before (the newest code wins: its owner holds both the account and
-- the phone) and links them to the code's owner, replacing that person's previous one. The owner, or
-- null when the code is unknown, expired or for another channel.
create function public.link_channel(code text, channel text, external_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  linked_user uuid;
begin
  delete from public.channel_link_codes c
  where c.code = upper(trim(link_channel.code)) and c.channel = link_channel.channel and c.expires_at >= now()
  returning c.user_id into linked_user;
  if linked_user is null then
    return null;
  end if;

  delete from public.channel_links l
  where l.channel = link_channel.channel and l.external_id = link_channel.external_id and l.user_id <> linked_user;
  insert into public.channel_links (user_id, channel, external_id)
  values (linked_user, link_channel.channel, link_channel.external_id)
  on conflict on constraint channel_links_pkey do update set external_id = excluded.external_id, linked_at = now();
  return linked_user;
end;
$$;

revoke execute on function public.link_channel(text, text, text) from public, anon, authenticated;
grant execute on function public.link_channel(text, text, text) to service_role;
