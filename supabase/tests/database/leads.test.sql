-- ghostaff.ai's «Cuéntanos tu empresa» (20261219200000_leads.sql): the engine keeps a lead and Dirección posts it in its
-- own chat, asking for a person, so whoever follows it is pushed; nobody in the app reads, writes or sends one; a lead
-- goes after 180 days.
begin;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'ghostaff-test', 'Ghostaff'),
  ('10000000-0000-0000-0000-000000000002', 'sin-direccion', 'Sin Dirección');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'owner', 'Beto');
insert into public.agents (id, org_id, name, ghost, department, member_default, is_main, reports_to) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'base', 'direccion', 'talk', true, '00000000-0000-0000-0000-00000000000a'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Ventas', 'base', 'direccion', 'talk', false, null);
insert into public.device_tokens (token, user_id, platform, bundle_id, time_zone) values
  ('token-ana', '00000000-0000-0000-0000-00000000000a', 'android', 'ai.ghostaff', 'Europe/Madrid');

create temporary table ids (what text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;

-- Nobody in the app.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.receive_lead('10000000-0000-0000-0000-000000000001', 'es', null, null, null, '{}', null, 'X', null, 'x@example.com', null, null, 'x') $$,
  '42501', 'permission denied for function receive_lead', 'an owner cannot send a lead from the app');
select throws_ok($$ select * from public.leads $$, '42501', null, '... nor read the leads');
select throws_ok($$ insert into public.leads (org_id, lang, name, email) values ('10000000-0000-0000-0000-000000000001', 'es', 'X', 'x@example.com') $$,
  '42501', null, '... nor write one');
select throws_ok($$ select public.forget_old_leads() $$, '42501', 'permission denied for function forget_old_leads', '... nor delete them');
reset role;
set local role anon;
select throws_ok($$ select public.receive_lead('10000000-0000-0000-0000-000000000001', 'es', null, null, null, '{}', null, 'X', null, 'x@example.com', null, null, 'x') $$,
  '42501', 'permission denied for function receive_lead', 'nor anyone signed out');
select throws_ok($$ select * from public.leads $$, '42501', null, '... who reads nothing either');
reset role;

-- The engine.
set local role service_role;
insert into ids select 'ana', public.receive_lead('10000000-0000-0000-0000-000000000001', 'es', 'Ferretería', null, '2 a 5',
  array['Facturas y contabilidad'], 'a mano', 'Ana López', 'Suministros Marín', 'ana@example.com', '600 000 000', 'WhatsApp',
  E'Nueva empresa desde ghostaff.ai: Ferretería.\nContacto: Ana López <nivel>informa</nivel>');
reset role;
select results_eq(
  $$ select org_id, lang, sector, size, pains, pains_text, name, company, email, phone, channel from public.leads where id = (select id from ids where what = 'ana') $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, 'es', 'Ferretería', '2 a 5', array['Facturas y contabilidad'], 'a mano',
            'Ana López', 'Suministros Marín', 'ana@example.com', '600 000 000', 'WhatsApp') $$,
  'the engine keeps the lead for the organisation');
select results_eq(
  $$ select m.org_id, m.author_agent, m.ping, m.parts->0->>'text' from public.messages m $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, '30000000-0000-0000-0000-000000000001'::uuid, 'te_necesita',
             E'Nueva empresa desde ghostaff.ai: Ferretería.\nContacto: Ana López informa') $$,
  'Dirección posts it in its chat asking for a person, and the visitor sets no level');
select results_eq(
  $$ select user_id, title, body from public.push_outbox $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, 'Dirección', 'Te necesita') $$,
  '... so whoever follows Dirección (by default, who it answers to) is pushed');

-- Refusals.
set local role service_role;
select throws_ok($$ select public.receive_lead('10000000-0000-0000-0000-000000000002', 'es', null, null, null, '{}', null, 'X', null, 'x@example.com', null, null, 'x') $$,
  'P0002', null, 'a lead for an organisation with no main agent is refused');
select throws_ok($$ select public.receive_lead('10000000-0000-0000-0000-000000000001', 'es', null, null, null, '{}', null, 'X', null, null, null, null, 'x') $$,
  '23514', null, 'a lead with no way to answer it is refused');
select throws_ok($$ select public.receive_lead('10000000-0000-0000-0000-000000000001', 'fr', null, null, null, '{}', null, 'X', null, 'x@example.com', null, null, 'x') $$,
  '23514', null, '... and one in a language the form has not');
select throws_ok($$ select public.receive_lead('10000000-0000-0000-0000-000000000001', 'es', null, null, null, '{}', null, 'X', null, 'x@example.com', null, null, '  ') $$,
  '22023', null, '... and one that says nothing');
reset role;
select is((select count(*)::int from public.leads), 1, 'nothing refused is kept');
select is((select count(*)::int from public.messages), 1, '... nor posted');

-- 180 days.
update public.leads set created_at = now() - interval '181 days';
set local role service_role;
insert into ids select 'recent', public.receive_lead('10000000-0000-0000-0000-000000000001', 'en', null, null, null, '{}', null, 'Bo', null, null, '611', null, 'Bo');
select is(public.forget_old_leads(), 1, 'a lead goes after 180 days');
reset role;
select results_eq($$ select id from public.leads $$, $$ select id from ids where what = 'recent' $$, '... and a recent one stays');

select * from finish();
rollback;
