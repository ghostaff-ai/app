-- Each agent's photo (20261128980000_agent_photos.sql, docs/plans/ongoing/agent-photo.md): whoever
-- may see the agent reads it, nobody else does, another organisation never does, and only the
-- engine writes it.
begin;
select plan(24);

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
insert into public.agents (id, org_id, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Cuentas', 'finanzas', 'finanzas'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Redes', 'redes', 'marketing'),
  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Comercial', 'base', 'marketing');
-- Beto doesn't see Legal.
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'none');

insert into public.agent_photos (agent_id, org_id, blocks, sha) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '[{"kind":"figure","title":"Saldo","value":1}]', 'a1'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '[]', 'a2'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '[]', 'a3');
-- A block each of two agents proposes (20261129370000_photo_proposals.sql): Legal's, which Beto doesn't see, and Redes', in the other organisation.
update public.agent_photos set proposal = '{"title":"Contratos","why":null,"block":{"kind":"figure","title":"Contratos","value":3}}'
  where agent_id in ('30000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003');
-- The whole photo, as the app draws it from 2026-12-09 (20261209960000_photo_drawn_blocks.sql): a cohorts block, and Legal's proposal.
update public.agent_photos set drawn_blocks = '[{"kind":"cohorts","title":"Vuelven","unit":"%","period":"mes","cohorts":[{"label":"oct","values":[100,40]}],"highlight":null}]'
  where agent_id = '30000000-0000-0000-0000-000000000001';

select throws_ok(
  $$ insert into public.agent_photos (agent_id, org_id, sha) values ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'x') $$,
  '23503', null, 'a photo is always in its agent''s organisation');
select throws_ok(
  $$ update public.agent_photos set blocks = (select jsonb_agg(x) from generate_series(1, 13) x) where agent_id = '30000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'at most twelve blocks');
select throws_ok(
  $$ update public.agent_photos set proposal = '[]' where agent_id = '30000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a proposal is one block, never a list');
select throws_ok(
  $$ update public.agent_photos set drawn_blocks = (select jsonb_agg(x) from generate_series(1, 13) x) where agent_id = '30000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'the whole photo has at most twelve blocks too');
select throws_ok(
  $$ update public.agent_photos set drawn_proposal = '[]' where agent_id = '30000000-0000-0000-0000-000000000001' $$,
  '23514', null, '... and its proposal is one block');

select is(
  (select settings from public.agent_photos where agent_id = '30000000-0000-0000-0000-000000000001'),
  '{"order": [], "widgets": []}'::jsonb,
  'a photo starts with no widget settings');
select throws_ok(
  $$ update public.agent_photos set settings = '{"order": []}' where agent_id = '30000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'settings keep their order and their widgets');
select throws_ok(
  $$ update public.agent_photos set archived = (select jsonb_agg(x) from generate_series(1, 31) x) where agent_id = '30000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'at most thirty blocks put away');

-- The engine deployed before the migration writes only `blocks` and `proposal`: the whole photo follows them.
select is(
  (select drawn_proposal->>'title' from public.agent_photos where agent_id = '30000000-0000-0000-0000-000000000002'),
  'Contratos', 'a proposal written only the old way is the whole proposal too');
update public.agent_photos set blocks = '[{"kind":"figure","title":"Firmados","value":2}]' where agent_id = '30000000-0000-0000-0000-000000000002';
select is(
  (select drawn_blocks->0->>'title' from public.agent_photos where agent_id = '30000000-0000-0000-0000-000000000002'),
  'Firmados', '... and so are blocks written only the old way');
-- The new engine writes all four: what it gives the whole photo stays.
update public.agent_photos set blocks = '[]', drawn_blocks = '[{"kind":"cohorts","title":"Nuevo"}]' where agent_id = '30000000-0000-0000-0000-000000000002';
select is(
  (select drawn_blocks->0->>'title' from public.agent_photos where agent_id = '30000000-0000-0000-0000-000000000002'),
  'Nuevo', 'a write of the whole photo is kept as written');
insert into public.agent_photos (agent_id, org_id, sha, blocks, drawn_blocks) values
  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'a4', '[{"kind":"list","title":"Viejo","items":[]}]', '[{"kind":"cohorts","title":"Entero"}]');
select is(
  (select drawn_blocks->0->>'title' from public.agent_photos where agent_id = '30000000-0000-0000-0000-000000000004'),
  'Entero', '... also when it is the first');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(
  (select array_agg(agent_id::text) from public.agent_photos),
  array['30000000-0000-0000-0000-000000000001'],
  'a member reads the photo of each agent they may see, not of one they may not, nor another organisation''s');
select is(
  (select count(*)::int from public.agent_photos where proposal is not null),
  0,
  '... nor the proposal of an agent they may not see, nor another organisation''s');
select is(
  (select array_agg(drawn_blocks->0->>'kind') from public.agent_photos),
  array['cohorts'],
  '... and reads the whole photo');
select is(
  (select count(*)::int from public.agent_photos where drawn_proposal is not null),
  0,
  '... but no whole proposal of an agent they may not see, nor another organisation''s');
select throws_ok(
  $$ update public.agent_photos set drawn_blocks = '[]' $$,
  '42501', null, '... and changes none of it: only the engine writes it');
select throws_ok(
  $$ update public.agent_photos set sha = 'x' $$,
  '42501', null, '... and changes none');
select throws_ok(
  $$ update public.agent_photos set settings = '{"order": [], "widgets": []}' $$,
  '42501', null, '... nor the widgets'' look people chose: only the engine writes it');
select throws_ok(
  $$ update public.agent_photos set proposal = null $$,
  '42501', null, '... nor answers a proposal: only the engine writes it');
select throws_ok(
  $$ insert into public.agent_photos (agent_id, org_id, sha) values ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'x') $$,
  '42501', null, '... nor writes one');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*)::int from public.agent_photos), 2, 'an owner reads every agent''s photo of her organisation');
select throws_ok($$ delete from public.agent_photos $$, '42501', null, '... and deletes none');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is(
  (select array_agg(agent_id::text order by agent_id) from public.agent_photos),
  array['30000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000004'],
  'another organisation''s owner reads only her own');

select * from finish();
rollback;
