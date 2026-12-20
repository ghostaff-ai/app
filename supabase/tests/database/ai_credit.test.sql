-- A monthly credit on an API key (20261220200000_ai_credit.sql): set only by its organisation's owner, only on an
-- Anthropic key, never by writing the table; what it spent is read only by the engine (service role).
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'bea@example.com'),
  ('00000000-0000-0000-0000-0000000000f3', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('31000000-0000-0000-0000-000000000001', 'panaderia-credit', 'Panadería'),
  ('31000000-0000-0000-0000-000000000002', 'taller-credit', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('31000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f1', 'owner', 'Ana'),
  ('31000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f2', 'member', 'Bea'),
  ('31000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000f3', 'owner', 'Carla');
insert into public.connections (id, org_id, kind, provider, method, hint, connected_by_name) values
  ('32000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'ai', 'anthropic', 'api_key', 'k1', 'Ana'),
  ('32000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000001', 'ai', 'claude', 'subscription', 's1', 'Ana');

set local role authenticated;

-- Ana, the owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f1", "role": "authenticated"}';
select lives_ok($$ select public.set_ai_credit('32000000-0000-0000-0000-000000000001', 200, '2026-12-19T23:14:00Z') $$, 'the owner says the key carries a monthly credit');
select results_eq(
  $$ select credit_usd, credit_renews_at from public.connections where id = '32000000-0000-0000-0000-000000000001' $$,
  $$ values (200.00::numeric(10, 2), '2026-12-19T23:14:00Z'::timestamptz) $$,
  '... and it is stored'
);
select throws_ok($$ select public.set_ai_credit('32000000-0000-0000-0000-000000000002', 200, now()) $$, '22023', null, '... never on a subscription');
select throws_ok($$ select public.set_ai_credit('32000000-0000-0000-0000-000000000001', 200, null) $$, '22023', null, '... never without when it renews');
select throws_ok($$ select public.set_ai_credit('32000000-0000-0000-0000-000000000001', 0, now()) $$, '22023', null, '... never of nothing');
select throws_ok($$ update public.connections set credit_usd = 5 where id = '32000000-0000-0000-0000-000000000001' $$, '42501', null, '... and never by writing the table');
select throws_ok($$ select public.ai_credit_spent('32000000-0000-0000-0000-000000000001', now()) $$, '42501', null, '... nor does she read what it spent through the engine''s function');

-- Bea, a member.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f2", "role": "authenticated"}';
select throws_ok($$ select public.set_ai_credit('32000000-0000-0000-0000-000000000001', null, null) $$, '42501', null, 'a member does not change it');

-- Carla, another organisation's owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f3", "role": "authenticated"}';
select throws_ok($$ select public.set_ai_credit('32000000-0000-0000-0000-000000000001', null, null) $$, '42501', null, 'another organisation''s owner does not change it');
select is((select count(*)::int from public.connections where id = '32000000-0000-0000-0000-000000000001'), 0, '... nor sees it');

reset role;
select is((select credit_usd from public.connections where id = '32000000-0000-0000-0000-000000000001'), 200.00::numeric(10, 2), 'what the owner set stands');

-- The owner clears it.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f1", "role": "authenticated"}';
select public.set_ai_credit('32000000-0000-0000-0000-000000000001', null, null);
reset role;
select is((select credit_renews_at from public.connections where id = '32000000-0000-0000-0000-000000000001'), null, 'the owner takes it away');

select * from finish();
rollback;
