-- A space where everybody took back their permission for the AI (docs/plans/ongoing/public-release.md, «Taking it back»):
-- its data is only theirs, so its agents stop too, until one of them agrees again or somebody else joins. In a space
-- with anyone else in it, its agents work for the rest and go on. Somebody never asked counts as somebody else.

alter table public.organizations
  -- Since when its agents are stopped for that; null while they may work. Kept by follow_ai_consents alone.
  add column ai_off_since timestamptz,
  -- What the engine's own queries ask (apps/engine/src/openOrgs.ts): not closing, and not stopped.
  add column agents_may_work boolean not null generated always as (closes_on is null and ai_off_since is null) stored;

/**
 * Stops the agents of a space, or lets them work, by who is in it now. Holds the space first, so two people who take it
 * back at once don't each see the other still there. What was running stops, as when a space closes.
 */
create function public.follow_ai_consents(target_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  was timestamptz;
  off boolean;
begin
  select o.ai_off_since into was from public.organizations o where o.id = target_org for no key update;
  if not found then
    return;
  end if;
  select coalesce(bool_and(public.took_back_ai_consent(m.user_id)), false) into off
  from public.memberships m where m.org_id = target_org;
  if off = (was is not null) then
    return;
  end if;
  update public.organizations o set ai_off_since = case when off then now() end where o.id = target_org;
  if off then
    update public.messages m set state = 'done', stopped_at = now(), finished_at = now(), retry_at = null
    where m.org_id = target_org and m.state = 'working';
    update public.agent_runs r set state = 'failed', finished_at = now(), resume_at = null, ending = 'ai_consent_withdrawn'
    where r.org_id = target_org and r.state = 'running';
  end if;
end;
$$;

/** Somebody agreed or took it back: each of their spaces, always in the same order. */
create function public.ai_consents_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  space uuid;
begin
  for space in select m.org_id from public.memberships m where m.user_id = new.user_id order by m.org_id loop
    perform public.follow_ai_consents(space);
  end loop;
  return null;
end;
$$;

create trigger ai_consents_follow after insert or update of version on public.ai_consents
  for each row execute function public.ai_consents_follow();

/** Somebody joined or left. */
create function public.memberships_follow_ai_consents()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.follow_ai_consents(coalesce(new.org_id, old.org_id));
  return null;
end;
$$;

create trigger memberships_follow_ai_consents after insert or delete on public.memberships
  for each row execute function public.memberships_follow_ai_consents();

revoke execute on function public.follow_ai_consents(uuid) from public, anon, authenticated;
revoke execute on function public.ai_consents_follow() from public, anon, authenticated;
revoke execute on function public.memberships_follow_ai_consents() from public, anon, authenticated;

-- What the tick takes on its own, as each was, leaving out these too ----------------------------------------------------

/** Whether an organisation is there and its agents may work: not closing, and not stopped by its people (ai_off_since). */
create or replace function public.organisation_open(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.organizations o where o.id = target_org and o.agents_may_work);
$$;

create or replace function public.approved_agent_work()
 RETURNS TABLE(decision_id uuid, org_id uuid, agent_id uuid, brief text, approved_by uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.decision_id, m.org_id, m.agent_id, m.brief, a.answered_by
  from public.agent_mandates m
  join public.decisions d on d.id = m.decision_id
  join public.organizations o on o.id = m.org_id
  join public.answers a on a.source = 'decision' and a.decision_id = m.decision_id
  where m.brief is not null
    and public.agent_work_not_started(m)
    and o.runs_between_answers and o.agents_may_work
    and d.answer = 'ok'
    and d.written_back_at is not null
    and a.answer = 'ok'
    and a.answered_by is not null
    and a.undone_at is null
    and a.answered_at > now() - interval '14 days'
  order by a.answered_at;
$function$
;

create or replace function public.queue_lesson_reviews(only_orgs text[] DEFAULT NULL::text[])
 RETURNS TABLE(org_id uuid, agent_id uuid, model text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.lesson_reviews r set state = 'dropped', finished_at = now()
  where (r.state = 'waiting' or (r.state = 'reviewing' and r.leased_until < now()))
    and (exists (select 1 from public.answers a
                 where a.id = r.answer_id and (a.answered_at < now() - interval '3 days' or a.undone_at is not null))
         or exists (select 1 from public.messages m
                    where m.id = r.message_id and (m.created_at < now() - interval '3 days' or m.deleted_at is not null)));

  insert into public.lesson_reviews (org_id, agent_id, person_id, answer_id)
  select a.org_id, a.agent_id, a.answered_by, a.id
  from public.answers a
  join public.agents g on g.id = a.agent_id and g.org_id = a.org_id
  join public.organizations o on o.id = a.org_id
  join public.memberships m on m.org_id = a.org_id and m.user_id = a.answered_by
  left join public.decisions d on d.id = a.decision_id
  where a.note is not null and trim(a.note) <> ''
    and a.answered_at >= now() - interval '3 days'
    and a.undone_at is null
    and (only_orgs is null or o.slug = any (only_orgs) or o.id::text = any (only_orgs))
    and g.runner <> 'ordago_job' and g.slug is not null
    and (a.source = 'tray' or (d.id is not null and d.kind <> 'regla' and not d.to_do))
    and not exists (select 1 from public.lesson_reviews r where r.answer_id = a.id)
    and exists (select 1 from public.agents_every_member_sees(a.org_id) v where v = a.agent_id)
  on conflict (answer_id) do nothing;

  return query
  select r.org_id, r.agent_id, g.model
  from public.lesson_reviews r
  left join public.answers a on a.id = r.answer_id
  left join public.messages m on m.id = r.message_id
  join public.agents g on g.id = r.agent_id
  join public.organizations o on o.id = r.org_id and o.agents_may_work
  where (only_orgs is null or o.slug = any (only_orgs) or o.id::text = any (only_orgs))
    and ((r.state = 'waiting' and coalesce(a.answered_at, m.created_at) <= now() - interval '30 minutes')
         or (r.state = 'reviewing' and r.leased_until < now()))
  group by r.org_id, r.agent_id, g.model
  order by min(coalesce(a.answered_at, m.created_at));
end;
$function$
;
