-- At most a few questions a day per person (20261223300000_questions_a_day.sql): the ones that free the most work
-- first, the rest held until the next morning; a dated one, or one that answers the person, never waits; nothing
-- crosses people or organisations, and nothing changes where the organisation does not have it.
begin;
select plan(52);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.com');
insert into public.organizations (id, slug, name, runs_between_answers) values
  ('10000000-0000-0000-0000-000000000001', 'org-a', 'Org A', true),
  ('10000000-0000-0000-0000-000000000002', 'org-b', 'Org B', false);
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, slug, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'redes', 'Redes', 'base', 'marketing'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'legal', 'Legal', 'base', 'direccion');
insert into public.device_tokens (token, user_id, platform, bundle_id, time_zone) values
  ('t-a', '00000000-0000-0000-0000-00000000000a', 'android', 'x', 'UTC'),
  ('t-b', '00000000-0000-0000-0000-00000000000b', 'android', 'x', 'UTC');
/** It is this hour now for the people of the test: a zone whose name counts the hours backwards (Etc/GMT+3 is three behind). */
create function pg_temp.make_it(hour integer) returns void language sql as $$
  update public.device_tokens set time_zone = (
    select 'Etc/GMT' || case when h > 0 then '-' || h when h < 0 then '+' || -h else '' end
    from (select case when x > 14 then x - 24 when x < -12 then x + 24 else x end as h
          from (select hour - extract(hour from now() at time zone 'UTC')::int as x) a) b);
$$;
select pg_temp.make_it(12);
update public.push_preferences set questions_a_day = 5;

/** A question of organisation `o`, the nth, created now. */
create function pg_temp.ask(n integer, o integer default 1, due date default null, agent uuid default null) returns uuid language sql as $$
  insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, due_on, agent_id)
  values (('20000000-0000-0000-000' || o || '-' || lpad(n::text, 12, '0'))::uuid, ('10000000-0000-0000-0000-00000000000' || o)::uuid,
          'q' || n, 'por-decidir/q' || n || '.yaml', 'x', 'precio', '¿' || n || '?', 'ctx', 'x', (select day from public.question_day(null)), due, agent)
  returning id;
$$;
create function pg_temp.held(who text) returns integer language sql as $$
  select count(*)::int from public.decision_snoozes s where s.held and s.until > now() and s.user_id = ('00000000-0000-0000-0000-00000000000' || who)::uuid;
$$;
create function pg_temp.is_held(n integer, who text) returns boolean language sql as $$
  select exists (select 1 from public.decision_snoozes s where s.held and s.until > now() and s.user_id = ('00000000-0000-0000-0000-00000000000' || who)::uuid
                 and s.decision_id = ('20000000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid);
$$;

-- The day.
select results_eq($$ select day, next_morning from public.question_day(null, '2026-12-22 06:59:00+00') $$,
  $$ values ('2026-12-21'::date, '2026-12-22 07:00:00+00'::timestamptz) $$, 'before eight in Madrid it is still yesterday');
select results_eq($$ select day, next_morning from public.question_day(null, '2026-12-22 07:00:00+00') $$,
  $$ values ('2026-12-22'::date, '2026-12-23 07:00:00+00'::timestamptz) $$, 'at eight a new day starts');

-- Seven arrive on one day.
select pg_temp.ask(n) from generate_series(1, 7) n;
select is(pg_temp.held('a'), 2, 'five are asked as they arrive, the rest wait');
select ok(pg_temp.is_held(6, 'a') and pg_temp.is_held(7, 'a'), '... the ones that came last');
select is(pg_temp.held('b'), 2, 'each person has their own five');
select is((select count(*)::int from public.asked_questions where user_id = '00000000-0000-0000-0000-00000000000a' and not beside_limit), 5, 'and what each was asked is kept');
select is(public.hold_questions(), 4, 'the tick holds the same ones');
select is((select waiting from public.daily_push_candidates() where user_id = '00000000-0000-0000-0000-00000000000a'), 5, 'the daily summary counts what is asked, not what waits');

-- What never waits.
select pg_temp.ask(8, 1, current_date + 90);
select ok(not pg_temp.is_held(8, 'a'), 'one with a date is asked at once');
update public.decisions set due_on = current_date + 1 where id = '20000000-0000-0000-0001-000000000007';
select public.hold_questions();
select ok(not pg_temp.is_held(7, 'a'), '... also when it is given one while it waits');
insert into public.threads (id, org_id, title, kind, agent_id) values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'agent', '30000000-0000-0000-0000-000000000001') on conflict do nothing;
create temp table chat as select id from public.threads where agent_id = '30000000-0000-0000-0000-000000000001' and kind = 'agent' limit 1;
insert into public.messages (id, org_id, thread_id, author_kind, author_user, author_name, parts, state) select
  '50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', id, 'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '[{"type":"text","text":"mira esto"}]', 'done' from chat;
insert into public.messages (id, org_id, thread_id, author_kind, author_agent, author_name, parts, state, reply_to) select
  '50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', id, 'agent', '30000000-0000-0000-0000-000000000001', 'Redes', '[]', 'working', '50000000-0000-0000-0000-000000000001' from chat;
select pg_temp.ask(9);
select ok(pg_temp.is_held(9, 'a'), 'another waits, though two dated ones were asked beside the five');
update public.decisions set origin_message = '50000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0001-000000000009';
select ok(not pg_temp.is_held(9, 'a'), '... until it is known to answer Ana''s own message');
select ok(pg_temp.is_held(9, 'b'), '... though not Beto''s');

-- Its push: Beto follows the agent, and the question waits for them.
insert into public.push_follows (user_id, org_id, agent_id, follows) values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', true) on conflict do nothing;
update public.messages set state = 'done', parts = '[{"type":"text","text":"Decide tú <nivel>te_necesita</nivel>"}]' where id = '50000000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.push_outbox where message_id = '50000000-0000-0000-0000-000000000002' and user_id = '00000000-0000-0000-0000-00000000000a'), 1, 'Ana, who asked, is told');
select is((select count(*)::int from public.push_outbox where message_id = '50000000-0000-0000-0000-000000000002' and user_id = '00000000-0000-0000-0000-00000000000b'), 0, 'Beto is not told of a question that waits');

-- Putting one aside.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.snooze_decision('20000000-0000-0000-0001-000000000006', now() + interval '3 days') $$, 'Ana opens one that waits and puts it aside herself');
reset role;
select public.hold_questions();
select results_eq($$ select held, until > now() + interval '2 days' from public.decision_snoozes where user_id = '00000000-0000-0000-0000-00000000000a' and decision_id = '20000000-0000-0000-0001-000000000006' $$,
  $$ values (false, true) $$, '... and it stays as she left it');

-- The next morning: yesterday's do not take today's places, and what frees most goes first.
select pg_temp.ask(n) from generate_series(10, 15) n;
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, agent_id) values
  ('20000000-0000-0000-0001-000000000016', '10000000-0000-0000-0000-000000000001', 'q16', 'por-decidir/q16.yaml', 'x', 'regla', '¿16?', 'ctx', 'x', (select day from public.question_day(null)), '30000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0001-000000000017', '10000000-0000-0000-0000-000000000001', 'q17', 'por-decidir/q17.yaml', 'x', 'precio', '¿17?', 'ctx', 'x', (select day from public.question_day(null)), '30000000-0000-0000-0000-000000000002');
insert into public.agent_mandates (decision_id, org_id, agent_id, rule) values ('20000000-0000-0000-0001-000000000016', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'tests');
insert into public.agent_runs (org_id, agent_id, state, origin, nothing_why) select '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'done', 'schedule', w
  from unnest(array['no_approved_work', 'waiting_person', 'all_done', 'waiting_outside']) w;
select is(public.work_freed('20000000-0000-0000-0001-000000000016'), 4, 'a rule frees its two and the agent''s two runs without a word');
select is(public.work_freed('20000000-0000-0000-0001-000000000017'), 2, 'another question of that agent, its two runs');
select is(public.work_freed('20000000-0000-0000-0001-000000000010'), 0, 'one of nobody''s runs, none');
select is(pg_temp.held('a'), 8, 'all eight wait');
update public.asked_questions set day = day - 1;
select public.hold_questions();
select is(pg_temp.held('a'), 3, 'the next day, five more are asked');
select ok(not pg_temp.is_held(16, 'a') and not pg_temp.is_held(17, 'a'), '... first the two that free the most, though they came last');
select ok(pg_temp.is_held(13, 'a') and pg_temp.is_held(14, 'a') and pg_temp.is_held(15, 'a'), '... then the oldest');
update public.asked_questions set day = day - 1;
update public.decision_snoozes set created_at = created_at - interval '3 days' where decision_id = '20000000-0000-0000-0001-000000000015';
update public.push_preferences set questions_a_day = 1;
insert into public.push_preferences (user_id, questions_a_day) values ('00000000-0000-0000-0000-00000000000a', 1) on conflict (user_id) do update set questions_a_day = 1;
select public.hold_questions();
select ok(not pg_temp.is_held(15, 'a') and pg_temp.held('a') = 2, 'each day waited counts, and one''s own number holds');

-- The number.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.set_questions_a_day(0) $$, '22023', null, 'none a day is not a number of questions');
select lives_ok($$ select public.set_questions_a_day(20) $$, 'Beto chooses twenty');
select is((select count(*)::int from public.asked_questions where user_id <> '00000000-0000-0000-0000-00000000000b'), 0, 'nobody reads what another was asked');
select throws_ok($$ select public.hold_questions() $$, '42501', null, 'nor applies the limit from the app');
reset role;
select public.hold_questions();
select is(pg_temp.held('b'), 0, '... and is asked what waited');

-- An organisation without it.
select pg_temp.ask(n, 2) from generate_series(1, 7) n;
select is(pg_temp.held('c') + (select count(*)::int from public.asked_questions where org_id = '10000000-0000-0000-0000-000000000002'), 0, 'where the organisation does not have it, nothing is held or kept');

-- A question known to go beside the limit only once it was asked.
update public.push_preferences set questions_a_day = 5;
delete from public.decisions where org_id = '10000000-0000-0000-0000-000000000001';
select pg_temp.ask(n) from generate_series(21, 26) n;
select ok(pg_temp.is_held(26, 'a'), 'a sixth waits');
update public.decisions set origin_message = '50000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0001-000000000021';
select ok(not pg_temp.is_held(26, 'a'), '... until the first is known to answer Ana, and gives its place back');
select pg_temp.ask(27);
select ok(pg_temp.is_held(27, 'a'), 'the day is full again');
update public.decisions set closed_at = now() where id = '20000000-0000-0000-0001-000000000022';
select public.hold_questions();
select ok(not pg_temp.is_held(27, 'a'), '... until one leaves without an answer');

-- A run Ana asked for from a chat, whose question is tied to its answer only by the card.
insert into public.messages (id, org_id, thread_id, author_kind, author_agent, author_name, parts, state) select
  '50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', id, 'agent', '30000000-0000-0000-0000-000000000001', 'Redes',
  '[{"type":"text","text":"Decidid <nivel>te_necesita</nivel>"},{"type":"decision","decisionId":"20000000-0000-0000-0001-000000000028","question":"¿28?"}]', 'done' from chat;
select ok((select send_after > now() + interval '1 minute' from public.push_outbox where message_id = '50000000-0000-0000-0000-000000000003' and user_id = '00000000-0000-0000-0000-00000000000b'),
  'the push of a message nobody asked for waits until its questions are known');
select pg_temp.ask(28, 1, null, '30000000-0000-0000-0000-000000000001');
select ok(pg_temp.is_held(28, 'a') and pg_temp.is_held(28, 'b'), 'a run''s question waits like any other');
select is((select count(*)::int from public.push_outbox where message_id = '50000000-0000-0000-0000-000000000003'), 0, '... and its push is not sent');
update public.messages set reply_to = '50000000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000003';
select public.hold_questions();
select ok(not pg_temp.is_held(28, 'a') and pg_temp.is_held(28, 'b'), '... unless it answers what Ana asked, for her');

-- Who has no daily summary: «Te necesita» of a question held after its push was queued goes the morning it is asked.
insert into public.push_mutes (user_id, org_id, kind) values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'daily');
insert into public.messages (id, org_id, thread_id, author_kind, author_agent, author_name, parts, state) select
  '50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', id, 'agent', '30000000-0000-0000-0000-000000000001', 'Redes',
  '[{"type":"text","text":"Decidid <nivel>te_necesita</nivel>"},{"type":"decision","decisionId":"20000000-0000-0000-0001-000000000029","question":"¿29?"}]', 'done' from chat;
select pg_temp.ask(29, 1, null, '30000000-0000-0000-0000-000000000001');
select ok(pg_temp.is_held(29, 'b'), 'a run''s question waits for Beto, who has no summary');
create function pg_temp.push_of_29() returns timestamptz language sql as $$
  select send_after from public.push_outbox where message_id = '50000000-0000-0000-0000-000000000004' and user_id = '00000000-0000-0000-0000-00000000000b';
$$;
select is(pg_temp.push_of_29(), (select next_morning from public.question_day('00000000-0000-0000-0000-00000000000b')), '... and its push goes in the morning, not in two minutes');
update public.push_outbox set send_after = now() - interval '1 minute' where message_id = '50000000-0000-0000-0000-000000000004';
select public.hold_questions();
select is(pg_temp.push_of_29(), (select next_morning from public.question_day('00000000-0000-0000-0000-00000000000b')), '... the next one, if that morning it still waits');
insert into public.push_outbox (org_id, user_id, kind, thread_id, message_id, title, body, send_after)
  select org_id, '00000000-0000-0000-0000-00000000000a', 'reply', thread_id, id, 'Redes', 'Decidid', now() from public.messages where id = '50000000-0000-0000-0000-000000000004'
  on conflict do nothing;
select is((select count(*)::int from public.push_outbox where message_id = '50000000-0000-0000-0000-000000000004' and user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'Ana has the summary: she gets none');
update public.messages set ping = 'aviso' where id = '50000000-0000-0000-0000-000000000004';
insert into public.push_outbox (org_id, user_id, kind, thread_id, message_id, title, body, send_after)
  select org_id, '00000000-0000-0000-0000-00000000000a', 'reply', thread_id, id, 'Redes', 'Decidid', now() from public.messages where id = '50000000-0000-0000-0000-000000000004'
  on conflict do nothing;
select public.hold_questions();
select is((select count(*)::int from public.push_outbox where message_id = '50000000-0000-0000-0000-000000000004' and user_id = '00000000-0000-0000-0000-00000000000a'), 1, '... but an aviso she switched on, she does');

-- Answered while it waited, and taken back.
select ok(pg_temp.is_held(29, 'a'), 'it waits for Ana');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.answer_decision('20000000-0000-0000-0001-000000000029', 'no') $$, '... who opens it and answers');
select lives_ok($$ select public.unanswer_decision('20000000-0000-0000-0001-000000000029') $$, '... and takes it back');
reset role;
set local request.jwt.claims = '';
select public.hold_questions();
select ok(not pg_temp.is_held(29, 'a') and pg_temp.is_held(29, 'b'), '... so it stays in front of her, and waits for Beto as before');

-- Work freed counts seven at most, so days waited still pass it.
update public.push_preferences set questions_a_day = 1;
delete from public.decisions where org_id = '10000000-0000-0000-0000-000000000001';
select pg_temp.ask(41);
insert into public.agent_runs (org_id, agent_id, state, origin, nothing_why)
  select '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'done', 'schedule', 'waiting_person' from generate_series(1, 30);
select pg_temp.ask(42);
select pg_temp.ask(43, 1, null, '30000000-0000-0000-0000-000000000002');
update public.decision_snoozes set created_at = created_at - interval '8 days' where decision_id = '20000000-0000-0000-0001-000000000042';
update public.asked_questions set day = day - 1;
select public.hold_questions();
select ok(not pg_temp.is_held(42, 'a') and pg_temp.is_held(43, 'a'), 'one that waited eight days goes before one that frees thirty runs');
select ok((select 'lock_timeout=1500ms' = any(proconfig) from pg_proc where proname = 'hold_arriving_questions'), 'a question arriving never waits long for the tick');

-- The night.
update public.push_preferences set questions_a_day = 5;
delete from public.decisions where org_id = '10000000-0000-0000-0000-000000000001';
select pg_temp.make_it(3);
select pg_temp.ask(n) from generate_series(31, 32) n;
select pg_temp.ask(33, 1, current_date);
select is(pg_temp.held('a'), 2, 'from midnight nobody is asked, but for what has a date');
select pg_temp.make_it(8);
select public.hold_questions();
select is(pg_temp.held('a'), 0, '... and at eight they are');

select * from finish();
rollback;
