-- Every agent has a slug (20261128600000_agent_memories.sql, docs/plans/ongoing/agent-context.md PR 2):
-- its folders' name in the record. Who reads those folders is record_files.test.sql.
begin;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

-- The slug: from the name, accents and spaces aside, unique in the organisation, kept when given.
insert into public.agents (id, org_id, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Atención al Cliente', 'finanzas', 'finanzas'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Atención al cliente', 'finanzas', 'finanzas'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '2º Finanzas', 'finanzas', 'finanzas'),
  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Atención al cliente', 'finanzas', 'finanzas');
insert into public.agents (id, org_id, name, ghost, department, slug) values
  ('30000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'Legal', 'finanzas', 'finanzas', 'abogado');

select is((select slug from public.agents where id = '30000000-0000-0000-0000-000000000001'), 'atencion-al-cliente', 'a new agent gets its slug from its name');
select is((select slug from public.agents where id = '30000000-0000-0000-0000-000000000002'), 'atencion-al-cliente-2', 'a taken slug gets a suffix');
select is((select slug from public.agents where id = '30000000-0000-0000-0000-000000000003'), 'agente-2-finanzas', 'a slug always starts with a letter');
select is((select slug from public.agents where id = '30000000-0000-0000-0000-000000000004'), 'atencion-al-cliente', 'unique in its organisation only');
select is((select slug from public.agents where id = '30000000-0000-0000-0000-000000000005'), 'abogado', 'a slug given is kept');
select is(public.agent_slug_for('10000000-0000-0000-0000-000000000001', repeat('muy largo ', 10)), 'muy-largo-muy-largo-muy-largo-muy-largo-m', 'never longer than a slug may be');

select * from finish();
rollback;
