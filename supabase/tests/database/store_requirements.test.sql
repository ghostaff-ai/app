-- What the app stores ask (20261224950000_store_requirements.sql): a person's permission for the AI is theirs alone, and
-- an agent's message is reported by who can read it, with its own words and nothing else; nobody in the app reads a report.
begin;
select plan(41);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'ghostaff-test', 'Ghostaff'),
  ('10000000-0000-0000-0000-000000000003', 'sin-direccion', 'Sin Dirección');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'member', 'Carla'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'owner', 'Beto');
insert into public.agents (id, org_id, name, ghost, department, member_default, is_main, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Pedidos', 'base', 'direccion', 'read', false, null),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Nóminas', 'base', 'finanzas', 'none', false, null),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Dirección', 'base', 'direccion', 'talk', true, '00000000-0000-0000-0000-00000000000b');
insert into public.threads (id, org_id, agent_id, title) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Pedidos'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'Nóminas');
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_agent, author_name, parts, state) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', null, '20000000-0000-0000-0000-000000000001', 'Pedidos',
   '[{"type":"quote","messageId":"40000000-0000-0000-0000-000000000009","authorName":"Ana","kind":"text","text":"lo que dijo Ana"},{"type":"text","text":"Primero"},{"type":"document","path":"x/y.png","name":"nómina de Ana.png"},{"type":"text","text":"Segundo"}]', 'done'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'agent', null, '20000000-0000-0000-0000-000000000002', 'Nóminas', '[{"type":"text","text":"secreto"}]', 'done'),
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000a', null, 'Ana', '[{"type":"text","text":"hola"}]', 'done'),
  ('40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', null, '20000000-0000-0000-0000-000000000001', 'Pedidos', '[{"type":"text","text":"a med"}]', 'working'),
  ('40000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', null, '20000000-0000-0000-0000-000000000001', 'Pedidos', jsonb_build_array(jsonb_build_object('type', 'text', 'text', repeat('a', 5000))), 'done');

-- The permission.
set local role anon;
select throws_ok($$ select public.agree_to_ai(1) $$, '42501', 'permission denied for function agree_to_ai', 'nobody signed out agrees');
select throws_ok($$ select * from public.ai_consents $$, '42501', null, '... nor reads who did');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.agree_to_ai(2) $$, 'Ana agrees');
select results_eq($$ select user_id, version from public.ai_consents $$, $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, 2) $$, '... and reads that she did');
select throws_ok($$ insert into public.ai_consents (user_id, version) values ('00000000-0000-0000-0000-00000000000c', 1) $$, '42501', null, 'nobody writes it for another');
select throws_ok($$ select public.agree_to_ai(0) $$, '23514', null, 'a version that never was is refused');
reset role;
update public.ai_consents set agreed_at = '2026-12-01';
set local role authenticated;
select lives_ok($$ select public.agree_to_ai(1) $$, 'agreeing again to older words');
select results_eq($$ select version, agreed_at::date from public.ai_consents $$, $$ values (2, '2026-12-01'::date) $$, '... keeps the version and the day she did');
select lives_ok($$ select public.agree_to_ai(3) $$, 'agreeing to newer words');
select results_eq($$ select version, agreed_at::date > '2026-12-01' from public.ai_consents $$, $$ values (3, true) $$, '... keeps those, and when');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated", "client_id": "herramienta"}';
select throws_ok($$ select public.agree_to_ai(1) $$, '42501', null, 'a tool signed in as a person doesn''t agree for them');
select throws_ok($$ select public.report_message('40000000-0000-0000-0000-000000000001', 'offensive') $$, '42501', null, '... nor report for them');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is_empty($$ select * from public.ai_consents $$, 'a colleague doesn''t see who agreed');

-- Reporting: who may.
select throws_ok($$ select public.report_message('40000000-0000-0000-0000-000000000002', 'offensive') $$, 'P0002', 'message not found', 'Carla can''t report what she can''t read');
select throws_ok($$ select public.report_message('40000000-0000-0000-0000-000000000099', 'offensive') $$, 'P0002', 'message not found', '... and is told the same of one that isn''t there');
select throws_ok($$ select public.report_message('40000000-0000-0000-0000-000000000003', 'offensive') $$, 'P0002', null, 'a person''s message isn''t reported');
select throws_ok($$ select public.report_message('40000000-0000-0000-0000-000000000004', 'offensive') $$, 'P0002', null, '... nor one still being written');
select throws_ok($$ select public.report_message('40000000-0000-0000-0000-000000000001', 'porque sí') $$, '22023', null, '... nor for a reason we don''t have');
select lives_ok($$ select public.report_message('40000000-0000-0000-0000-000000000001', 'offensive') $$, 'Carla, who may only read the agent, reports its message');
select lives_ok($$ select public.report_message('40000000-0000-0000-0000-000000000001', 'other') $$, '... and again, which changes nothing');
select lives_ok($$ select public.report_message('40000000-0000-0000-0000-000000000005', 'false') $$, 'a very long one goes too');
select throws_ok($$ select * from public.message_reports $$, '42501', null, 'she doesn''t read the reports');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select * from public.message_reports $$, '42501', null, '... nor does the owner of her company');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.report_message('40000000-0000-0000-0000-000000000001', 'offensive') $$, 'P0002', 'message not found', 'another organisation''s owner can''t report it');
select throws_ok($$ select * from public.message_reports $$, '42501', null, '... nor read the reports, in Ghostaff''s own space too');
select throws_ok($$ select public.tell_message_reports('10000000-0000-0000-0000-000000000002') $$, '42501', null, '... nor have them told');
reset role;
set local role anon;
select throws_ok($$ select public.report_message('40000000-0000-0000-0000-000000000001', 'offensive') $$, '42501', 'permission denied for function report_message', 'nobody signed out reports');
reset role;

-- What it keeps.
select results_eq(
  $$ select org_id, user_id, reason, said, carried from public.message_reports where message_id = '40000000-0000-0000-0000-000000000001' $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, '00000000-0000-0000-0000-00000000000c'::uuid, 'offensive', E'Primero\n\nSegundo', array['document']) $$,
  'the message''s own words and that it carried a file: not the quote, nor the file''s name');
select is((select length(said) from public.message_reports where message_id = '40000000-0000-0000-0000-000000000005'), 4000, 'a long one is cut');

-- Telling the founders.
set local role service_role;
select throws_ok($$ select public.tell_message_reports('10000000-0000-0000-0000-000000000003') $$, 'P0002', null, 'with no main agent to tell them, it fails');
select is((select count(*)::int from public.message_reports where told_at is null), 2, '... and both still wait');
select is(public.tell_message_reports('10000000-0000-0000-0000-000000000002'), 2, 'the founders are told of both');
select is(public.tell_message_reports('10000000-0000-0000-0000-000000000002'), 0, '... once');
reset role;
select results_eq(
  $$ select author_agent, ping, parts->0->>'text' like 'Han denunciado 2 mensajes de agentes: engaña o se inventa cosas (1), es ofensivo (1).%',
       parts::text ~ 'Primero|aaaa|Carla|Panadería|nivel' from public.messages where org_id = '10000000-0000-0000-0000-000000000002' $$,
  $$ values ('20000000-0000-0000-0000-000000000003'::uuid, 'te_necesita', true, false) $$,
  'Dirección says how many and why, asking for a person, and never what was said, by whom or where');

-- At most 20 a day.
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state)
select ('50000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent',
  '20000000-0000-0000-0000-000000000001', 'Pedidos', '[{"type":"text","text":"x"}]', 'done' from generate_series(1, 19) i;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select lives_ok($$ select public.report_message(('50000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'other') from generate_series(1, 18) i $$, 'twenty in a day');
select throws_ok($$ select public.report_message('50000000-0000-0000-0000-000000000019', 'other') $$, '54000', 'too many reports today', '... and no more');
reset role;

-- Told again only after three hours, those since then together.
set local role service_role;
select is(public.tell_message_reports('10000000-0000-0000-0000-000000000002'), 0, 'the founders aren''t told again at once');
reset role;
update public.message_reports set told_at = now() - interval '4 hours' where told_at is not null;
set local role service_role;
select is(public.tell_message_reports('10000000-0000-0000-0000-000000000002'), 18, '... and hours later, of all those since');
reset role;

-- The way out.
update public.message_reports set created_at = now() - interval '181 days' where message_id = '40000000-0000-0000-0000-000000000005';
select is(public.forget_old_message_reports(), 1, 'a report goes after 180 days');
delete from public.messages where id = '40000000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.message_reports where message_id is null and said like 'Primero%'), 1, 'a report outlives its message');
delete from auth.users where id = '00000000-0000-0000-0000-00000000000c';
select is((select count(*)::int from public.message_reports), 0, '... and goes with the person who made it');

select * from finish();
rollback;
