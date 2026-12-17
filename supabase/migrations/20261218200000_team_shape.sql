-- Dirección keeps the team's shape (docs/plans/ongoing/agents-under-agents.md, decision 12): a third review of the
-- team, `team_shape`, monthly. It reads each agent's job, instructions, reach, timetables, whom it answers to and
-- what came of its work and its questions, and proposes who goes under whom, what merges into a skill, what splits,
-- goes or gets a new definition (teamReview.ts). Like the other two it is the organisation's: no creator, paused
-- and changed by owners, never deleted (20261213200000_team_review.sql).
--
-- - The duty check takes `team_shape`.
-- - add_team_review gives a main agent all three, once each: the first of every month at 10:00 (a routine's
--   month is a day of it, 1 to 28: «the first Monday» is not a routine's shape).
-- - The weekly review leaves the team's shape to it: its seeded instruction changes where nobody changed it.
-- - Every organisation's main agent today gets it.
-- - team_review_proposals also reads the decisions a review opened (`pedir_decision`, `decisions.origin_message`
--   on the review's message), so they count against the weekly cap. Rejected: any answer but OK, so «no», another
--   option than the one it recommended (answer_decision stores it as «no») or words. Withdrawn: closed unanswered.
--   A decision is known again only by its exact class and question (teamReview.ts subjectOf): a reworded one is not.

alter table public.agent_routines drop constraint agent_routines_duty_check;
alter table public.agent_routines add constraint agent_routines_duty_check
  check (duty in ('team_daily', 'team_weekly', 'team_shape'));

/** Gives a main agent its three reviews of the team, once: a main agent that already has one keeps it as it is. */
create or replace function public.add_team_review(target_agent uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.agent_routines (org_id, agent_id, created_by, title, instruction, kind, weekdays, month_day, hour, minute, duty)
  select a.org_id, a.id, null, d.title, d.instruction, d.kind, d.weekdays, d.month_day, d.hour, d.minute, d.duty
  from public.agents a
  cross join (values
    ('team_daily', 'Repaso diario del equipo',
     'Mira cómo ha ido el equipo desde ayer: lo que falló, quién no trabajó cuando le tocaba y las decisiones que llevan días esperando. Cuéntame solo lo que pida que alguien haga algo.',
     'days', '{1,2,3,4,5}'::smallint[], null::smallint, 8::smallint, 30::smallint),
    ('team_weekly', 'Repaso semanal del equipo',
     'Mira cómo ha trabajado el equipo esta semana: si a un agente le conviene más trabajo o menos, o cambiar cuándo trabaja.',
     'days', '{1}'::smallint[], null::smallint, 9::smallint, 30::smallint),
    ('team_shape', 'Repaso mensual de la forma del equipo',
     'Mira la forma del equipo: qué agente va a cargo de cuál, qué conviene juntar en uno, separar o quitar, y a cuál hay que redefinir.',
     'monthly', '{1,2,3,4,5,6,7}'::smallint[], 1::smallint, 10::smallint, 0::smallint)
  ) as d(duty, title, instruction, kind, weekdays, month_day, hour, minute)
  where a.id = target_agent and a.is_main
  on conflict (agent_id, duty) where duty is not null do nothing;
$$;

revoke execute on function public.add_team_review(uuid) from public, anon, authenticated;

-- The weekly review's instruction, where it is still the one it was seeded with.
update public.agent_routines
set instruction = 'Mira cómo ha trabajado el equipo esta semana: si a un agente le conviene más trabajo o menos, o cambiar cuándo trabaja.',
    updated_at = now()
where duty = 'team_weekly'
  and instruction = 'Mira cómo ha trabajado el equipo esta semana y si conviene añadir, juntar o quitar un agente, darle más trabajo a uno, o cambiar a quién responde o cuándo trabaja.';

-- Every organisation's main agent today.
select public.add_team_review(id) from public.agents where is_main;

create or replace function public.team_review_proposals(target_org uuid, since timestamptz)
returns table (tool text, input jsonb, label text, status text, created_at timestamptz, decided_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.tool, p.input, p.label, p.status, p.created_at, p.decided_at
  from (
    select a.tool, a.input, a.label, a.status, a.created_at, a.decided_at
    from public.agent_actions a
    join public.messages m on m.id = a.message_id
    join public.agent_routines r on r.id = m.routine_id
    where a.org_id = target_org
      and r.duty is not null
    union all
    select 'pedir_decision', jsonb_build_object('tipo', d.kind, 'pregunta', d.question), d.question,
      case
        when d.answer is null and d.closed_at is null then 'pending'
        when d.answer is null then 'withdrawn'
        when d.answer in ('no', 'nota') then 'rejected'
        else 'done'
      end,
      m.created_at, coalesce(d.answered_at, d.closed_at)
    from public.decisions d
    join public.messages m on m.id = d.origin_message
    join public.agent_routines r on r.id = m.routine_id
    where d.org_id = target_org
      and r.duty is not null
  ) p
  where p.status = 'pending' or coalesce(p.decided_at, p.created_at) >= since
  order by p.created_at desc;
$$;

revoke execute on function public.team_review_proposals(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.team_review_proposals(uuid, timestamptz) to service_role;
