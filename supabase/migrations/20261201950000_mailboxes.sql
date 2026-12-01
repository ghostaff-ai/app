-- A mailbox read over IMAP is an outside account like any other
-- (docs/plans/ongoing/mail-from-direccion.md, slice 1): provider `correo`,
-- method `imap`, `hint` the address, `settings` { host, port, user, provider }.
-- Its password lives in the vault under the mailbox, never here.
--
-- Unlike a signed-in account, an organisation may have several: Órdago's
-- Gmail and info@ordago.club, a person's two addresses. So the key that keeps
-- one row per account becomes `correo:<address>` for a mailbox, and stays the
-- provider for every other account.

alter table public.connections drop constraint connections_method_check;
alter table public.connections add constraint connections_method_check
  check (method in ('api_key', 'cloud_project', 'oauth', 'mcp', 'subscription', 'guided', 'imap'));

-- A mailbox, and only a mailbox, is read by IMAP.
alter table public.connections add constraint connections_imap_check
  check ((method = 'imap') = (kind = 'account' and provider = 'correo'));

alter table public.connections drop constraint connections_one_account_per_provider;
alter table public.connections drop column account_key;
alter table public.connections
  add column account_key text generated always as (
    case
      when kind = 'account' and provider = 'correo' then 'correo:' || lower(hint)
      when kind = 'account' then provider
    end
  ) stored;
alter table public.connections add constraint connections_one_account_per_provider unique (org_id, account_key);
