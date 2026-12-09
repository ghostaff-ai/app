-- Waking a chat agent when a decision it asked is answered (docs/plans/ongoing/decision-model.md,
-- «Open»; apps/engine/src/decisionWakes.ts). Once an answer is in the record, the engine's tick gives
-- the agent that asked it in a chat one turn there, and marks the decision here in the same statement
-- that claims it, so an answer wakes its agent once, whichever way it arrived. Only the engine writes
-- it, with the service role; the app's functions never touch it.

alter table public.decisions
  add column agent_woken_at timestamptz;

-- Answers from before this existed were read by their agents the next time someone wrote to them:
-- none of them wakes an agent now.
update public.decisions set agent_woken_at = coalesce(answered_at, now()) where answer is not null;

-- What the tick looks for: answered, asked in a chat, and not yet woken.
create index decisions_to_wake_idx on public.decisions (answered_at)
  where answer is not null and origin_message is not null and agent_woken_at is null;
