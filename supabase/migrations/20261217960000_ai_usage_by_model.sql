-- ai_usage_daily, with the model too: a subscription's use has no cost of its own, so the app values it
-- at the model's list price to put it beside the keys' on one chart (empresa-sections.md, decision 2).
-- ai_usage_daily stays for the app builds that call it. Runs as the caller, so row-level security keeps
-- it to their own organisation.
create function public.ai_usage_by_model(target_org uuid, since date)
returns table (
  connection_id uuid,
  agent_id uuid,
  day date,
  model text,
  uses bigint,
  failures bigint,
  input_tokens bigint,
  output_tokens bigint,
  cache_read_tokens bigint,
  cache_write_tokens bigint,
  cost_usd numeric,
  last_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    u.connection_id,
    u.agent_id,
    (u.at at time zone 'Europe/Madrid')::date as day,
    u.model,
    count(*) filter (where u.outcome = 'ok'),
    count(*) filter (where u.outcome <> 'ok'),
    sum(u.input_tokens)::bigint,
    sum(u.output_tokens)::bigint,
    sum(u.cache_read_tokens)::bigint,
    sum(u.cache_write_tokens)::bigint,
    sum(u.cost_usd),
    max(u.at)
  from public.ai_usage u
  where u.org_id = target_org and u.at >= (since::timestamp at time zone 'Europe/Madrid')
  group by 1, 2, 3, 4
$$;

revoke execute on function public.ai_usage_by_model(uuid, date) from public, anon;
grant execute on function public.ai_usage_by_model(uuid, date) to authenticated;
