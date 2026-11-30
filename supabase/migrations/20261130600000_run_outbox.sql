-- What a run hands over (docs/plans/ongoing/phone-first-replies.md): a run's
-- ~/outbox/ now takes images and PDFs besides audio, so the list it keeps until
-- its report holds any of them. Each entry is the message it will be posted as,
-- its chat, its bucket («voice-notes» for an audio, «documents» for an image or
-- a PDF) and its part. Still never readable from the app: the rename keeps the
-- column's grants, and `authenticated` has none on it.
alter table public.agent_runs rename column audio to outbox;
alter table public.agent_runs rename constraint agent_runs_audio_check to agent_runs_outbox_check;
