-- The company runs between its people's answers (docs/plans/ongoing/company-runs-between-answers.md), slice 1: a run
-- says why it found nothing to take, and Dirección's weekly review names an agent left without work.
--
-- - agent_runs.nothing_why: one of four words, the agent's own claim; null when it had work, gave none, or runs
--   elsewhere. Never a sentence: a run may have read a chat that the readers of the review may not. Not granted to
--   the app, which reads a list of columns (20261121300000_ghostaff_runner.sql).
-- - organizations.runs_between_answers: whether the organisation has this at all. Set by us, only on a founder's word:
--   Ghostaff first (Álvaro, 2026-12-22), Órdago after four weeks, nobody else yet.

alter table public.agent_runs
  add column nothing_why text check (nothing_why in ('no_approved_work', 'waiting_person', 'waiting_outside', 'all_done'));

alter table public.organizations
  add column runs_between_answers boolean not null default false;

-- Ghostaff on the beta, by id: a slug can be anyone's in another environment, where this matches nothing.
update public.organizations set runs_between_answers = true where id = 'f570bbd4-326a-40a4-8b50-ae79f080e6a5';
