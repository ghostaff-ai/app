-- Personal finance (docs/plans/ongoing/personal-finance.md): three read-only
-- connectors for one person's space.
--   banco          PSD2 through an aggregator; one row per bank (`hint` is its name)
--   myinvestor     read from its mails; one per organisation
--   traderepublic  by login; one per organisation
-- None carries a secret here: credentials live in the vault.
--
-- They are previews: an organisation sees one only if its `preview_connectors`
-- lists the provider. Only the service role writes that column (a member reads
-- it with the rest of the organisation; organizations has no update policy).

alter table public.organizations add column preview_connectors text[] not null default '{}';

alter table public.connections drop constraint connections_method_check;
alter table public.connections add constraint connections_method_check
  check (method in ('api_key', 'cloud_project', 'oauth', 'mcp', 'subscription', 'guided', 'imap', 'psd2', 'login', 'mail'));

alter table public.connections add constraint connections_psd2_check
  check ((method = 'psd2') = (kind = 'account' and provider = 'banco'));
alter table public.connections add constraint connections_login_check
  check ((method = 'login') = (kind = 'account' and provider = 'traderepublic'));
alter table public.connections add constraint connections_mail_check
  check ((method = 'mail') = (kind = 'account' and provider = 'myinvestor'));

-- An organisation may have several banks, so a bank is keyed by its name like a mailbox by its address.
alter table public.connections drop constraint connections_one_account_per_provider;
alter table public.connections drop column account_key;
alter table public.connections
  add column account_key text generated always as (
    case
      when kind = 'account' and provider = 'correo' then 'correo:' || lower(hint)
      when kind = 'account' and provider = 'banco' then 'banco:' || lower(hint)
      when kind = 'account' then provider
    end
  ) stored;
alter table public.connections add constraint connections_one_account_per_provider unique (org_id, account_key);
