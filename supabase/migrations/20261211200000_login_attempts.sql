-- Trade Republic's logins waiting for the person's approval (brokers.ts; personal-finance.md, Task 11) are rows of
-- connection_attempts, so whichever engine instance the app's confirm reaches finds the login another one started.
-- The row says only who started it, for which organisation and when; its secret half (phone, PIN, device, the
-- login's process and cookies) is in the vault under a name made from the row's `state`.
--
-- `checking_until`: a confirm checking Trade Republic holds the login until then, taken with one conditional update,
-- so a second confirm meanwhile (another instance, the app's next poll) answers «waiting» instead of asking again.
-- One login in flight per organisation: a new start deletes the one before, and this index makes two at once fail.
alter table public.connection_attempts add column checking_until timestamptz;

create unique index connection_attempts_one_login on public.connection_attempts (org_id, provider)
  where provider = 'traderepublic';
