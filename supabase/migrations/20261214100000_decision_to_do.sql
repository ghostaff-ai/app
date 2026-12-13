-- «Pendiente de ti» (docs/plans/ongoing/agent-pings.md, slice 2; Álvaro, 2026-12-13): a decision that is not a choice
-- but something only a person can do, or an open question. One button (`recommendation`, «Hecho» by default),
-- answered `ok` (done) or `nota` (in words); the agent is woken like for any answer. The record writes it as
-- `pendiente: true` (ordago-app/business por-decidir/README.md, «Pendiente de ti»); the sync fills the column.
--
-- Only a column: the table's row-level security and answer_decision already hold (an app from before this reads
-- it as a yes-or-no with «Hecho» on its OK, and its «No» is still a valid answer, «no lo haré»).

alter table public.decisions add column to_do boolean not null default false;

-- One button: never options to choose from, a hidden pick or a rule to sign.
alter table public.decisions add constraint decisions_to_do_one_button
  check (not to_do or (jsonb_array_length(options) = 0 and not high_stakes and kind <> 'regla'));
