-- The chat list and the record's files are read with sets asked once per query, not a function per row
-- (docs/plans/ongoing/app-speed.md). Who sees what does not change: fast_chat_policies.test.sql and
-- fast_record_files.test.sql hold each set to the rule it replaces, person by person.
--
-- - readable_threads: the rule written out as one join. It called thread_level_for() for every chat.
-- - my_threads: without `following`, which read every message of a chat never opened and which no screen shows.
--   follows_thread() stays, for the notifications.
-- - record_files: LIKE isn't leakproof, so its policy is asked of every file of the organisation, even to list one
--   folder. It looks each up in three sets instead of calling can_read_record_file() for it.
-- - Two indexes: deleting a message read the whole of messages (whose reply_to pointed at it) and of push_outbox.

/**
 * The conversations the signed-in person may read, with their organisation: the set the chat policies look rows up in.
 * The same rule lives in thread_level_for() and agent_level_for(), which answer for one chat or agent: change them together.
 */
create or replace function public.readable_threads()
returns table (id uuid, org_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.org_id
  from public.threads t
  join public.memberships m on m.org_id = t.org_id and m.user_id = (select auth.uid())
  left join public.agents a on a.id = t.agent_id and a.org_id = t.org_id
  left join public.agent_access x on x.agent_id = a.id and x.user_id = m.user_id
  where case t.kind
    when 'general' then true
    when 'draft' then m.role = 'owner'
    else a.id is not null and (m.role = 'owner' or coalesce(x.level, a.member_default) <> 'none')
  end;
$$;

drop function public.my_threads(uuid, uuid);

create function public.my_threads(target_org uuid, target_agent uuid default null)
returns table (id uuid, kind text, agent_id uuid, title text, created_at timestamptz, last_message_at timestamptz,
               last_author text, last_text text, last_voice_ms integer, unread boolean)
language sql
stable
set search_path = ''
as $$
  select t.id, t.kind, t.agent_id, t.title, t.created_at, t.last_message_at,
         lm.author_name, lm.text, lm.voice_ms,
         coalesce(news.author_user is distinct from auth.uid()
                  and coalesce(news.finished_at, news.created_at) > coalesce(r.read_at, '-infinity'), false)
  from public.threads t
  left join public.thread_reads r on r.thread_id = t.id and r.user_id = auth.uid()
  left join lateral (
    select m.author_name,
           (select string_agg(p->>'text', ' ') from jsonb_array_elements(m.parts) p where p->>'type' = 'text') as text,
           (select round((p->>'durationMs')::numeric)::integer from jsonb_array_elements(m.parts) p
            where p->>'type' = 'voice' and jsonb_typeof(p->'durationMs') = 'number' limit 1) as voice_ms
    from public.messages m
    where m.thread_id = t.id
    order by m.created_at desc
    limit 1
  ) lm on true
  left join lateral (
    select m.author_user, m.created_at, m.finished_at
    from public.messages m
    where m.thread_id = t.id and m.import_key is null
    order by m.created_at desc
    limit 1
  ) news on true
  where t.org_id = target_org and t.kind <> 'draft' and (target_agent is null or t.agent_id = target_agent)
  order by t.last_message_at desc
  limit 200;
$$;

revoke execute on function public.my_threads(uuid, uuid) from public, anon;
grant execute on function public.my_threads(uuid, uuid) to authenticated, service_role;

-- What a policy asks and nobody may ask for themselves: hidden_agent_slugs() names the agents hidden from who calls it.
-- Never one of the schemas the API serves (supabase/config.toml, and each project's Exposed schemas).
create schema private;
grant usage on schema private to authenticated;

/** The organisations the signed-in person belongs to. */
create function private.my_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.org_id from public.memberships m where m.user_id = (select auth.uid());
$$;

/** Those they own. */
create function private.my_owned_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.org_id from public.memberships m where m.user_id = (select auth.uid()) and m.role = 'owner';
$$;

/**
 * The agents of their organisations they may not see, by slug, which is unique only within an organisation. A security
 * definer, as public.agents hides these very rows from them: read as themselves, no agent would be hidden and its files
 * would open. The rule is agent_level()'s: change them together.
 */
create function private.hidden_agent_slugs()
returns table (org_id uuid, slug text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.org_id, a.slug
  from public.memberships m
  join public.agents a on a.org_id = m.org_id
  left join public.agent_access x on x.agent_id = a.id and x.user_id = m.user_id
  where m.user_id = (select auth.uid()) and m.role <> 'owner'
    and a.slug is not null and coalesce(x.level, a.member_default) = 'none';
$$;

revoke execute on function private.my_org_ids(), private.my_owned_org_ids(), private.hidden_agent_slugs() from public;
grant execute on function private.my_org_ids(), private.my_owned_org_ids(), private.hidden_agent_slugs() to authenticated;

-- As it was (20261223890000_decision_access.sql): a decision's file follows its decision, and with no decision yet it
-- is the owners'. can_read_record_file() stays, the first half of the rule for one file, and what the test compares with.
drop policy "members read their organisation's record" on public.record_files;
create policy "members read their organisation's record"
  on public.record_files for select to authenticated
  using (org_id in (select private.my_org_ids())
         and (agent_slug is null
              or (org_id, agent_slug) not in (select h.org_id, h.slug from private.hidden_agent_slugs() h))
         and (path !~ '^por-decidir/.*\.ya?ml$'
              or (org_id, substring(path from '([^/]+)\.ya?ml$')) in (select r.org_id, r.record_id from public.readable_decisions() r)
              or org_id in (select private.my_owned_org_ids())));

create index messages_reply_to on public.messages (reply_to) where reply_to is not null;
create index push_outbox_message on public.push_outbox (message_id) where message_id is not null;
