-- `record_installation` is now `github_installation` (20261208200000_github_installation.sql): nothing reads or
-- writes it since that deploy, so it goes.
alter table public.organizations drop column record_installation;
