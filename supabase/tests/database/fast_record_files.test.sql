-- The record's files are read through sets asked once per query (20261225100000_fast_reads.sql), not a function per
-- file. Who reads what is record_files' and decision_access' to say; this holds the policy to the rule it replaced, for
-- every person and file, and the names of the agents hidden from someone out of their reach.
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com'),
  ('00000000-0000-0000-0000-00000000000e', 'eva@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
-- Beto is a member of both, Carla an owner of the second and a member of the first, Eva of neither.
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'member', 'Carla'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani');
-- «ventas» is in both: hidden in the first, open in the second.
insert into public.agents (id, org_id, name, ghost, department, slug, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Ventas', 'base', 'finanzas', 'ventas', 'none'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Redes', 'base', 'marketing', 'redes', 'read'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'finanzas', 'legal', 'talk'),
  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Ventas', 'base', 'finanzas', 'ventas', 'talk'),
  ('30000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'finanzas', 'taller', 'none');
-- Legal is closed to Beto; Ventas is open to Carla.
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', 'none'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'read');
-- A decision of each agent, one of none, and one a removed agent left to the owners.
insert into public.decisions (org_id, agent_id, owners_only, record_id, source_path, area, kind, question, context, proposed_by, created_on)
select v.org_id, v.agent, v.record = 'de-duenos', v.record, 'por-decidir/' || v.record || '.yaml', 'x', 'precio', '¿?', 'ctx', 'x', current_date
from (select a.org_id, a.id, 'de-' || a.slug from public.agents a
      union all select o.id, null, r from public.organizations o, unnest(array['de-nadie', 'de-duenos']) r) v (org_id, agent, record);
insert into public.record_files (org_id, path, content, sha, size)
select o.id, p, 'x', 's', 1
from public.organizations o, unnest(array[
  'marca/voz.yaml', 'memoria/empresa/iva.md',
  'agentes/ventas/AGENTS.md', 'memoria/agentes/ventas/clientes.md', 'memoria/agentes/redes/tono.md', 'agentes/legal/AGENTS.md',
  'agentes/taller/AGENTS.md', 'memoria/agentes/nadie/nota.md',
  'por-decidir/README.md', 'por-decidir/de-ventas.yaml', 'por-decidir/de-redes.yml', 'por-decidir/de-nadie.yaml',
  'por-decidir/de-duenos.yaml', 'por-decidir/2026/de-legal.yaml', 'por-decidir/sin-leer.yaml', 'por-decidir/.yaml']) p;

create temporary table by_the_policy (person uuid, org uuid, path text) on commit drop;
create temporary table by_the_rule (person uuid, org uuid, path text) on commit drop;
grant all on by_the_policy to authenticated;
do $$
declare
  p uuid;
begin
  for p in select id from auth.users loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', p, 'role', 'authenticated')::text, true);
    -- The policy as it was (20261223890000_decision_access.sql), asked of each file past row-level security.
    insert into by_the_rule
    select p, f.org_id, f.path from public.record_files f
    where public.can_read_record_file(f.org_id, f.agent_slug)
      and (f.path !~ '^por-decidir/.*\.ya?ml$'
           or (f.org_id, substring(f.path from '([^/]+)\.ya?ml$')) in (select r.org_id, r.record_id from public.readable_decisions() r)
           or public.is_owner(f.org_id));
    set local role authenticated;
    insert into by_the_policy select p, org_id, path from public.record_files;
    reset role;
  end loop;
end;
$$;
/** What a person reads of an organisation's record. */
create function pg_temp.reads(who text, of_org int) returns text[] language sql as $$
  select coalesce(array_agg(b.path order by b.path collate "C"), '{}') from by_the_policy b
  where b.person = ('00000000-0000-0000-0000-00000000000' || who)::uuid and b.org = ('10000000-0000-0000-0000-00000000000' || of_org)::uuid;
$$;

select is_empty($$ (table by_the_policy except all table by_the_rule) union all (table by_the_rule except all table by_the_policy) $$,
  'every person reads the files the rule for one file lets them read, and no other');
select is(cardinality(pg_temp.reads('a', 1)), 16, 'an owner reads every file');
select is(pg_temp.reads('b', 1),
  array['agentes/taller/AGENTS.md', 'marca/voz.yaml', 'memoria/agentes/nadie/nota.md', 'memoria/agentes/redes/tono.md',
        'memoria/empresa/iva.md', 'por-decidir/README.md', 'por-decidir/de-nadie.yaml', 'por-decidir/de-redes.yml'],
  'a member reads those of no agent hidden from them, and of the decisions they see');
select ok(pg_temp.reads('c', 1) @> array['agentes/ventas/AGENTS.md', 'memoria/agentes/ventas/clientes.md', 'por-decidir/de-ventas.yaml'],
  'who is let in reads the files of an agent hidden from the rest');
select ok(pg_temp.reads('b', 2) @> array['agentes/ventas/AGENTS.md', 'memoria/agentes/ventas/clientes.md', 'por-decidir/de-ventas.yaml'],
  'an agent hidden in one organisation hides nothing of the agent of the same slug in another');
select is(pg_temp.reads('d', 1) || pg_temp.reads('e', 1) || pg_temp.reads('e', 2), '{}'::text[],
  'who is not a member reads none of an organisation''s');

-- What keeps it fast.
select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'record_files' and cmd = 'SELECT'
     and qual ~ 'private\.my_org_ids\(\)' and qual ~ 'private\.hidden_agent_slugs\(\)' and qual !~ 'can_read_record_file|is_owner\('),
  1, 'the policy looks a file up in sets, and calls no function for each');

-- The names of the agents hidden from someone.
select ok(
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where p.proname in ('hidden_agent_slugs', 'my_org_ids', 'my_owned_org_ids') and n.nspname <> 'private'),
  'the sets live in no schema the API serves');
select is(has_schema_privilege('anon', 'private', 'usage'), false, 'nobody signed out may use theirs');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(array['anon', 'service_role']) r
   where n.nspname = 'private' and has_function_privilege(r, p.oid, 'execute')), 0, '... nor call one');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select * from public.hidden_agent_slugs() $$, '42883', null, 'a member finds no such function in a served schema');
select is((select count(*)::int from public.agents where slug in ('ventas', 'legal') and org_id = '10000000-0000-0000-0000-000000000001'), 0,
  '... and does not see the agents themselves');

select * from finish();
rollback;
