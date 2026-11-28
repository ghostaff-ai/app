-- A reply paused because every AI account of the organisation was at its limit
-- (docs/plans/ongoing/multiple-ai-accounts.md, «A limit never stops a run»): its message stays «working»,
-- saying when it answers, and the tick answers then (apps/engine/src/chat.ts, retryPausedReplies).

alter table public.messages
  add column retry_at timestamptz,
  add constraint messages_paused_working check (retry_at is null or state = 'working');

create index messages_paused on public.messages (retry_at) where retry_at is not null;
