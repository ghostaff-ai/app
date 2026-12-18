-- Each agent's trays (20261209950000_trays.sql, docs/plans/ongoing/sede-and-trays.md): whoever may see
-- the agent reads them, another organisation never does; whoever may talk to the agent answers an item
-- with one of its tray's actions, once; only who answered takes it back, while the agent doesn't have
-- it; and only the engine writes the rows. In a tray where each person answers for themselves
-- (20261219000000_tray_answers_per_person.sql) all of that holds per person.
begin;
select plan(51);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Comercial', 'base', 'marketing'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Redes', 'redes', 'marketing');
-- Beto may only read Comercial and doesn't see Legal; Dani talks to Comercial.
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'talk'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'read'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'none');

insert into public.trays (id, org_id, agent_id, name, title, actions, sha) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'radar', 'Radar',
   '[{"id":"embudo","label":"Al embudo"},{"id":"descartar","label":"Descartar"},{"id":"otra","label":"Otra cosa…","needsNote":true}]', 's1'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'contratos', 'Contratos',
   '[{"id":"bien","label":"Bien así"},{"id":"corregir","label":"Corregir"}]', 's2'),
  ('40000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'piezas', 'Piezas',
   '[{"id":"bien","label":"Bien así"},{"id":"no","label":"No"}]', 's3');
insert into public.tray_items (id, org_id, tray_id, agent_id, item_id, position, content) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'asesmus', 0, '{"title":"Asesmus"}'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'club-norte', 1, '{"title":"Club Norte"}'),
  ('50000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'club-sur', 2, '{"title":"Club Sur"}'),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'nda', 0, '{"title":"NDA"}'),
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', 'reel', 0, '{"title":"Reel"}');

select throws_ok(
  $$ insert into public.trays (org_id, agent_id, name, title, actions, sha) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 'x', 'X', '[{"id":"a"},{"id":"b"}]', 'x') $$,
  '23503', null, 'a tray is always in its agent''s organisation');
select throws_ok(
  $$ insert into public.tray_items (org_id, tray_id, agent_id, item_id, position, content) values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'x', 0, '{}') $$,
  '23503', null, '... and an item in its tray''s agent');
select throws_ok(
  $$ update public.trays set actions = '[{"id":"a"}]' where id = '40000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a tray has two or three actions');

set local role authenticated;

-- Beto reads Comercial's tray, not Legal's nor another organisation's, and can't answer.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select array_agg(name order by name) from public.trays), array['radar'], 'a member reads the trays of each agent they may see, not of one they may not, nor another organisation''s');
select is((select count(*)::int from public.tray_items), 3, '... and their items');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'embudo') $$,
  '42501', null, 'a member who may only read the agent does not answer its tray');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000003', 'bien') $$,
  'P0002', null, '... nor one of an agent they may not see, which they learn nothing about');
select throws_ok($$ update public.tray_items set answer = 'embudo' $$, '42501', null, '... nor writes a row');
select throws_ok($$ insert into public.trays (org_id, agent_id, name, title, actions, sha) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'y', 'Y', '[{},{}]', 'y') $$, '42501', null, '... nor makes a tray');

-- Another organisation's owner sees none of it and answers none of it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select array_agg(name) from public.trays), array['piezas'], 'another organisation''s owner reads only her own trays');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'embudo') $$,
  'P0002', null, '... and answers none of another organisation''s items');

-- Dani answers with one of the tray's actions, once.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'archivar') $$,
  '22023', null, 'an answer is one of the tray''s actions');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'embudo', repeat('x', 2001)) $$,
  '22001', null, '... with a note of a sensible length');
select is(
  (select row(answer, answer_note, answered_by_name, written_back_at is null)::text from public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'embudo', '  Habla con el delegado ')),
  '(embudo,"Habla con el delegado",Dani,t)',
  'whoever may talk to the agent answers, signed with her name, waiting to be written back');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'descartar') $$,
  '22023', null, 'an item already answered is refused');
select throws_ok(
  $$ select public.answer_tray_item(gen_random_uuid(), 'embudo') $$,
  'P0002', null, '... and one gone from the tray too');

-- An action that asks for words (20261212500000_tray_note_action.sql) is refused bare.
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000005', 'otra') $$,
  '22023', 'this answer needs a note', 'an action that asks for words is refused without a note');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000005', 'otra', '   ') $$,
  '22023', 'this answer needs a note', '... or with only spaces');
select is(
  (select row(answer, answer_note)::text from public.answer_tray_item('50000000-0000-0000-0000-000000000005', 'otra', 'Ya juegan con nosotros')),
  '(otra,"Ya juegan con nosotros")', '... and taken with one');

-- Only who answered takes it back, while the agent doesn't have it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'only who answered takes the answer back, not even an owner');
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000002') $$,
  '22023', null, 'an item with no answer has none to take back');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is(
  (select row(answer, answer_note, answered_by, answered_at)::text from public.unanswer_tray_item('50000000-0000-0000-0000-000000000001')),
  '(,,,)',
  'who answered takes it back, and the item waits again');

reset role;
update public.tray_items set answer = 'embudo', answered_by = '00000000-0000-0000-0000-00000000000d', answered_at = now(), written_back_at = now()
  where id = '50000000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000002') $$,
  '22023', null, '... but not once it is in the agent''s file');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000004') $$,
  'P0002', null, 'nobody takes back an answer in another organisation');

reset role;
select throws_ok(
  $$ update public.tray_items set answer = null where id = '50000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'an item with no answer has no answer''s time nor its write-back');

-- A tray where each person answers for themselves (20261219000000_tray_answers_per_person.sql).
insert into public.trays (id, org_id, agent_id, name, title, actions, sha, each_person) values
  ('40000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'novedades', 'Novedades',
   '[{"id":"visto","label":"Visto"},{"id":"comentar","label":"Comentar","needsNote":true}]', 's4', true);
insert into public.tray_items (id, org_id, tray_id, agent_id, item_id, position, content) values
  ('50000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001', 'pantalla-1', 0, '{"title":"Pantalla 1"}'),
  ('50000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001', 'pantalla-2', 1, '{"title":"Pantalla 2"}');
select throws_ok(
  $$ insert into public.tray_item_answers (org_id, tray_item_id, agent_id, answer, answered_by)
     values ('10000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000001', 'visto', '00000000-0000-0000-0000-00000000000c') $$,
  '23503', null, 'a person''s answer is always in its item''s organisation');

set local role authenticated;

-- Dani answers: the item stops waiting for her, and only for her.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is(
  (select row(answer, answer_note, answered_by_name, written_back_at is null)::text from public.answer_tray_item('50000000-0000-0000-0000-000000000006', 'visto', ' Muy clara ')),
  '(visto,"Muy clara",Dani,t)',
  'in a tray where each person answers, whoever may talk to the agent answers for herself, signed');
select is(
  (select array_agg(item_id order by item_id) from public.my_waiting_tray_items where tray_id = '40000000-0000-0000-0000-000000000004'),
  array['pantalla-2'], '... and it no longer waits for her');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000006', 'visto') $$,
  '22023', 'tray item already answered', '... nor can she answer it twice');

-- Ana still has it waiting, and the item keeps no single answer.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(
  (select array_agg(item_id order by item_id) from public.my_waiting_tray_items where tray_id = '40000000-0000-0000-0000-000000000004'),
  array['pantalla-1', 'pantalla-2'], '... while it still waits for everyone else');
select is(
  (select answer from public.tray_items where id = '50000000-0000-0000-0000-000000000006'), null,
  '... the item itself holding no single answer');
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000006') $$,
  '42501', 'only who answered can take it back', 'nobody takes back another person''s answer, not even an owner');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000006', 'comentar') $$,
  '22023', 'this answer needs a note', 'an action that asks for words is refused bare here too');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000006', 'archivar') $$,
  '22023', 'not one of the tray''s actions', '... and an answer is one of the tray''s actions');
select is(
  (select row(answer, answered_by_name)::text from public.answer_tray_item('50000000-0000-0000-0000-000000000006', 'visto')),
  '(visto,Ana)', 'another person answers the same item');
select results_eq(
  $$ select answered_by_name, answer, answer_note from public.tray_item_answers where tray_item_id = '50000000-0000-0000-0000-000000000006' order by answered_by_name $$,
  $$ values ('Ana', 'visto', null), ('Dani', 'visto', 'Muy clara') $$,
  '... each answer a row of its own');
select is(
  (select row(answer, answered_by, answered_at)::text from public.unanswer_tray_item('50000000-0000-0000-0000-000000000006')),
  '(,,)', 'a person takes back her own answer');
select is(
  (select array_agg(answered_by_name) from public.tray_item_answers where tray_item_id = '50000000-0000-0000-0000-000000000006'),
  array['Dani'], '... leaving everyone else''s');
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000007') $$,
  '22023', 'tray item not answered', 'an item nobody answered has nothing to take back');

-- Dani takes hers back while the agent doesn't have it; once it does, she can't.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select public.unanswer_tray_item('50000000-0000-0000-0000-000000000006');
select is(
  (select array_agg(item_id order by item_id) from public.my_waiting_tray_items where tray_id = '40000000-0000-0000-0000-000000000004'),
  array['pantalla-1', 'pantalla-2'], 'who takes her answer back has the item waiting again');
select public.answer_tray_item('50000000-0000-0000-0000-000000000007', 'visto');
reset role;
update public.tray_item_answers set written_back_at = now() where tray_item_id = '50000000-0000-0000-0000-000000000007';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000007') $$,
  '22023', 'the agent already has the answer', '... but not once it is in the agent''s file');

-- In an ordinary tray, what waits is what nobody answered, as before.
select is(
  (select array_agg(item_id order by item_id) from public.my_waiting_tray_items where tray_id = '40000000-0000-0000-0000-000000000001'),
  array['asesmus'], 'in an ordinary tray an item answered by anyone waits for nobody');

-- Beto may only read Comercial: he reads everyone's answers to it and gives none.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.tray_item_answers), 1, 'whoever may see the agent reads each person''s answers to its trays');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000006', 'visto') $$,
  '42501', null, '... but who may only read it does not answer');
select throws_ok(
  $$ insert into public.tray_item_answers (org_id, tray_item_id, agent_id, answer, answered_by)
     values ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000001', 'visto', '00000000-0000-0000-0000-00000000000b') $$,
  '42501', null, '... nor writes a row');
select throws_ok($$ update public.tray_item_answers set answer = 'comentar' $$, '42501', null, '... nor changes one');
select throws_ok($$ delete from public.tray_item_answers $$, '42501', null, '... nor deletes one');

-- Another organisation sees none of it and answers none of it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.tray_item_answers), 0, 'another organisation reads none of its people''s answers');
select is(
  (select count(*)::int from public.my_waiting_tray_items where org_id = '10000000-0000-0000-0000-000000000001'), 0,
  '... nor anything waiting in its trays');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000006', 'visto') $$,
  'P0002', 'tray item not found', '... and answers none of its items');
reset role;

-- The view's `select i.*` is frozen when it is made: a column added to tray_items later must be added to it too.
select is(
  (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
   where table_schema = 'public' and table_name = 'my_waiting_tray_items'),
  (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
   where table_schema = 'public' and table_name = 'tray_items'),
  'what waits for a person has every column of tray_items, in order');

select * from finish();
rollback;
