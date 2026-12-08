-- The organisation's GitHub installation, apart from its record (docs/plans/ready/ordago-record-flip.md, A).
--
-- Until now our GitHub App's installation was the record's: only an organisation whose record is on GitHub
-- reached other repos (agents.repos tokens, `gh`, the CI queue of `ritmo`). An organisation with its record in
-- our record store may now have one too (organisation Ghostaff, whose agents work on ghostaff-ai/app), and an
-- organisation whose record moves into our store keeps it. Required when the record is on GitHub, optional
-- when it is ours. Set only by the service role (the sync CLI), read by members like the rest of the row.
--
-- `record_installation` stays one more deploy, unread and unwritten, so the engine still running while this
-- migrates keeps working; the next migration drops it.

alter table public.organizations
  add column github_installation bigint check (github_installation > 0);

update public.organizations set github_installation = record_installation where record_installation is not null;

alter table public.organizations drop constraint organizations_record_complete;
alter table public.organizations add constraint organizations_record_complete check (
  (record_host is null and record_repo is null)
  or (record_host = 'github' and record_repo is not null and github_installation is not null)
  or (record_host = 'ghostaff' and record_repo is not null)
);
