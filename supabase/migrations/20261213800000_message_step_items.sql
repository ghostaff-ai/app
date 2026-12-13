-- An agent's steps with their kind and what each looked at
-- (docs/plans/ongoing/agent-working-look.md, PR 2): a list of
-- { text, kind, detail? }, written by the engine. `steps` keeps their words
-- only, as app builds from before read it, and goes once no supported build does.
alter table public.messages add column step_items jsonb;

comment on column public.messages.step_items is
  'The steps of an agent''s reply as { text, kind, detail? } (packages/shared/src/steps.ts); null on a message from before.';
