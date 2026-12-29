-- Adjusting an agent that already works (docs/plans/ongoing/agent-builder.md, slice 4).
--
-- update_agent changes what an agent is (its name, ghost, department, one line and instructions) as an
-- owner. An agent's change is a proposal the owner approves (settings_update_agent), and it runs here as them.
-- New instructions are owed to the record (`task_unwritten`, 20261223400000_agent_instructions_unwritten.sql): the
-- engine's sync writes agentes/<slug>/AGENTS.md from the row on its next tick, and reads it back.
--
-- adjust_agent opens the conversation an agent was made in, to go on in it («Ajustar con …»); an agent made
-- before there were such conversations, or another way, gets one the first time.

/** An agent an owner may adjust, locked. The jobs of the old engine are defined where they run, not here. */
create function public.adjustable_agent(target_agent uuid)
returns public.agents
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
begin
  select * into a from public.agents x where x.id = target_agent for update;
  if not found or not public.is_owner(a.org_id) then
    raise exception 'only an owner changes an agent' using errcode = '42501';
  end if;
  if a.runner = 'ordago_job' then
    raise exception 'this agent is defined where it runs' using errcode = '22023';
  end if;
  return a;
end;
$$;

revoke execute on function public.adjustable_agent(uuid) from public, anon, authenticated;

/**
 * Changes an agent's own fields, only those in `patch`, each checked as a draft's (update_agent_draft). `description`
 * null clears its line. The main agent changes only its instructions: its name and job are its role's. Owners only.
 */
create function public.update_agent(target_agent uuid, patch jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  k text;
begin
  a := public.adjustable_agent(target_agent);
  if jsonb_typeof(patch) is distinct from 'object' or patch = '{}'::jsonb then
    raise exception 'the change is an object with a field' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(patch) loop
    if k not in ('name', 'ghost', 'department', 'description', 'task') then
      raise exception 'an agent has no field % to change here', k using errcode = '22023';
    end if;
    if a.is_main and k <> 'task' then
      raise exception 'the main agent changes only its instructions' using errcode = '22023';
    end if;
    if jsonb_typeof(patch->k) <> 'string' and not (k = 'description' and jsonb_typeof(patch->k) = 'null') then
      raise exception '% is a text', k using errcode = '22023';
    end if;
  end loop;

  if patch ? 'name' then
    a.name := trim(patch->>'name');
    if length(a.name) not between 1 and 60 then
      raise exception 'a name of up to 60 characters' using errcode = '22023';
    end if;
  end if;
  if patch ? 'description' then
    a.description := nullif(trim(patch->>'description'), '');
    if length(a.description) > 300 then
      raise exception 'a description of up to 300 characters' using errcode = '22023';
    end if;
  end if;
  if patch ? 'task' then
    if length(trim(patch->>'task')) not between 1 and 40000 then
      raise exception 'instructions of up to 40000 characters' using errcode = '22023';
    end if;
    -- The same text owes the record nothing.
    if a.task is distinct from trim(patch->>'task') then
      a.task := trim(patch->>'task');
      a.task_unwritten := true;
    end if;
  end if;

  update public.agents
     set name = a.name,
         -- Their own checks say which ghosts and departments there are.
         ghost = coalesce(patch->>'ghost', a.ghost),
         department = coalesce(patch->>'department', a.department),
         description = a.description, task = a.task, task_unwritten = a.task_unwritten
   where id = a.id;
  -- Its chat is called as it is (agent_chat).
  update public.threads set title = left(a.name, 120) where agent_id = a.id and kind = 'agent' and title <> left(a.name, 120);
end;
$$;

revoke execute on function public.update_agent(uuid, jsonb) from public, anon;
grant execute on function public.update_agent(uuid, jsonb) to authenticated;

-- An agent is adjusted in one conversation, whoever opens it first.
create unique index agent_drafts_one_per_agent on public.agent_drafts (agent_id) where agent_id is not null;

/**
 * «Ajustar con …»: the conversation with the main agent this agent was made in, or a new one when it has none
 * (a started draft pointing at it). Owners only; the main agent is talked to in its own chat. Returns the draft.
 */
create function public.adjust_agent(target_agent uuid)
returns public.agent_drafts
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  main uuid;
  chat uuid;
  d public.agent_drafts;
begin
  -- Locked, so two owners opening it at once share one conversation.
  a := public.adjustable_agent(target_agent);
  if a.is_main then
    raise exception 'the main agent is adjusted in its own chat' using errcode = '22023';
  end if;
  select * into d from public.agent_drafts x where x.agent_id = a.id;
  if found then
    return d;
  end if;
  select x.id into main from public.agents x where x.org_id = a.org_id and x.is_main;
  if main is null then
    raise exception 'this organisation has no main agent' using errcode = 'P0002';
  end if;
  insert into public.threads (org_id, kind, agent_id, title, created_by)
  values (a.org_id, 'draft', main, left('Ajustar a ' || a.name, 120), auth.uid())
  returning id into chat;
  -- The agent itself holds what it is from here on: the draft only joins it to its conversation.
  insert into public.agent_drafts (org_id, thread_id, created_by, agent_id, name, ghost, department, status)
  values (a.org_id, chat, auth.uid(), a.id, left(a.name, 60), a.ghost, a.department, 'started')
  returning * into d;
  return d;
end;
$$;

revoke execute on function public.adjust_agent(uuid) from public, anon;
grant execute on function public.adjust_agent(uuid) to authenticated;

/**
 * The record's instructions into the agent's row, settling what was owed: the engine's sync, which read the row with
 * `was`. Nothing changes, and it answers false, if they are others by now (an owner approved new ones meanwhile):
 * those stay owed, and the next tick writes them.
 */
create function public.settle_agent_instructions(target_agent uuid, was text, from_record text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with settled as (
    update public.agents
       set task = from_record, task_in_record = true, task_unwritten = false
     where id = target_agent and task is not distinct from was
    returning 1
  )
  select exists (select 1 from settled);
$$;

revoke execute on function public.settle_agent_instructions(uuid, text, text) from public, anon, authenticated;
grant execute on function public.settle_agent_instructions(uuid, text, text) to service_role;
