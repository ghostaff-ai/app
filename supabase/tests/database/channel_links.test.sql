-- Ghostaff in WhatsApp (20261201500000_channel_links.sql): a person gets a code for themselves only,
-- reads and removes only their own link, and never sees anyone's codes or the handled message ids. Only
-- the engine links a sender, and the newest code wins a number.
begin;
select plan(23);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com');

-- What the engine wrote before: Bea's WhatsApp, and a handled message.
insert into public.channel_links (user_id, channel, external_id) values
  ('00000000-0000-0000-0000-00000000000b', 'whatsapp', '+34600000002');
insert into public.channel_messages (channel, external_message_id) values ('whatsapp', 'wamid.1');

set local role anon;
select throws_ok($$ select public.start_channel_link('whatsapp') $$, '42501', null, 'nobody signed out gets a code');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.start_channel_link('telegram') $$, '22023', null, 'only WhatsApp and Instagram');
create temp table ana_code on commit drop as select public.start_channel_link('whatsapp') as code;
grant select on ana_code to service_role;
select matches((select code from ana_code), '^[A-HJ-NP-Z2-9]{6}$', 'a code is six characters without look-alikes');
select throws_ok($$ select * from public.channel_link_codes $$, '42501', null, 'a person cannot read codes, not even their own');
select throws_ok(
  $$ insert into public.channel_link_codes (code, user_id, channel, expires_at)
     values ('AAAAAA', '00000000-0000-0000-0000-00000000000a', 'whatsapp', now() + interval '1 hour') $$,
  '42501', null, '... nor write one');
select is_empty($$ select * from public.channel_links $$, 'Ana has no link and does not see Bea''s');
select throws_ok($$ select * from public.channel_messages $$, '42501', null, 'nobody reads the handled message ids');
select throws_ok(
  $$ insert into public.channel_links (user_id, channel, external_id) values ('00000000-0000-0000-0000-00000000000a', 'whatsapp', '+34600000001') $$,
  '42501', null, 'a person cannot link a number by themselves');
select throws_ok(
  $$ select public.link_channel((select code from ana_code), 'whatsapp', '+34600000001') $$,
  '42501', null, '... nor spend a code: only the engine does');
select lives_ok($$ select public.remove_channel_link('whatsapp') $$, 'removing what is not there is harmless');

-- A second code replaces the first.
create temp table ana_code2 on commit drop as select public.start_channel_link('whatsapp') as code;
grant select on ana_code2 to service_role;

-- The engine.
reset role;
set local role service_role;
select is((select count(*)::int from public.channel_link_codes where user_id = '00000000-0000-0000-0000-00000000000a'), 1,
  'one live code per person and channel');
select is(public.link_channel((select code from ana_code), 'whatsapp', '+34600000001'), null, 'a replaced code links nobody');
select is(public.link_channel((select code from ana_code2), 'instagram', '+34600000001'), null, '... nor one for another channel');
select is(public.link_channel(lower((select code from ana_code2)), 'whatsapp', '+34600000001'),
  '00000000-0000-0000-0000-00000000000a'::uuid, 'a live code links its owner, whatever its case');
select is(public.link_channel((select code from ana_code2), 'whatsapp', '+34600000009'), null, '... once');
select is((select external_id from public.channel_links where user_id = '00000000-0000-0000-0000-00000000000a'), '+34600000001', 'Ana''s WhatsApp is linked');

-- Ana links Bea's number with a new code: it moves to Ana.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
create temp table ana_code3 on commit drop as select public.start_channel_link('whatsapp') as code;
grant select on ana_code3 to service_role;
reset role;
set local role service_role;
select is(public.link_channel((select code from ana_code3), 'whatsapp', '+34600000002'), '00000000-0000-0000-0000-00000000000a'::uuid,
  'the newest code wins a number');
select results_eq(
  $$ select user_id::text, external_id from public.channel_links order by 1 $$,
  $$ values ('00000000-0000-0000-0000-00000000000a', '+34600000002') $$,
  '... which leaves its previous owner, and Ana''s previous number goes');

-- An expired code links nobody.
insert into public.channel_link_codes (code, user_id, channel, expires_at)
values ('ZZZZZZ', '00000000-0000-0000-0000-00000000000b', 'whatsapp', now() - interval '1 minute');
select is(public.link_channel('ZZZZZZ', 'whatsapp', '+34600000003'), null, 'an expired code links nobody');

-- Bea cannot remove Ana's link; Ana can.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select lives_ok($$ select public.remove_channel_link('whatsapp') $$, 'Bea removes her own (she has none now)');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*)::int from public.channel_links), 1, '... and Ana''s is still there');
select lives_ok($$ select public.remove_channel_link('whatsapp') $$, 'Ana disconnects');
reset role;
select is((select count(*)::int from public.channel_links), 0, '... and her link is gone');

select * from finish();
rollback;
