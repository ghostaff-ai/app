-- Who is in an agent's chat, for everyone in it (chat-info, Álvaro 2026-12-12):
-- tapping the chat's header shows its people as WhatsApp's group info does. Every
-- member who may see the agent reads its chat (group-chat-per-agent.md), so each of
-- them may see who else does, and whether they write («Hablar») or only read
-- («Ver»). Who has «Nada» isn't in the chat and isn't listed. Changing a level
-- stays with owners (set_agent_access); list_agent_access, which also lists those
-- with «Nada», stays theirs too.

create function public.agent_chat_members(target_agent uuid)
returns table (user_id uuid, display_name text, role text, level text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, m.display_name, m.role, public.agent_level_for(a.id, m.user_id)
  from public.agents a
  join public.memberships m on m.org_id = a.org_id
  where a.id = target_agent
    and public.agent_level(a.id) <> 'none'
    and public.agent_level_for(a.id, m.user_id) <> 'none'
  order by m.role = 'owner' desc, m.display_name;
$$;

revoke execute on function public.agent_chat_members(uuid) from public, anon;
grant execute on function public.agent_chat_members(uuid) to authenticated;
