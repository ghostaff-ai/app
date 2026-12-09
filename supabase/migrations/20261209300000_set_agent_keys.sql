-- An owner gives an agent one of the organisation's keys, or takes it away (docs/plans/ongoing/secrets-from-the-app.md,
-- slice 2): from the agent's Herramientas screen, or by approving what the main agent proposes (settings.ts, rule 6),
-- both through set_agent_keys, so the check below holds for both.
--
-- `names` is every key the agent should keep, by its name in org_secrets and agents.secrets (`correo-gmail`).
-- A key it already had keeps its variable; a new one becomes its name in capitals (`CORREO_GMAIL`), behind `CLAVE_`
-- when that is a variable the runner keeps for itself (`google-ads` → `CLAVE_GOOGLE_ADS`), with a number when the
-- agent already uses it. The runner tells the agent each variable's name in its prompt (apps/engine/src/runner.ts).
--
-- A new key is one the organisation has a row for (stored, or a member's waiting for an owner: a run gets the value
-- only once it is approved), and only for an agent on our runner (decision 3: runner agents first). Taking one away
-- always works, and so does keeping one the agent already names that nobody has stored yet.

create function public.agent_secret_env_for(key_name text, taken text[])
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  base text := upper(replace(key_name, '-', '_'));
  env text;
  n int := 2;
begin
  if not public.agent_secret_env_valid(base) then
    base := 'CLAVE_' || base;
  end if;
  base := left(base, 60);
  env := base;
  while env = any (coalesce(taken, '{}')) loop
    env := base || '_' || n;
    n := n + 1;
  end loop;
  return env;
end;
$$;

create function public.set_agent_keys(target_agent uuid, names text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.agents%rowtype;
  kept jsonb;
  key_name text;
  env text;
begin
  select * into target from public.agents a where a.id = target_agent;
  if not found or not public.is_owner(target.org_id) then
    raise exception 'only an owner chooses an agent''s keys' using errcode = '42501';
  end if;
  if names is null
    or cardinality(names) > 20
    or exists (select 1 from unnest(names) n where n is null or n !~ '^[a-z][a-z0-9-]{0,62}$')
  then
    raise exception 'keys must be up to 20 key names' using errcode = '22023';
  end if;

  select coalesce(jsonb_object_agg(s.env, s.name), '{}'::jsonb) into kept
  from jsonb_each_text(target.secrets) as s (env, name)
  where s.name = any (names);

  for key_name in
    select distinct n from unnest(names) n
    where not exists (select 1 from jsonb_each_text(kept) k where k.value = n)
    order by 1
  loop
    if target.runner <> 'ghostaff' and not target.is_main then
      raise exception 'only an agent on its own runner gets keys' using errcode = '22023';
    end if;
    if not exists (select 1 from public.org_secrets o where o.org_id = target.org_id and o.name = key_name) then
      raise exception 'the organisation has no key called %', key_name using errcode = '22023';
    end if;
    env := public.agent_secret_env_for(key_name, array(select jsonb_object_keys(kept)));
    kept := kept || jsonb_build_object(env, key_name);
  end loop;

  update public.agents set secrets = kept where id = target_agent;
end;
$$;

revoke execute on function public.agent_secret_env_for(text, text[]) from public, anon;
revoke execute on function public.set_agent_keys(uuid, text[]) from public, anon;
grant execute on function public.set_agent_keys(uuid, text[]) to authenticated;
