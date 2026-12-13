-- A browser on the runner (docs/plans/ready/browser-on-the-runner.md, Jaime 2026-12-13):
--
-- - agents.browser: the run serves the agent a headless Chromium through Playwright's MCP server. Off for
--   every agent until a founder turns it on (the sync CLI, `navegador` in its yaml).
-- - agents.record_paths: the record paths the run clones (git sparse checkout); null is the whole record. With
--   them the agent holds no credential for the record and the runner pushes for it, so what it was not given is
--   never on disk nor fetchable. Validated by @ghostaff/shared parseRecordPaths.
-- - agents.company_paths: what a non-main agent may write under memoria/empresa/ (the prompt and the record
--   store's hook). Empty for every agent; the main agent writes all of it as before.

alter table public.agents add column browser boolean not null default false;
alter table public.agents add column record_paths text[] check (record_paths is null or cardinality(record_paths) > 0);
alter table public.agents add column company_paths text[] not null default '{}';
