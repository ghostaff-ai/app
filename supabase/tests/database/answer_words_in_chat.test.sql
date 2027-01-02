-- The words of a decision's answer are also the person's message in the agent's chat: posted with the answer, taken back
-- with it, never edited, and only where they may write. A button alone posts nothing.
begin;
select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'org-a', 'Org A'),
  ('10000000-0000-0000-0000-000000000002', 'org-b', 'Org B');
insert into public.memberships (org_id, user_id, display_name, role) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Ana', 'owner'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'Carla', 'member'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'Bea', 'owner');
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'read'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Ayudante', 'redes', 'marketing', 'talk');
insert into public.threads (id, org_id, agent_id, title) values
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'Ayudante');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, created_at) values
  ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'agent',
   '30000000-0000-0000-0000-000000000001', 'Redes', '[{"type": "text", "text": "Te pregunto"}]', now() - interval '1 minute');
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, options, recommended_option, agent_id, origin_message) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'a', 'por-decidir/a.yaml', 'redes', 'cuando', '¿Cuándo?', 'ctx', 'redes', '2027-01-02',
   '[{"id":"lunes","text":"El lunes"},{"id":"viernes","text":"El viernes"}]', 'lunes', '30000000-0000-0000-0000-000000000001', null),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'b', 'por-decidir/b.yaml', 'redes', 'titulo', '¿Lo cambio?', 'ctx', 'redes', '2027-01-02',
   '[]', null, '30000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'c', 'por-decidir/c.yaml', 'redes', 'titulo', '¿Y esto?', 'ctx', 'redes', '2027-01-02',
   '[]', null, '30000000-0000-0000-0000-000000000001', null),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'd', 'por-decidir/d.yaml', 'redes', 'titulo', '¿Sin agente?', 'ctx', 'redes', '2027-01-02',
   '[]', null, null, null);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.answer_decision('20000000-0000-0000-0000-000000000001', 'nota', 'Desde fuera') $$,
  'P0002', 'decision not found', 'another organisation cannot answer');
reset role;
select is((select count(*)::int from public.messages where author_kind = 'person'), 0, '... and leaves no message');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.answer_decision('20000000-0000-0000-0000-000000000001', note => '  Mejor el martes ', answer => 'nota') $$, 'Ana answers in words');
select is(
  (select m.parts from public.messages m join public.decisions d on d.answer_message = m.id join public.threads t on t.id = m.thread_id
   where d.id = '20000000-0000-0000-0000-000000000001' and t.agent_id = d.agent_id and m.author_user = '00000000-0000-0000-0000-00000000000a' and m.author_name = 'Ana'),
  '[{"type": "decision_quote", "decisionId": "20000000-0000-0000-0000-000000000001", "question": "¿Cuándo?", "answer": true}, {"type": "text", "text": "Mejor el martes"}]'::jsonb,
  'her words are her message in the agent''s own chat, which opens for them');
select throws_ok(
  $$ select public.edit_message((select answer_message from public.decisions where id = '20000000-0000-0000-0000-000000000001'), 'Otra cosa') $$,
  '22023', 'the words of an answer cannot be edited', 'they cannot be changed under the agent');
select is((select last_text from public.my_threads('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001')), 'Mejor el martes', 'the chat''s row shows them');

create temp table said as select answer_message as id from public.decisions where id = '20000000-0000-0000-0000-000000000001';
select is((select answer_message from public.unanswer_decision('20000000-0000-0000-0000-000000000001')), null, 'she takes it back');
select ok(
  (select m.deleted_at is not null and not m.parts::text like '%martes%' and m.parts @> '[{"undone": true}]' from public.messages m join said using (id)),
  'and her words leave the chat');
select is((select last_text from public.my_threads('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001')), null, '... and its row');

select lives_ok($$ select public.answer_decision('20000000-0000-0000-0000-000000000001', note => 'Sin prisa', option_id => 'viernes') $$, 'she chooses, with words');
select is(
  (select m.parts->0->>'chose' from public.messages m join public.decisions d on d.answer_message = m.id where d.id = '20000000-0000-0000-0000-000000000001'),
  'El viernes', 'the message says what she chose');

select is((select answer_message from public.answer_decision('20000000-0000-0000-0000-000000000002', 'ok')), null, 'a button alone posts nothing');
select is((select answer from public.unanswer_decision('20000000-0000-0000-0000-000000000002')), null, '... and is taken back as before');
do $$ begin perform public.answer_decision('20000000-0000-0000-0000-000000000002', 'no', 'Así está bien'); end $$;
select is(
  (select m.thread_id from public.messages m join public.decisions d on d.answer_message = m.id where d.id = '20000000-0000-0000-0000-000000000002'),
  '40000000-0000-0000-0000-000000000002'::uuid, 'asked in another chat, they go to that one');
select is(
  (select array[answer, answer_message::text] from public.answer_decision('20000000-0000-0000-0000-000000000004', 'nota', 'Vale')),
  array['nota', null], 'no agent asked: only the answer');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is(
  (select array[answer, answer_message::text] from public.answer_decision('20000000-0000-0000-0000-000000000003', 'nota', 'De Carla')),
  array['nota', null], 'who sees the agent but may not write to it leaves only the answer');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.delete_agent('30000000-0000-0000-0000-000000000001') $$, 'an agent with answers in its chat can still be removed');

set local role anon;
select throws_ok($$ select public.post_answer_words(null) $$, '42501', null, 'nobody posts one by hand');

select * from finish();
rollback;
