-- A message as a person's own words (20261217400000_lesson_messages.sql): every function that writes as a person says
-- whether what it stores was passed on, nobody changes that, and only the engine reads or fills the queue with it.
begin;
select plan(22);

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
insert into public.agents (id, org_id, name, slug, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Ventas', 'ventas', 'base', 'marketing', 'talk');
insert into public.decisions (id, org_id, agent_id, record_id, source_path, created_on, proposed_by, area, kind, question, context) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
   'd-1', 'por-decidir/d-1.yaml', '2026-12-01', 'ventas', 'ventas', 'precio', '¿Subo el precio?', 'Ha subido la harina.');
insert into public.agent_photos (agent_id, org_id, blocks, skipped, sha, updated_at, proposal) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '[]', '[]', 'x', now(),
   '{"title": "Pedidos", "why": "Verlos.", "block": {"kind": "list", "title": "Pedidos", "items": []}}');
insert into public.threads (id, org_id, agent_id, title, kind) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Ventas', 'agent');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, created_at) values
  ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   'agent', '30000000-0000-0000-0000-000000000001', 'Ventas', '[{"type": "text", "text": "El informe."}]', now() - interval '50 minutes');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
insert into ids select 'decision', id from public.ask_about_decision('40000000-0000-0000-0000-000000000001', 'Sobre la decisión');
insert into ids select 'proposal', id from public.ask_about_proposal('30000000-0000-0000-0000-000000000001', 'Pedidos', 'Sobre la foto');
insert into ids select 'quoting', id from public.post_message('20000000-0000-0000-0000-000000000001', 'Con cita', '60000000-0000-0000-0000-000000000001');
insert into ids select 'forward', id from public.forward_to_agent('60000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001');
insert into ids select 'written', id from public.chat_with('30000000-0000-0000-0000-000000000001', 'Mejor en tres líneas');
select lives_ok($$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001',
  '[{"key": "telegram:1:1", "at": "2026-01-01T10:00:00Z", "author": "00000000-0000-0000-0000-00000000000a", "text": "Siempre en tres líneas"}]') $$, 'an owner imports a chat');

select is((select passed_on from public.messages where id = (select id from ids where name = 'written')), false, 'what is written in the chat is the person''s own');
select is((select passed_on from public.messages where id = (select id from ids where name = 'quoting')), false, '... under a quote too');
select is((select passed_on from public.messages where id = (select id from ids where name = 'decision')), false, '... and about a decision');
select is((select passed_on from public.messages where id = (select id from ids where name = 'proposal')), false, '... and about a proposal');
select is((select passed_on from public.messages where id = (select id from ids where name = 'forward')), true, 'what is forwarded is passed on');
select is((select passed_on from public.edit_message((select id from ids where name = 'forward'), 'Siempre así')), true, '... and stays so when edited');
select is((select passed_on from public.messages where import_key = 'telegram:1:1'), null, 'what is imported is not said to be anybody''s own');

-- The owner, a member and someone of another organisation: the queue is the engine's.
select throws_ok($$ update public.messages set passed_on = false $$, '42501', null, 'an owner does not change it');
select throws_ok($$ select * from public.lesson_messages_to_check() $$, '42501', null, '... nor reads what the engine checks');
select throws_ok($$ select public.queue_lesson_messages('{}', '{}') $$, '42501', null, '... nor fills the queue');
select throws_ok($$ select public.lesson_message_words('60000000-0000-0000-0000-000000000001') $$, '42501', null, '... nor asks for a message''s words');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select * from public.lesson_messages_to_check() $$, '42501', null, 'a member does not read them');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select * from public.lesson_messages_to_check(array['panaderia']) $$, '42501', null, 'another organisation''s owner does not read them');
select throws_ok($$ select public.queue_lesson_messages(array[(select id from ids where name = 'written')], '{}') $$, '42501', null, '... nor fills the queue');
select throws_ok($$ select public.lesson_message_words((select id from ids where name = 'written')) $$, '42501', null, '... nor asks for a message''s words');
reset role;

-- As if all of it had been written 40 minutes ago, a second apart.
update public.messages m set created_at = now() - interval '40 minutes' - make_interval(secs => o.n)
from (values ('decision', 4), ('proposal', 3), ('quoting', 2), ('forward', 1), ('written', 0)) as o(name, n)
join ids on ids.name = o.name
where m.id = ids.id;

set local role service_role;
select results_eq($$ select words, stopped from public.lesson_messages_to_check(array['panaderia']) $$,
  $$ values ('Sobre la decisión', false), ('Sobre la foto', false), ('Con cita', false), ('Mejor en tres líneas', false) $$,
  'the engine reads the person''s own words, not what was forwarded, quoted or imported');
select is((select count(*) from public.lesson_messages_to_check(array['taller'])), 0::bigint, '... of the organisations it names');
select lives_ok($$ select public.queue_lesson_messages(array[(select id from ids where name = 'written'), (select id from ids where name = 'forward')], array[(select id from ids where name = 'quoting')]) $$, 'the engine settles them');
select results_eq($$ select state from public.lesson_reviews order by state $$, $$ values ('unmatched'), ('waiting') $$, '... but not what was passed on');
select results_eq($$ select source, words from public.claim_lesson_reviews('30000000-0000-0000-0000-000000000001') $$,
  $$ values ('chat_before', 'Sobre la decisión'), ('chat_before', 'Sobre la foto'), ('chat_before', 'Con cita'), ('chat', 'Mejor en tres líneas') $$,
  'and takes the correction with what the person wrote before it');
select throws_ok($$ insert into public.lesson_reviews (org_id, agent_id, person_id) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a') $$,
  '23514', null, 'a review is of an answer or a message');

select * from finish();
rollback;
