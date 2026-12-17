-- The answers that cite the record (20261217990000_record_questions.sql): the engine's, that nobody in the app reads
-- or changes, their own organisation's member or another's.
begin;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, slug, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'direccion', 'base', 'direccion', 'talk');
insert into public.threads (id, org_id, agent_id, title) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Dirección');
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts) values
  ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '[{"type": "text", "text": "¿Cómo facturamos?"}]');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts) values
  ('50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   'agent', '30000000-0000-0000-0000-000000000001', 'Dirección', '[{"type": "text", "text": "No lo tengo en el registro."}]');

set local role service_role;
select lives_ok($$
  insert into public.record_questions (org_id, agent_id, reply_id, asked_id, asked_by, missing)
  values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002',
          '50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Cómo facturáis')
$$, 'the engine keeps an answer the record did not hold');
select throws_ok($$
  insert into public.record_questions (org_id, agent_id, reply_id) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001')
$$, '23514', null, 'a row says something: files, or what is missing');
select throws_ok($$
  insert into public.record_questions (org_id, agent_id, reply_id, missing) values
  ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'x')
$$, '23503', null, 'its agent is of its own organisation');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select * from public.record_questions $$, '42501', null, 'an owner of the organisation does not read them');
select throws_ok($$ insert into public.record_questions (org_id, agent_id, reply_id, missing) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'x') $$,
  '42501', null, '... nor writes one');
select throws_ok($$ delete from public.record_questions $$, '42501', null, '... nor deletes them');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select * from public.record_questions $$, '42501', null, 'another organisation''s owner does not read them');
select throws_ok($$ update public.record_questions set missing = 'y' $$, '42501', null, '... nor changes them');
reset role;
select ok((select relrowsecurity from pg_class where oid = 'public.record_questions'::regclass), 'row-level security is on');

delete from public.messages where id = '50000000-0000-0000-0000-000000000002';
select is((select count(*) from public.record_questions)::int, 0, 'deleting the reply takes its row with it');

select * from finish();
rollback;
