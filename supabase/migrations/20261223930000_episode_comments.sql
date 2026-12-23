-- Comments on an episode (docs/decisions/escuchar.md, decision 8; Álvaro, 2026-12-23): whoever may hear it reads and
-- writes them. A comment keeps the minute it was written at, answers sit one level under it, and @names tag:
--
-- - a person who may hear the episode gets a push that opens the comment;
-- - an agent its author may talk to answers there. Its answer is a comment «working» from the start, written with the
--   one that tags it, so nothing is lost when the engine is not reached: the minute tick finds it. The engine passes
--   the comment on to the agent's own chat, as General does with a mention (general-chat.md, decision 8), and the
--   database copies the short version of whatever the agent answers there.
--
-- The app writes only through add_episode_comment and delete_episode_comment.

create table public.episode_comments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  episode_id uuid not null references public.episodes (id) on delete cascade,
  author_kind text not null check (author_kind in ('person', 'agent')),
  author_user uuid references auth.users (id) on delete set null,
  author_agent uuid references public.agents (id) on delete set null,
  author_name text not null,
  body text not null default '' check (length(body) <= 2000),
  -- The moment it is about, in the audio of `lang`; none on an answer, or when its author took it off.
  at_ms integer check (at_ms >= 0),
  lang text check (lang ~ '^[a-z]{2}$'),
  -- The comment it hangs from; answers to an answer hang from the same one.
  parent_id uuid references public.episode_comments (id) on delete cascade,
  -- On an agent's: the comment that tagged it, the message that was passed on to its chat, and its answer there.
  answers uuid references public.episode_comments (id) on delete cascade,
  passed uuid references public.messages (id) on delete set null,
  answer uuid references public.messages (id) on delete set null,
  state text not null default 'done' check (state in ('working', 'done', 'failed')),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  -- Deleted by its author: its words are gone and its answers stay.
  deleted_at timestamptz,
  check ((author_kind = 'agent') = (answers is not null)),
  unique (answers, author_agent)
);

create index episode_comments_episode on public.episode_comments (episode_id, created_at);
create index episode_comments_passed on public.episode_comments (passed) where passed is not null;
create index episode_comments_working on public.episode_comments (created_at) where state = 'working';

alter table public.episode_comments enable row level security;

create policy "who may hear an episode reads its comments"
  on public.episode_comments for select to authenticated
  using (exists (select 1 from public.episodes e where e.id = episode_id and public.agent_level(e.agent_id) <> 'none'));

revoke insert, update, delete on public.episode_comments from anon, authenticated;
grant select on public.episode_comments to authenticated;

alter publication supabase_realtime add table public.episode_comments;

/**
 * Who a text tags with @ in an organisation: people and agents by name, as the app reads it (splitMentions): any case,
 * after the start or a space, ending where the name does, the longest name first («@Ana María» is not Ana).
 */
create function public.tagged_in(body text, target_org uuid)
returns table (user_id uuid, agent_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  who record;
  rest text := coalesce(body, '');
  pattern text;
begin
  for who in
    select lower(trim(x.name)) as name, array_agg(x.u) filter (where x.u is not null) as users, array_agg(x.a) filter (where x.a is not null) as agents
    from (
      select m.display_name as name, m.user_id as u, null::uuid as a from public.memberships m where m.org_id = target_org
      union all
      select g.name, null, g.id from public.agents g where g.org_id = target_org
    ) x
    where nullif(trim(x.name), '') is not null
    group by 1
    order by length(lower(trim(x.name))) desc
  loop
    pattern := '(^|\s)@' || regexp_replace(who.name, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '(?![[:alnum:]_])';
    if rest ~* pattern then
      rest := regexp_replace(rest, pattern, '\1', 'gi');
      return query
        select u, null::uuid from unnest(who.users) u
        union all
        select null::uuid, a from unnest(who.agents) a;
    end if;
  end loop;
end;
$$;
revoke execute on function public.tagged_in(text, uuid) from public, anon, authenticated;

/** Where a tap on a push about a comment goes: its episode's player, at the comment. */
create function public.comment_route(c public.episode_comments)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select '/programa/' || e.program_id || '?episodio=' || e.id || '&comentario=' || c.id from public.episodes e where e.id = c.episode_id;
$$;
revoke execute on function public.comment_route(public.episode_comments) from public, anon, authenticated;

/**
 * Writes the signed-in person's comment, with the answers of the agents it tags waiting under it, and tells the people
 * it tags. `comment_id` is made by the app, so the same one sent twice (a retry) is written once.
 */
create function public.add_episode_comment(comment_id uuid, episode uuid, body text, at_ms integer default null, lang text default null, parent uuid default null)
returns setof public.episode_comments
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.episodes;
  p public.episode_comments;
  c public.episode_comments;
  clean text := trim(coalesce(body, ''));
  me text;
  program text;
  tag record;
begin
  select * into e from public.episodes x where x.id = episode;
  if auth.uid() is null or not found or public.agent_level(e.agent_id) = 'none' then
    raise exception 'episode not found' using errcode = 'P0002';
  end if;
  if comment_id is null or length(clean) not between 1 and 2000 then
    raise exception 'a comment has 1 to 2000 characters' using errcode = '22023';
  end if;
  if parent is not null then
    select * into p from public.episode_comments x where x.id = parent and x.episode_id = e.id;
    if not found then
      raise exception 'comment not found' using errcode = 'P0002';
    end if;
  end if;
  select m.display_name into me from public.memberships m where m.org_id = e.org_id and m.user_id = auth.uid();

  insert into public.episode_comments (id, org_id, episode_id, author_kind, author_user, author_name, body, at_ms, lang, parent_id, created_at)
  values (comment_id, e.org_id, e.id, 'person', auth.uid(), coalesce(nullif(trim(me), ''), 'Alguien'), clean, at_ms, lang, coalesce(p.parent_id, p.id), clock_timestamp())
  on conflict (id) do nothing
  returning * into c;
  if c.id is null then
    -- Sent before. Another person's, or on another episode, is not theirs to read back.
    if not exists (select 1 from public.episode_comments x where x.id = comment_id and x.author_user = auth.uid() and x.episode_id = e.id) then
      raise exception 'that comment is not yours' using errcode = '42501';
    end if;
    return query select * from public.episode_comments x where x.id = comment_id or x.answers = comment_id order by x.created_at;
    return;
  end if;

  select x.name into program from public.programs x where x.id = e.program_id;
  for tag in select distinct t.user_id, t.agent_id from public.tagged_in(clean, e.org_id) t loop
    if tag.agent_id is not null then
      insert into public.episode_comments (org_id, episode_id, author_kind, author_agent, author_name, parent_id, answers, state, created_at)
      select e.org_id, e.id, 'agent', a.id, a.name, coalesce(c.parent_id, c.id), c.id, 'working', clock_timestamp()
      from public.agents a
      where a.id = tag.agent_id and public.agent_level_for(a.id, auth.uid()) = 'talk';
    elsif tag.user_id <> auth.uid() and public.agent_level_for(e.agent_id, tag.user_id) <> 'none' then
      perform public.queue_notice(tag.user_id, e.org_id, c.author_name, left('Te ha mencionado en ' || program || ', episodio ' || e.number, 180),
        jsonb_build_object('kind', 'notice', 'orgId', e.org_id, 'route', public.comment_route(c)), 'comment:' || c.id);
    end if;
  end loop;
  return query select * from public.episode_comments x where x.id = c.id or x.answers = c.id order by x.created_at;
end;
$$;
revoke execute on function public.add_episode_comment(uuid, uuid, text, integer, text, uuid) from public, anon;
grant execute on function public.add_episode_comment(uuid, uuid, text, integer, text, uuid) to authenticated;

/** The signed-in person takes back a comment of theirs: its words go, its answers stay, and an agent not yet asked is not. */
create function public.delete_episode_comment(comment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.episode_comments;
begin
  select x.* into c from public.episode_comments x join public.episodes e on e.id = x.episode_id
  where x.id = comment and public.agent_level(e.agent_id) <> 'none';
  if not found then
    raise exception 'comment not found' using errcode = 'P0002';
  end if;
  if c.author_user is distinct from auth.uid() then
    raise exception 'a comment is its author''s to delete' using errcode = '42501';
  end if;
  update public.episode_comments set body = '', at_ms = null, deleted_at = coalesce(deleted_at, now()) where id = c.id;
  update public.episode_comments set state = 'failed', finished_at = now(), deleted_at = now()
  where answers = c.id and state = 'working' and passed is null;
end;
$$;
revoke execute on function public.delete_episode_comment(uuid) from public, anon;
grant execute on function public.delete_episode_comment(uuid) to authenticated;

-- The engine's side ---------------------------------------------------------------------------

/**
 * Passes a comment on to the agent it tags: a message of its author's in the agent's chat with `passed_parts`, tied to
 * the agent's comment waiting for the answer. The message's id; null when it was already passed on, or nothing waits.
 */
create function public.pass_comment_to_agent(waiting uuid, passed_parts jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.episode_comments;
  c public.episode_comments;
  chat uuid;
  msg public.messages;
begin
  -- Two requests for the same comment wait for each other here.
  select * into w from public.episode_comments x where x.id = waiting for update;
  if not found or w.state <> 'working' or w.passed is not null then
    return null;
  end if;
  select * into c from public.episode_comments x where x.id = w.answers;
  if c.author_user is null or w.author_agent is null or public.agent_level_for(w.author_agent, c.author_user) <> 'talk' then
    raise exception 'they may not talk to this agent' using errcode = '42501';
  end if;
  if jsonb_typeof(passed_parts) is distinct from 'array' or jsonb_array_length(passed_parts) = 0 then
    raise exception 'what is passed on is required' using errcode = '22023';
  end if;
  chat := public.agent_chat(w.author_agent);
  insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, passed_on, parts)
  values (chat, w.org_id, 'person', c.author_user, c.author_name, true, passed_parts)
  returning * into msg;
  update public.episode_comments set passed = msg.id where id = w.id;
  update public.threads set last_message_at = msg.created_at where id = chat;
  return msg.id;
end;
$$;
revoke execute on function public.pass_comment_to_agent(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.pass_comment_to_agent(uuid, jsonb) to service_role;

/**
 * An agent finished an answer in its chat to a comment passed on to it: its comment says the short version, and the
 * push that answer queued for whoever asked (messages_notify, which fires before this one, by name) opens the comment.
 */
create function public.messages_tell_episode()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  said text;
  told public.episode_comments;
begin
  said := coalesce(nullif(left(new.short, 600), ''), public.short_text(
    (select string_agg(p->>'text', E'\n\n' order by i) from jsonb_array_elements(new.parts) with ordinality as x(p, i) where p->>'type' = 'text')));
  if said = '' then
    said := case when new.stopped_at is not null then 'Se detuvo la respuesta.' else 'Ha contestado en su chat.' end;
  end if;
  for told in
    update public.episode_comments c
    set body = said, state = new.state, answer = new.id, finished_at = coalesce(new.finished_at, clock_timestamp())
    from public.messages passed, public.messages answered
    where answered.id = new.reply_to
      and passed.id = c.passed
      and passed.thread_id = new.thread_id
      and c.author_agent = new.author_agent
      and (passed.id = answered.id
           or (c.state = 'working' and passed.author_user = answered.author_user and passed.created_at <= answered.created_at))
    returning c.*
  loop
    update public.push_outbox o
    set data = jsonb_set(o.data, '{route}', to_jsonb(public.comment_route(told))),
        body = case new.state when 'done' then 'Te ha contestado en un comentario' else o.body end
    where o.message_id = new.id and o.sent_at is null and o.claimed_at is null
      and told.passed = new.reply_to
      and o.user_id = (select q.author_user from public.messages q where q.id = new.reply_to);
  end loop;
  return null;
end;
$$;
revoke execute on function public.messages_tell_episode() from public, anon, authenticated;

create trigger messages_tell_episode
  after insert or update of parts, state on public.messages
  for each row
  when (new.author_kind = 'agent' and new.state <> 'working' and new.reply_to is not null and new.short_of is null)
  execute function public.messages_tell_episode();

/**
 * The tick's: comments whose tagged agents still owe an answer after a minute, the oldest first; an answer a day late
 * is given up. Each is the comment that tagged them. One of an organisation that is closing starts nothing.
 */
create function public.episode_comments_waiting()
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.episode_comments set state = 'failed', body = 'No he podido contestar.', finished_at = now()
  where state = 'working' and created_at < now() - interval '1 day';
  return query
    select c.answers from public.episode_comments c
    where c.state = 'working' and c.created_at < now() - interval '1 minute' and public.organisation_open(c.org_id)
    group by c.answers
    order by min(c.created_at)
    limit 20;
end;
$$;
revoke execute on function public.episode_comments_waiting() from public, anon, authenticated;
grant execute on function public.episode_comments_waiting() to service_role;

-- Whoever deletes their account no longer signs their comments (20261223672000_delete_account.sql): that list, with them.
create or replace function public.names_kept()
returns table (tbl text, who text, name text, stays boolean)
language sql
immutable
set search_path = ''
as $$
  values
    -- What someone decided or approved, signed (decision 3; the legal review may change it).
    ('decisions', 'answered_by', 'answered_by_name', true),
    ('answers', 'answered_by', 'answered_by_name', true),
    ('tray_items', 'answered_by', 'answered_by_name', true),
    ('tray_item_answers', 'answered_by', 'answered_by_name', true),
    ('agent_actions', 'decided_by', 'decided_by_name', true),
    ('agent_actions', 'undone_by', 'undone_by_name', true),
    -- The rest.
    ('messages', 'author_user', 'author_name', false),
    ('episode_comments', 'author_user', 'author_name', false),
    ('invitations', 'invited_by', 'invited_by_name', false),
    ('collection_items', 'moved_by', 'moved_by_name', false),
    ('connections', 'connected_by', 'connected_by_name', false),
    ('connector_requests', 'requested_by', 'requested_by_name', false),
    ('org_secrets', 'stored_by', 'stored_by_name', false),
    ('org_secrets', 'pending_by', 'pending_by_name', false),
    ('external_parties', 'added_by', 'added_by_name', false);
$$;
