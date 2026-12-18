-- Chats read fast (docs/plans/ongoing/app-speed.md). The policies on threads, messages, their reactions and the
-- agents' actions asked, for every row, whether the reader is a member and their level on its thread: four
-- function calls per row, none of them inlined. 300 messages took 55–180 ms in the database alone where the
-- same read without the policy takes 0.1 ms, and the chat list, which looks into every thread's messages
-- (follows_thread), took over 2 s for a member with a few long chats.
--
-- The rule doesn't change: a row is readable when the reader is a member of its organisation and their level
-- on its thread isn't 'none' (thread_level_for). It is now asked once per query, for every thread the reader
-- may see, and each row is a lookup in that set.

/** The conversations the signed-in person may read, with their organisation: the set the chat policies look rows up in. */
create function public.readable_threads()
returns table (id uuid, org_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.org_id
  from public.threads t
  join public.memberships m on m.org_id = t.org_id and m.user_id = auth.uid()
  where public.thread_level_for(t.id, auth.uid()) <> 'none';
$$;
revoke execute on function public.readable_threads() from public, anon;
grant execute on function public.readable_threads() to authenticated;

drop policy "members read the conversations they may see" on public.threads;
create policy "members read the conversations they may see"
  on public.threads for select to authenticated
  using ((id, org_id) in (select r.id, r.org_id from public.readable_threads() r));

drop policy "members read the messages of threads they may see" on public.messages;
create policy "members read the messages of threads they may see"
  on public.messages for select to authenticated
  using ((thread_id, org_id) in (select r.id, r.org_id from public.readable_threads() r));

drop policy "members read the reactions in chats they may read" on public.message_reactions;
create policy "members read the reactions in chats they may read"
  on public.message_reactions for select to authenticated
  using ((thread_id, org_id) in (select r.id, r.org_id from public.readable_threads() r));

drop policy "members read the actions of threads they may see" on public.agent_actions;
create policy "members read the actions of threads they may see"
  on public.agent_actions for select to authenticated
  using ((thread_id, org_id) in (select r.id, r.org_id from public.readable_threads() r));
