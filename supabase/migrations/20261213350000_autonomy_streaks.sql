-- Dirección's weekly review proposes a step up in how much an agent decides alone, from a streak of people's
-- OKs (docs/plans/ongoing/agent-sheet.md, slice 3). An owner still approves every change.
--
-- - autonomy_streaks: the kinds of an organisation's agents that earned a step, for the engine.
-- - list_agent_autonomy: as 20261213000000_agent_autonomy.sql's, also answering the engine (service role), or
--   the main agent could not propose a level in a turn nobody asked for, which reads as no person.
-- - trays.created_at: so a tray that comes back by an old name earns its own streak. Null for those from before
--   this, whose answers all count.
-- - team_review_proposals: as 20261213200000_team_review.sql's, but a proposal still waiting is always remembered,
--   and one decided from when it was decided, not from when it was made.

alter table public.trays add column created_at timestamptz;
alter table public.trays alter column created_at set default now();

/**
 * The kinds whose last `streak` answers are all a plain OK, with the level each has now and the words of the
 * yes. A plain OK has no note: a decision's 'ok', or a tray's first action, the yes by the file's format
 * (trays.actions); an action the tray no longer has is not one. Only answers since the level was chosen count,
 * so each step is earned on its own and an owner's fresh choice is not argued with. Never the main agent's,
 * a kind already at 'alone', nor a rule (agent_kinds). A decision's answer is read from its row, which also has
 * the ones given outside the app; a tray's from `answers`, since its item goes when the agent takes it out.
 */
create function public.autonomy_streaks(target_org uuid, streak integer)
returns table (agent_id uuid, kind text, title text, level text, yes text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, k.kind, k.title, s.level, coalesce(t.actions -> 0 ->> 'label', 'OK')
  from public.agents a
  cross join lateral public.agent_kinds(a.id) k
  left join public.agent_autonomy s on s.agent_id = a.id and s.kind = k.kind
  left join public.trays t on t.agent_id = a.id and 'tray:' || t.name = k.kind
  cross join lateral (
    select count(*) as n, bool_and(l.plain) as plain
    from (
      select x.plain
      from (
        select d.answered_at, d.answer = 'ok' and nullif(trim(d.answer_note), '') is null as plain
        from public.decisions d
        where d.agent_id = a.id and 'decision:' || d.kind = k.kind and d.answer is not null
        union all
        select w.answered_at, w.action = t.actions -> 0 ->> 'id' and nullif(trim(w.note), '') is null
        from public.answers w
        where w.org_id = a.org_id and w.agent_id = a.id and w.source = 'tray' and w.tray = t.name and w.undone_at is null
          and (t.created_at is null or w.answered_at > t.created_at)
      ) x
      where s.updated_at is null or x.answered_at > s.updated_at
      -- The record keeps minutes: of two answers in the same one, the one that breaks the streak goes first.
      order by x.answered_at desc, x.plain
      limit streak
    ) l
  ) latest
  where a.org_id = target_org
    and not a.is_main
    and s.level is distinct from 'alone'
    and latest.n = streak
    and latest.plain
  order by a.id, k.kind;
$$;

revoke execute on function public.autonomy_streaks(uuid, integer) from public, anon, authenticated;
grant execute on function public.autonomy_streaks(uuid, integer) to service_role;

create or replace function public.list_agent_autonomy(target_org uuid)
returns table (agent_id uuid, kind text, title text, level text, current boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, x.kind, x.title, x.level, x.current
  from public.agents a
  cross join lateral (
    select coalesce(k.kind, s.kind) as kind, coalesce(k.title, substr(s.kind, strpos(s.kind, ':') + 1)) as title, s.level,
      k.kind is not null as current
    from public.agent_kinds(a.id) k
    full join (select y.kind, y.level from public.agent_autonomy y where y.agent_id = a.id) s on s.kind = k.kind
  ) x
  where a.org_id = target_org
    and (auth.jwt() ->> 'role' = 'service_role' or (public.is_member(target_org) and public.agent_level(a.id) <> 'none'))
  order by a.id, 2;
$$;

grant execute on function public.list_agent_autonomy(uuid) to service_role;

create or replace function public.team_review_proposals(target_org uuid, since timestamptz)
returns table (tool text, input jsonb, label text, status text, created_at timestamptz, decided_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.tool, a.input, a.label, a.status, a.created_at, a.decided_at
  from public.agent_actions a
  join public.messages m on m.id = a.message_id
  join public.agent_routines r on r.id = m.routine_id
  where a.org_id = target_org
    and r.duty is not null
    and (a.status = 'pending' or coalesce(a.decided_at, a.created_at) >= since)
  order by a.created_at desc;
$$;
