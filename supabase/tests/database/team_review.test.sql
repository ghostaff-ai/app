-- Dirección's reviews of the team (20261213200000_team_review.sql, 20261218100000_team_shape.sql): every main agent
-- gets a daily, a weekly and a monthly routine that are nobody's; its organisation's members see them and its owners change them, another
-- organisation's people do neither; and what the reviews proposed is read by the engine alone.
begin;
select plan(20);

create temp table ids (name text primary key, id uuid);
grant select on ids to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');

insert into public.agents (id, org_id, name, ghost, department, member_default, is_main) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'secretaria', 'direccion', 'talk', true),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'read', false),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk', false);

select is(
  (select array_agg(duty || ' ' || array_to_string(weekdays, ',') || ' ' || hour order by duty) from public.agent_routines
   where agent_id = '20000000-0000-0000-0000-000000000001' and created_by is null),
  array['team_daily 1,2,3,4,5 8', 'team_shape 1,2,3,4,5,6,7 10', 'team_weekly 1 9'],
  'a new main agent gets a daily review on weekdays, a weekly one on Mondays and the team''s shape, nobody''s');
select is(
  (select kind || ' ' || month_day || ' ' || hour || ':' || minute from public.agent_routines
   where agent_id = '20000000-0000-0000-0000-000000000001' and duty = 'team_shape'),
  'monthly 1 10:0',
  'the look at the team''s shape is monthly, the first of the month at 10:00');
select is((select count(*)::int from public.agent_routines where agent_id = '20000000-0000-0000-0000-000000000002'), 0,
  'any other agent gets none');

update public.agents set is_main = true where id = '20000000-0000-0000-0000-000000000003';
select is((select count(*)::int from public.agent_routines where agent_id = '20000000-0000-0000-0000-000000000003' and duty is not null), 3,
  'an agent made the main one gets them too');
select public.add_team_review('20000000-0000-0000-0000-000000000001');
update public.agents set is_main = true where id = '20000000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.agent_routines where agent_id = '20000000-0000-0000-0000-000000000001'), 3,
  'never twice');
select throws_ok($$ insert into public.agent_routines (org_id, agent_id, created_by, title, instruction, kind, hour, duty)
  values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'x', 'y', 'days', 8, 'team_daily') $$,
  '23514', null, 'a review is nobody''s: it has no creator');
select throws_ok($$ insert into public.agent_routines (org_id, agent_id, created_by, title, instruction, kind, hour, duty)
  values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', null, 'x', 'y', 'days', 8, 'team_yearly') $$,
  '23514', null, 'a duty is one of the three');

insert into ids select 'daily', id from public.agent_routines where agent_id = '20000000-0000-0000-0000-000000000001' and duty = 'team_daily';

-- One proposal from the daily review, one from an ordinary message, and the other organisation's.
insert into public.threads (id, org_id, agent_id, title, kind) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Dirección', 'agent'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', 'Taller', 'agent');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, routine_id) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Dirección', '[]', 'done',
   (select id from public.agent_routines where agent_id = '20000000-0000-0000-0000-000000000001' and duty = 'team_daily')),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Dirección', '[]', 'done', null),
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'agent', '20000000-0000-0000-0000-000000000003', 'Taller', '[]', 'done',
   (select id from public.agent_routines where agent_id = '20000000-0000-0000-0000-000000000003' and duty = 'team_weekly'));
insert into public.agent_actions (org_id, thread_id, message_id, agent_id, tool, input, label, status) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
   'settings_remove_agent', '{"agent_id": "20000000-0000-0000-0000-000000000002"}', 'Quitar a Redes del equipo', 'rejected'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001',
   'settings_create_agent', '{}', 'Añadir a Ventas al equipo', 'pending'),
  ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000003',
   'settings_create_agent', '{}', 'Añadir a Caja al equipo', 'pending');

-- Decisions a review opened (pedir_decision) are its proposals too: said no to, answered with another option than it
-- recommended (answer_decision stores it as no), answered in words, waiting, withdrawn, or taken as recommended. One opened from an ordinary message, or the other
-- organisation's, is not.
insert into public.decisions (org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on,
    options, recommended_option, answer, answer_option, answered_at, answered_by_name, closed_at, origin_message) values
  ('10000000-0000-0000-0000-000000000001', 'juntar', 'por-decidir/juntar.yaml', 'direccion', 'forma-del-equipo', '¿Juntamos Correo con Dirección?', 'c', 'direccion', current_date,
   '[]', null, 'no', null, now(), 'Ana', null, '40000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000001', 'separar', 'por-decidir/separar.yaml', 'direccion', 'forma-del-equipo', '¿Cómo separamos Redes?', 'c', 'direccion', current_date,
   '[{"id": "a", "texto": "A"}, {"id": "b", "texto": "B"}]', 'a', 'no', 'b', now(), 'Ana', null, '40000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000001', 'reescribir', 'por-decidir/reescribir.yaml', 'direccion', 'forma-del-equipo', '¿Reescribimos a Redes?', 'c', 'direccion', current_date,
   '[]', null, null, null, null, null, null, '40000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000001', 'retirada', 'por-decidir/retirada.yaml', 'direccion', 'forma-del-equipo', '¿Quitamos a Redes?', 'c', 'direccion', current_date,
   '[]', null, null, null, null, null, now(), '40000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000001', 'en-palabras', 'por-decidir/en-palabras.yaml', 'direccion', 'forma-del-equipo', '¿Juntamos Legal con Dirección?', 'c', 'direccion', current_date,
   '[]', null, 'nota', null, now(), 'Ana', null, '40000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000001', 'hecha', 'por-decidir/hecha.yaml', 'direccion', 'forma-del-equipo', '¿Redes a cargo de Dirección?', 'c', 'direccion', current_date,
   '[]', null, 'ok', null, now(), 'Ana', null, '40000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000001', 'pedida', 'por-decidir/pedida.yaml', 'direccion', 'precio', '¿Subimos el pan?', 'c', 'direccion', current_date,
   '[]', null, null, null, null, null, null, '40000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000002', 'caja', 'por-decidir/caja.yaml', 'direccion', 'forma-del-equipo', '¿Juntamos Caja?', 'c', 'taller', current_date,
   '[]', null, null, null, null, null, null, '40000000-0000-0000-0000-000000000003');
update public.decisions set answer_note = 'No, que sigan separados' where record_id = 'en-palabras';

set local role service_role;
select is(
  (select array_agg(tool || ' ' || label || ' ' || status order by label) from public.team_review_proposals('10000000-0000-0000-0000-000000000001', now() - interval '1 day')),
  array[
    'pedir_decision ¿Cómo separamos Redes? rejected',
    'pedir_decision ¿Juntamos Correo con Dirección? rejected',
    'pedir_decision ¿Juntamos Legal con Dirección? rejected',
    'pedir_decision ¿Quitamos a Redes? withdrawn',
    'pedir_decision ¿Redes a cargo de Dirección? done',
    'pedir_decision ¿Reescribimos a Redes? pending',
    'settings_remove_agent Quitar a Redes del equipo rejected'],
  'the engine reads what a review proposed, as a card or a decision, and what became of it: not what someone asked for, nor another organisation''s');
select is(
  (select input from public.team_review_proposals('10000000-0000-0000-0000-000000000001', now() - interval '1 day') where label = '¿Juntamos Correo con Dirección?'),
  '{"tipo": "forma-del-equipo", "pregunta": "¿Juntamos Correo con Dirección?"}'::jsonb,
  'a decision is remembered by its class and its question');
select is((select array_agg(label) from public.team_review_proposals('10000000-0000-0000-0000-000000000001', now() + interval '1 day')), array['¿Reescribimos a Redes?'],
  'only since when it asks, but one still waiting always');

set local role authenticated;
-- Bea, a member of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.agent_routines where duty is not null), 3, 'a member sees her organisation''s reviews, only');
select throws_ok($$ select public.set_routine_paused((select id from public.agent_routines where duty = 'team_daily'), true) $$,
  '42501', null, 'a member who is not an owner may not pause one');
select throws_ok($$ select * from public.team_review_proposals('10000000-0000-0000-0000-000000000001', now() - interval '1 day') $$,
  '42501', null, 'nor read what they proposed');
select throws_ok($$ select public.add_team_review('20000000-0000-0000-0000-000000000002') $$, '42501', null, 'nor give an agent reviews');

-- Ola, owner of the garage.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.agent_routines where org_id = '10000000-0000-0000-0000-000000000001'), 0,
  'another organisation''s owner sees none of them');
select throws_ok($$ select public.set_routine_paused((select id from ids where name = 'daily'), true) $$,
  '42501', null, '... and may not pause one');

-- Ana, owner of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_routine_paused((select id from public.agent_routines where duty = 'team_daily'), true) $$,
  'an owner pauses the daily review');
select throws_ok($$ select public.delete_routine((select id from ids where name = 'daily')) $$, '22023', null, '... but never deletes it');
select lives_ok($$ select public.update_routine((select id from public.agent_routines where duty = 'team_weekly'), 'Repaso semanal', 'Mira el equipo', 'days', '{5}'::smallint[], null::smallint, 17::smallint, 0::smallint) $$,
  '... and moves the weekly one to Fridays at five');
reset role;
select is((select array_agg(paused::text || ' ' || array_to_string(weekdays, ',') || ' ' || hour order by duty) from public.agent_routines where agent_id = '20000000-0000-0000-0000-000000000001'),
  array['true 1,2,3,4,5 8', 'false 1,2,3,4,5,6,7 10', 'false 5 17'], 'and so they are');

select * from finish();
rollback;
