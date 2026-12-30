-- What a decision asks of the person (docs/plans/ongoing/decision-card-colours.md; Jaime, 2026-12-30): a course to choose,
-- an approval or money. The app gives the card its colour and icon from it. The record writes it as `pide`
-- (ordago-app/business por-decidir/README.md); the sync fills the column, null for a value it doesn't know.
--
-- Only a column: the table's row-level security and answer_decision already hold, and an app from before this doesn't ask for it.

alter table public.decisions add column asks_for text
  constraint decisions_asks_for_known check (asks_for in ('course', 'approval', 'money'));
