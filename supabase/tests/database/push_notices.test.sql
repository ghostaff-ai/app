-- The engine's notices (20261211100000_push_notices.sql): one per person and key, only for a member who has not
-- switched the organisation's pushes off, queued only by the service role; the outbox drains them like any push.
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'jaime', 'Jaime');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea');

create function pg_temp.notice(person uuid, key text) returns boolean language sql as $$
  select public.queue_notice(person, '10000000-0000-0000-0000-000000000001', 'Jaime', 'Tu permiso con CaixaBank caduca el 12 de marzo.',
    '{"kind": "notice", "orgId": "10000000-0000-0000-0000-000000000001", "route": "/empresa/conexiones/banco"}'::jsonb, key);
$$;

set local role service_role;

select is(pg_temp.notice('00000000-0000-0000-0000-00000000000a', 'bank-expiry:b1:2027-03-12'), true, 'a notice is queued');
select is(pg_temp.notice('00000000-0000-0000-0000-00000000000a', 'bank-expiry:b1:2027-03-12'), false, '... once per person and key');
select is(pg_temp.notice('00000000-0000-0000-0000-00000000000a', 'bank-expiry:b1:2027-09-08'), true, '... a new expiry is a new notice');
select is(pg_temp.notice('00000000-0000-0000-0000-00000000000c', 'bank-expiry:b1:2027-03-12'), false, 'never to someone outside the organisation');
select results_eq(
  $$ select user_id, kind, collapse_id, data->>'route' from public.push_outbox where org_id = '10000000-0000-0000-0000-000000000001' order by collapse_id $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, 'notice'::text, 'bank-expiry:b1:2027-03-12'::text, '/empresa/conexiones/banco'::text),
            ('00000000-0000-0000-0000-00000000000a'::uuid, 'notice'::text, 'bank-expiry:b1:2027-09-08'::text, '/empresa/conexiones/banco'::text) $$,
  'what is queued: the person, the key and where a tap goes');
select throws_ok($$ select pg_temp.notice('00000000-0000-0000-0000-00000000000a', '') $$, '22023', null, 'a notice needs a key');
select throws_ok($$ select pg_temp.notice('00000000-0000-0000-0000-00000000000a', repeat('k', 65)) $$, '22023', null, '... of 64 characters at most');

reset role;
-- Bea switched the company's pushes off.
insert into public.push_mutes (user_id, org_id, kind) values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'all');
set local role service_role;
select is(pg_temp.notice('00000000-0000-0000-0000-00000000000b', 'bank-expiry:b1:2027-03-12'), false, 'nothing for someone who switched the company off');

-- The drain claims a notice like any other push.
select is((select count(*)::int from public.claim_pushes(1000) c where c.kind = 'notice' and c.org_id = '10000000-0000-0000-0000-000000000001'), 2, 'the drain claims the notices');

reset role;
select throws_ok(
  $$ insert into public.push_outbox (user_id, kind, title, body) values ('00000000-0000-0000-0000-00000000000a', 'notice', 't', 'b') $$,
  '23514', null, 'a notice belongs to an organisation and has a key');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select pg_temp.notice('00000000-0000-0000-0000-00000000000a', 'bank-expiry:b9:2027-03-12') $$, '42501', null, 'a person cannot queue a notice');
reset role;
set local role anon;
select throws_ok($$ select pg_temp.notice('00000000-0000-0000-0000-00000000000a', 'bank-expiry:b9:2027-03-12') $$, '42501', null, '... nor anyone signed out');

select * from finish();
rollback;
