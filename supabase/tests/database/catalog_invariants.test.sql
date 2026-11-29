-- AGENTS.md rule 2, checked over the whole catalog rather than table by table:
-- a new table, function or policy is covered the moment its migration lands,
-- whether or not anyone wrote a test for it. Each assertion lists the offenders,
-- so a failure names what to fix.
--
-- The app's schemas are every schema except Supabase's own (public, health and
-- any schema a later migration creates). If Supabase adds a schema of its own,
-- add it to supabase_schemas() below.
begin;
select plan(4);

create function pg_temp.supabase_schemas() returns text[] language sql immutable as $$
  select array[
    'auth', 'storage', 'realtime', '_realtime', 'supabase_functions', 'supabase_migrations',
    'extensions', 'vault', 'graphql', 'graphql_public', 'pgbouncer', 'net', 'cron',
    'pgsodium', 'pgsodium_masks', '_analytics', 'information_schema'
  ]
$$;

create function pg_temp.app_schemas() returns setof name language sql stable as $$
  select nspname from pg_namespace
  where nspname <> all (pg_temp.supabase_schemas())
    and nspname not like 'pg\_%'
$$;

-- 1. Row-level security on every table. A table without it is open to every
--    signed-in person through the API, whatever its grants say.
select is(
  array(
    select n.nspname || '.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in (select pg_temp.app_schemas())
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
    order by 1
  ),
  '{}'::text[],
  'every table in the app''s schemas has row-level security on'
);

-- 2. Every security definer function pins its search_path. Without it a caller
--    can put their own objects ahead of ours and run them with the owner's rights.
select is(
  array(
    select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in (select pg_temp.app_schemas())
      and p.prosecdef
      and not exists (
        select 1 from unnest(coalesce(p.proconfig, '{}')) setting
        where setting like 'search_path=%'
      )
    order by 1
  ),
  '{}'::text[],
  'every security definer function sets its search_path'
);

-- 3. People only read through policies; every write goes through a security
--    definer function that checks the caller. So no INSERT, UPDATE, DELETE or
--    ALL policy exists, for any role. Storage counts too: files are an
--    organisation's data, and the engine uploads them with the service role.
select is(
  array(
    select schemaname || '.' || tablename || ': ' || policyname || ' (' || cmd || ')'
    from pg_policies
    where (schemaname in (select pg_temp.app_schemas()) or schemaname = 'storage')
      and cmd <> 'SELECT'
    order by 1
  ),
  '{}'::text[],
  'no policy lets a person write a table directly; writes go through functions'
);

-- 4. A view runs as its owner and skips the tables' row-level security unless
--    it is security_invoker.
select is(
  array(
    select n.nspname || '.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in (select pg_temp.app_schemas())
      and c.relkind in ('v', 'm')
      and not (c.relkind = 'v' and coalesce(c.reloptions, '{}') @> array['security_invoker=true'])
    order by 1
  ),
  '{}'::text[],
  'no view in the app''s schemas bypasses row-level security'
);

select * from finish();
rollback;
