-- Each agent's collections (20261209970000_collections.sql, docs/plans/ongoing/sede-and-trays.md):
-- whoever may see the agent reads them, another organisation never does; whoever may talk to the agent
-- moves an item to one of its collection's stages; moving it back to the file's stage takes the move
-- away (the app's undo); and only the engine writes the rows.
begin;
select plan(20);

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

insert into public.collections (id, org_id, agent_id, name, title, stages, sha) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'organizadores', 'Organizadores',
   '[{"id":"identificado","name":"Identificado"},{"id":"contactado","name":"Contactado"},{"id":"activo","name":"Activo"}]', 's1'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'casos', 'Casos',
   '[{"id":"abierto","name":"Abierto"},{"id":"cerrado","name":"Cerrado"}]', 's2'),
  ('40000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'piezas', 'Piezas',
   '[{"id":"idea","name":"Idea"},{"id":"hecha","name":"Hecha"}]', 's3');
insert into public.collection_items (id, org_id, collection_id, agent_id, item_id, position, stage, content) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'club-mus', 0, 'identificado', '{"title":"Club"}'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'pena-norte', 1, 'contactado', '{"title":"Peña"}'),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'caso-1', 0, 'abierto', '{"title":"Caso"}'),
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', 'reel', 0, 'idea', '{"title":"Reel"}');

select throws_ok(
  $$ insert into public.collections (org_id, agent_id, name, title, stages, sha) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 'x', 'X', '[{"id":"a"},{"id":"b"}]', 'x') $$,
  '23503', null, 'a collection is always in its agent''s organisation');
select throws_ok(
  $$ insert into public.collection_items (org_id, collection_id, agent_id, item_id, position, stage, content) values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'x', 0, 'a', '{}') $$,
  '23503', null, '... and an item in its collection''s agent');
select throws_ok(
  $$ update public.collections set stages = '[{"id":"a"}]' where id = '40000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a collection has two to eight stages');
select throws_ok(
  $$ update public.collection_items set moved_to = 'activo' where id = '50000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a move says where from and when');

set local role authenticated;

-- Beto reads Comercial's collection, not Legal's nor another organisation's, and moves nothing.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select array_agg(name order by name) from public.collections), array['organizadores'], 'a member reads the collections of each agent they may see, not of one they may not, nor another organisation''s');
select is((select count(*)::int from public.collection_items), 2, '... and their items');
select throws_ok(
  $$ select public.move_collection_item('50000000-0000-0000-0000-000000000001', 'contactado') $$,
  '42501', null, 'a member who may only read the agent moves nothing');
select throws_ok(
  $$ select public.move_collection_item('50000000-0000-0000-0000-000000000003', 'cerrado') $$,
  'P0002', null, '... nor in an agent they may not see, which they learn nothing about');
select throws_ok($$ update public.collection_items set stage = 'activo' $$, '42501', null, '... nor writes a row');

-- Another organisation's owner sees none of it and moves none of it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select array_agg(name) from public.collections), array['piezas'], 'another organisation''s owner reads only her own collections');
select throws_ok(
  $$ select public.move_collection_item('50000000-0000-0000-0000-000000000001', 'activo') $$,
  'P0002', null, '... and moves none of another organisation''s items');

-- Dani moves an item to one of the collection's stages.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok(
  $$ select public.move_collection_item('50000000-0000-0000-0000-000000000001', 'cerrado') $$,
  '22023', null, 'a move goes to one of the collection''s stages');
select is(
  (select row(stage, moved_to, moved_from, moved_by_name, written_back_at is null)::text from public.move_collection_item('50000000-0000-0000-0000-000000000001', 'contactado')),
  '(identificado,contactado,identificado,Dani,t)',
  'whoever may talk to the agent moves an item, signed with her name, waiting to be written back');
select is(
  (select row(moved_to, moved_from)::text from public.move_collection_item('50000000-0000-0000-0000-000000000001', 'activo')),
  '(activo,identificado)',
  'moved again, it still says the stage the file has');
select is(
  (select row(stage, moved_to, moved_from, moved_at)::text from public.move_collection_item('50000000-0000-0000-0000-000000000001', 'identificado')),
  '(identificado,,,)',
  'moved back to the file''s stage, the move is gone: the undo');

-- Once written back, the file has the move: moving on starts from it.
reset role;
update public.collection_items set moved_to = 'activo', moved_from = 'contactado', moved_at = now(), written_back_at = now()
  where id = '50000000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(
  (select row(moved_to)::text from public.move_collection_item('50000000-0000-0000-0000-000000000002', 'activo')),
  '(activo)',
  'a move to where it already shows changes nothing');
select is(
  (select row(moved_to, moved_from, moved_by_name, written_back_at is null)::text from public.move_collection_item('50000000-0000-0000-0000-000000000002', 'identificado')),
  '(identificado,activo,Ana,t)',
  'a move after one written back starts from the stage the file has now');
select is(
  (select row(moved_to, moved_from)::text from public.move_collection_item('50000000-0000-0000-0000-000000000002', 'activo')),
  '(,)',
  '... and moving it back there takes it away');
select throws_ok(
  $$ select public.mark_collection_moves_written('[]') $$,
  '42501', null, 'only the engine marks a move written');

reset role;
select is((select count(*)::int from public.collection_items where moved_to is not null), 0, 'nothing else moved');

select * from finish();
rollback;
