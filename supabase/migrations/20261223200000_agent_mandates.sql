-- The company runs between its people's answers (docs/plans/ongoing/company-runs-between-answers.md), slice 2:
-- Dirección proposes the standing rule that frees most work, and an owner signs it.
--
-- - agent_mandates: what a decision of the weekly review gives an agent when it is approved: a standing `rule`, or
--   one piece of work (`brief`), which the engine starts once (runner.ts startApproved). A rule is one of a closed list,
--   none about money, people outside, privacy, publishing or how something looks: another word does not fit the table.
-- - keep_agent_mandate: the engine writes it as it opens the decision, only while nobody has answered: a rule answered
--   before the database knew it was one could have been signed by anyone.
-- - agent_rules_in_force: the rules an owner signed in the app and nobody took back or ended, with the text they
--   signed. An answer that came from the record's files has no row in `answers`, so it puts nothing in force.
-- - only_owner_signs_agent_rule: any member answers a decision; one that carries a rule, only an owner.
-- - end_agent_rule: an owner ends a rule in force. The agent goes back to asking.

create table public.agent_mandates (
  decision_id uuid primary key references public.decisions (id) on delete cascade,
  org_id uuid not null,
  agent_id uuid not null,
  rule text check (rule in ('faults_with_test', 'invisible_refactor', 'tests', 'internal_tools', 'internal_docs')),
  brief text check (length(brief) between 1 and 4000),
  -- Where the record says the piece of work: what tells it is the same one, however it is worded.
  source_path text,
  source_quote text,
  -- When the engine started the approved piece of work; null while it waits.
  started_at timestamptz,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users (id) on delete set null,
  check ((rule is null) <> (brief is null)),
  check ((brief is null) = (source_path is null) and (brief is null) = (source_quote is null)),
  -- Always in its agent's organisation.
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade
);

create index agent_mandates_agent on public.agent_mandates (agent_id);
create index agent_mandates_org on public.agent_mandates (org_id);

alter table public.agent_mandates enable row level security;

create policy "who may see an agent reads what it was given"
  on public.agent_mandates for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

revoke insert, update, delete, truncate on public.agent_mandates from anon, authenticated;
grant select on public.agent_mandates to authenticated;
grant select, update (started_at) on public.agent_mandates to service_role;

/** Keeps what a decision gives its agent; false, and nothing kept, when it was already answered or closed. */
create function public.keep_agent_mandate(target_decision uuid, target_agent uuid, new_rule text, new_brief text, new_source_path text, new_source_quote text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
begin
  select * into d from public.decisions where id = target_decision for update;
  if not found or d.answer is not null or d.closed_at is not null then
    return false;
  end if;
  insert into public.agent_mandates (decision_id, org_id, agent_id, rule, brief, source_path, source_quote)
  values (d.id, d.org_id, target_agent, new_rule, new_brief, new_source_path, new_source_quote);
  return true;
end;
$$;

revoke execute on function public.keep_agent_mandate(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.keep_agent_mandate(uuid, uuid, text, text, text, text) to service_role;

/**
 * The approved pieces of work not started yet, oldest yes first: said yes to in the app, and written into the record, so
 * it can no longer be taken back. One nobody could start in two weeks is no longer what the person had in mind.
 */
create function public.approved_agent_work()
returns table (decision_id uuid, org_id uuid, agent_id uuid, brief text, approved_by uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.decision_id, m.org_id, m.agent_id, m.brief, a.answered_by
  from public.agent_mandates m
  join public.decisions d on d.id = m.decision_id
  join public.organizations o on o.id = m.org_id
  join public.answers a on a.source = 'decision' and a.decision_id = m.decision_id
  where m.brief is not null
    and m.started_at is null
    and o.runs_between_answers
    and d.answer = 'ok'
    and d.written_back_at is not null
    and a.answer = 'ok'
    and a.answered_by is not null
    and a.undone_at is null
    and a.answered_at > now() - interval '14 days'
  order by a.answered_at;
$$;

revoke execute on function public.approved_agent_work() from public, anon, authenticated;
grant execute on function public.approved_agent_work() to service_role;

/** The pieces of work already asked about that are not to be asked again: waiting, or answered since `since`. */
create function public.asked_agent_work(target_org uuid, since timestamptz)
returns table (agent_id uuid, source_path text, source_quote text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.agent_id, m.source_path, m.source_quote
  from public.agent_mandates m
  join public.decisions d on d.id = m.decision_id
  where m.org_id = target_org
    and m.brief is not null
    and ((d.answer is null and d.closed_at is null) or (d.answer is not null and d.answered_at >= since));
$$;

revoke execute on function public.asked_agent_work(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.asked_agent_work(uuid, timestamptz) to service_role;

/** The rules in force of the organisation's agents: signed by a person in the app, not taken back, not ended. */
create function public.agent_rules_in_force(target_org uuid)
returns table (decision_id uuid, agent_id uuid, rule text, signed_text text, signed_by_name text, signed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.decision_id, r.agent_id, r.rule, a.answer_text, a.answered_by_name, a.answered_at
  from public.agent_mandates r
  -- The decision still says yes: the record may have come to say otherwise.
  join public.decisions d on d.id = r.decision_id and d.answer = 'ok'
  join public.answers a on a.source = 'decision' and a.decision_id = r.decision_id
  where r.org_id = target_org
    and r.rule is not null
    and r.ended_at is null
    and a.answer = 'ok'
    and a.answer_text is not null
    and a.answered_by is not null
    and a.undone_at is null
    and (auth.role() = 'service_role' or (public.is_member(target_org) and public.agent_level(r.agent_id) <> 'none'))
  order by a.answered_at;
$$;

revoke execute on function public.agent_rules_in_force(uuid) from public, anon;
grant execute on function public.agent_rules_in_force(uuid) to authenticated, service_role;

/** A decision that carries an agent's rule is answered, and its answer taken back, by an owner alone. */
create function public.only_owner_signs_agent_rule()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null
    and exists (select 1 from public.agent_mandates r where r.decision_id = new.id and r.rule is not null)
    and not public.is_owner(new.org_id) then
    raise exception 'only an owner signs an agent''s rule' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.only_owner_signs_agent_rule() from public, anon, authenticated;

create trigger only_owner_signs_agent_rule
  before update of answer on public.decisions
  for each row when (old.answer is distinct from new.answer)
  execute function public.only_owner_signs_agent_rule();

/** An owner ends a rule in force: the agent asks again. */
create function public.end_agent_rule(target_decision uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.agent_mandates;
begin
  select * into r from public.agent_mandates x where x.decision_id = target_decision for update;
  if not found or not public.is_owner(r.org_id) then
    raise exception 'only an owner ends an agent''s rule' using errcode = '42501';
  end if;
  if not exists (select 1 from public.agent_rules_in_force(r.org_id) f where f.decision_id = target_decision) then
    raise exception 'this rule is not in force' using errcode = '22023';
  end if;
  update public.agent_mandates x set ended_at = now(), ended_by = auth.uid() where x.decision_id = target_decision;
end;
$$;

revoke execute on function public.end_agent_rule(uuid) from public, anon;
grant execute on function public.end_agent_rule(uuid) to authenticated;
