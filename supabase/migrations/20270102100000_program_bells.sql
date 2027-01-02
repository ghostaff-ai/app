-- A programme's bell (docs/decisions/escuchar.md, decision 9; Álvaro, 2027-01-02): whoever turns it on gets a push when
-- a new episode is published, «La Mesa · Episodio 8 ya disponible», that opens it in the player.
--
-- - program_bells: who turned which one on. Off until then, for everyone.
-- - set_program_bell: the person switches it, for a programme of an agent they may see.
-- - publish_episode: tells them, once per episode. Published again it is the same episode, and tells nobody.
-- - end_membership: whoever leaves takes their bells with them.

create table public.program_bells (
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  program_id uuid not null references public.programs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, program_id)
);

create index program_bells_program on public.program_bells (program_id);

alter table public.program_bells enable row level security;

create policy "a person reads their own bells, in their organisations"
  on public.program_bells for select to authenticated
  using (user_id = auth.uid() and public.is_member(org_id));

revoke insert, update, delete on public.program_bells from anon, authenticated;
grant select on public.program_bells to authenticated;

/** The caller is told of a programme's new episodes, or stops being. */
create function public.set_program_bell(program uuid, turn_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.programs;
begin
  select * into p from public.programs x where x.id = program;
  if auth.uid() is null or not found or public.agent_level(p.agent_id) = 'none' then
    raise exception 'program not found' using errcode = 'P0002';
  end if;
  if turn_on is null then
    raise exception 'say on or off' using errcode = '22023';
  end if;
  if turn_on then
    insert into public.program_bells (user_id, org_id, program_id) values (auth.uid(), p.org_id, p.id)
    on conflict (user_id, program_id) do nothing;
  else
    delete from public.program_bells b where b.user_id = auth.uid() and b.program_id = p.id;
  end if;
end;
$$;

revoke execute on function public.set_program_bell(uuid, boolean) from public, anon;
grant execute on function public.set_program_bell(uuid, boolean) to authenticated;

/** As 20261222800000_episode_numbers_sections.sql's, a new episode telling whoever has the bell on. */
create or replace function public.publish_episode(
  target_agent uuid,
  program_name text,
  program_description text,
  episode_title text,
  episode_date date,
  episode_summary text,
  episode_audios jsonb,
  episode_script text default null,
  episode_decision text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  p public.programs;
  episode uuid;
  is_new boolean := false;
  item jsonb;
  section jsonb;
  previous integer;
begin
  select * into a from public.agents where id = target_agent;
  if not found then
    raise exception 'agent not found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(episode_audios) <> 'array' then
    raise exception 'audios is a list' using errcode = '22023';
  end if;
  for item in select * from jsonb_array_elements(episode_audios) loop
    if coalesce(item->>'path', '') not like a.org_id::text || '/%' or coalesce(item->>'lang', '') !~ '^[a-z]{2}$' then
      raise exception 'an audio is a file of the agent''s organisation, with its language' using errcode = '22023';
    end if;
    if item ? 'sections' then
      if jsonb_typeof(item->'sections') <> 'array' then
        raise exception 'sections is a list' using errcode = '22023';
      end if;
      previous := null;
      for section in select * from jsonb_array_elements(item->'sections') loop
        if length(coalesce(section->>'name', '')) not between 1 and 40
          or length(coalesce(section->>'topic', '')) > 50
          or coalesce(section->>'startMs', '') !~ '^[0-9]{1,9}$' then
          raise exception 'a section has a name, a short topic and its start in milliseconds' using errcode = '22023';
        end if;
        if (previous is null and (section->>'startMs')::integer <> 0)
          or (section->>'startMs')::integer <= previous then
          raise exception 'the first section starts at 0 and each one after the last' using errcode = '22023';
        end if;
        previous := (section->>'startMs')::integer;
      end loop;
    end if;
  end loop;

  -- This also locks the programme until the end, so two runs publishing at once take one number each.
  insert into public.programs as x (org_id, agent_id, key, name, description)
  values (a.org_id, a.id, lower(trim(program_name)), trim(program_name), nullif(trim(coalesce(program_description, '')), ''))
  on conflict (agent_id, key) do update set
    description = coalesce(excluded.description, x.description),
    updated_at = now()
  returning * into p;

  update public.episodes set
    summary = trim(episode_summary),
    audios = episode_audios,
    script_path = episode_script,
    decision_record_id = episode_decision
  where program_id = p.id and published_on = episode_date and title = trim(episode_title)
  returning id into episode;

  if episode is null then
    is_new := true;
    update public.programs set last_number = last_number + 1 where id = p.id returning * into p;
    insert into public.episodes (org_id, program_id, agent_id, number, title, published_on, summary, audios, script_path, decision_record_id)
    values (a.org_id, p.id, a.id, p.last_number, trim(episode_title), episode_date, trim(episode_summary), episode_audios, episode_script, episode_decision)
    returning id into episode;

    -- New and of these days: an older one brought in from elsewhere tells nobody.
    if episode_date >= current_date - 7 then
      perform public.queue_notice(b.user_id, a.org_id, p.name, 'Episodio ' || p.last_number || ' ya disponible',
        jsonb_build_object('kind', 'notice', 'orgId', a.org_id, 'route', '/programa/' || p.id || '?episodio=' || episode),
        'episode:' || episode)
      from public.program_bells b
      where b.program_id = p.id and public.agent_level_for(a.id, b.user_id) <> 'none';
    end if;
  end if;

  return jsonb_build_object('programId', p.id, 'episodeId', episode, 'created', is_new);
end;
$$;

/** As 20261223600000_member_leaves.sql's, with the bells. */
create or replace function public.end_membership(target_org uuid, person uuid, heir uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  h record;
begin
  -- Held until the end: an account being connected right now waits here, and is queued by its own trigger.
  perform 1 from public.memberships m where m.org_id = target_org and m.user_id = person for update;

  -- Handed over, before the membership goes: its trigger would leave those agents answering to nobody.
  perform public.lock_agent_chains(target_org);
  update public.agents a set reports_to = heir where a.org_id = target_org and a.reports_to = person;
  -- What the main agent asks each person of a personal space is asked of them alone.
  delete from public.agent_routines r where r.org_id = target_org and r.created_by = person and r.check_in is not null;
  update public.agent_routines r set created_by = heir where r.org_id = target_org and r.created_by = person;
  for h in update public.agent_actions a set decider = 'owner'
           where a.org_id = target_org and a.requested_by = person and a.decider = 'requester' and a.status = 'pending'
           returning a.id, a.message_id loop
    -- Its card says who decides too (ActionPart, packages/shared/src/chat.ts); without it, an owner.
    update public.messages m
    set parts = (
      select jsonb_agg(case when p->>'type' = 'action' and p->>'actionId' = h.id::text then p - 'decider' - 'requestedBy' else p end order by i)
      from jsonb_array_elements(m.parts) with ordinality x(p, i)
    )
    where m.id = h.message_id and jsonb_array_length(m.parts) > 0;
  end loop;

  -- A browser waiting for them, or in their hands: the run is told and carries on.
  for h in select b.id from public.browser_handoffs b
           where b.org_id = target_org and b.person_id = person and b.status in ('waiting', 'live')
           for update loop
    perform public.set_browser_handoff_status(h.id, 'cancelled', 'la persona ya no está en la empresa');
  end loop;

  insert into public.connection_exits (connection_id, org_id, left_by)
  select c.id, c.org_id, person from public.connections c
  where c.org_id = target_org and c.connected_by = person and c.kind in ('ai', 'account')
  on conflict (connection_id) do update set left_by = excluded.left_by, queued_at = now();

  -- Only theirs, only here. member_leaves.test.sql holds this list against the catalog.
  delete from public.agent_access x where x.org_id = target_org and x.user_id = person;
  delete from public.thread_reads x where x.org_id = target_org and x.user_id = person;
  delete from public.chat_marks x where x.org_id = target_org and x.user_id = person;
  delete from public.push_mutes x where x.org_id = target_org and x.user_id = person;
  delete from public.push_follows x where x.org_id = target_org and x.user_id = person;
  delete from public.program_bells x where x.org_id = target_org and x.user_id = person;
  delete from public.push_outbox x where x.org_id = target_org and x.user_id = person;
  delete from public.decision_snoozes x where x.org_id = target_org and x.user_id = person;
  delete from public.action_snoozes x where x.org_id = target_org and x.user_id = person;
  delete from public.asked_questions x where x.org_id = target_org and x.user_id = person;
  delete from public.episode_progress x where x.org_id = target_org and x.user_id = person;
  delete from public.connection_attempts x where x.org_id = target_org and x.user_id = person;
  update public.channel_links l set space_id = null where l.user_id = person and l.space_id = target_org;
  -- An invitation still open to their address would let them back in.
  delete from public.invitations i
  where i.org_id = target_org and i.accepted_at is null
    and i.email = (select lower(u.email) from auth.users u where u.id = person);

  delete from public.memberships m where m.org_id = target_org and m.user_id = person;
end;
$$;
