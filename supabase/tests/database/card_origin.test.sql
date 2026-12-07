-- Where a card started (card-screen.md, PR 4): the decision points at the chat
-- message that asked it, and the message is read through its own policy, so
-- only a person who sees that conversation reads where the card came from;
-- never another organisation's member.
begin;
select plan(6);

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
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'none');
insert into public.threads (id, org_id, agent_id, title) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Finanzas');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts) values
  ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent',
   '30000000-0000-0000-0000-000000000001', 'Finanzas', '[{"type": "text", "text": "Te lo dejo para decidir."}]');
insert into public.decisions (id, org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, origin_message) values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
   'finanzas-pago', 'por-decidir/finanzas-pago.yaml', 'finanzas', 'pagar', '¿Pago?', 'c', 'finanzas', '2026-12-07',
   '50000000-0000-0000-0000-000000000001');

set local role authenticated;

-- Ana, the owner: sees the decision, where it started, and the message.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select origin_message from public.decisions where id = '60000000-0000-0000-0000-000000000001'),
  '50000000-0000-0000-0000-000000000001'::uuid, 'a member reads where the decision started');
select is((select count(*)::int from public.messages where id = '50000000-0000-0000-0000-000000000001'),
  1, '... and the message, in a conversation she sees');

-- Carla, a member who doesn't see Finanzas: the message stays out of reach.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.messages where id = '50000000-0000-0000-0000-000000000001'),
  0, 'a member who doesn''t see the agent can''t read the message the card came from');

-- Bea, another organisation: neither the decision nor the message.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.decisions where id = '60000000-0000-0000-0000-000000000001'),
  0, 'another organisation''s member doesn''t see the decision');
select is((select count(*)::int from public.messages where id = '50000000-0000-0000-0000-000000000001'),
  0, '... nor the message it started in');

-- Nobody but the engine writes it: Ana's change leaves it as it was.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
update public.decisions set origin_message = null where id = '60000000-0000-0000-0000-000000000001';
select is((select origin_message from public.decisions where id = '60000000-0000-0000-0000-000000000001'),
  '50000000-0000-0000-0000-000000000001'::uuid, 'a person can''t change where a card started');

select * from finish();
rollback;
