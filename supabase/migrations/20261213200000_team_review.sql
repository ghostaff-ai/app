-- Dirección looks after the team (docs/plans/ongoing/agent-sheet.md, slice 3): two routines of the main agent
-- in every organisation, a short daily check and a weekly look at the team's shape. They are the
-- organisation's, not a person's: no creator (`duty` says which), so nobody leaving pauses them and they
-- count against nobody's ten; owners change, pause or delete them like any routine (may_change_routine).
-- The engine answers them in Dirección's chat with what every member may see and proposes settings
-- changes for the owners (agent-settings.md, decision 8).

alter table public.agent_routines
  add column duty text check (duty in ('team_daily', 'team_weekly')),
  add constraint agent_routines_duty_is_nobodys check (duty is null or (created_by is null and check_in is null));

create unique index agent_routines_one_duty on public.agent_routines (agent_id, duty) where duty is not null;

/**
 * Who may change a routine: an owner, or its creator while still a member. A routine with no creator (a
 * review, or one whose creator's account is gone) is the owners' alone: the comparison with a null creator
 * is false, never null, which `not may_change_routine(r)` would have let through.
 */
create or replace function public.may_change_routine(r public.agent_routines)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_owner(r.org_id) or coalesce(r.created_by = auth.uid() and public.is_member(r.org_id), false);
$$;

/**
 * A routine is deleted by its creator or an owner; a review of the team is paused, never deleted: nothing
 * gives it back, and its past proposals (what an owner said no to) go with its messages' link to it.
 */
create or replace function public.delete_routine(target_routine uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.agent_routines;
begin
  select * into r from public.agent_routines x where x.id = target_routine;
  if not found or not public.may_change_routine(r) then
    raise exception 'you may not change this routine' using errcode = '42501';
  end if;
  if r.duty is not null then
    raise exception 'a review of the team is paused, not deleted' using errcode = '22023';
  end if;
  delete from public.agent_routines x where x.id = target_routine;
end;
$$;

/** Gives a main agent its two reviews of the team, once: a main agent that already has one keeps it as it is. */
create function public.add_team_review(target_agent uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.agent_routines (org_id, agent_id, created_by, title, instruction, kind, weekdays, hour, minute, duty)
  select a.org_id, a.id, null, d.title, d.instruction, 'days', d.weekdays, d.hour, d.minute, d.duty
  from public.agents a
  cross join (values
    ('team_daily', 'Repaso diario del equipo',
     'Mira cómo ha ido el equipo desde ayer: lo que falló, quién no trabajó cuando le tocaba y las decisiones que llevan días esperando. Cuéntame solo lo que pida que alguien haga algo.',
     '{1,2,3,4,5}'::smallint[], 8::smallint, 30::smallint),
    ('team_weekly', 'Repaso semanal del equipo',
     'Mira cómo ha trabajado el equipo esta semana y si conviene añadir, juntar o quitar un agente, darle más trabajo a uno, o cambiar a quién responde o cuándo trabaja.',
     '{1}'::smallint[], 9::smallint, 30::smallint)
  ) as d(duty, title, instruction, weekdays, hour, minute)
  where a.id = target_agent and a.is_main
  on conflict (agent_id, duty) where duty is not null do nothing;
$$;

revoke execute on function public.add_team_review(uuid) from public, anon, authenticated;

-- A new organisation's main agent, or an agent made the main one by hand, gets them.
create function public.agents_add_team_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.add_team_review(new.id);
  return new;
end;
$$;

revoke execute on function public.agents_add_team_review() from public, anon, authenticated;

create trigger agents_add_team_review
  after insert or update of is_main on public.agents
  for each row when (new.is_main)
  execute function public.agents_add_team_review();

-- Every organisation's main agent today.
select public.add_team_review(id) from public.agents where is_main;

/**
 * What the reviews proposed lately (proposal memory): the action cards of the messages a review wrote, with
 * what became of them. The engine reads it to refuse a proposal said no to, or one too many in a week. For
 * the engine (service role).
 */
create function public.team_review_proposals(target_org uuid, since timestamptz)
returns table (tool text, input jsonb, label text, status text, created_at timestamptz, decided_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.tool, a.input, a.label, a.status, a.created_at, a.decided_at
  from public.agent_actions a
  join public.messages m on m.id = a.message_id
  join public.agent_routines r on r.id = m.routine_id
  where a.org_id = target_org
    and r.duty is not null
    and a.created_at >= since
  order by a.created_at desc;
$$;

revoke execute on function public.team_review_proposals(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.team_review_proposals(uuid, timestamptz) to service_role;
