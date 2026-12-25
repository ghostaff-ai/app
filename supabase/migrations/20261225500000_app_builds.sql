-- The app's installable builds, so an old one can say it is old (docs/decisions/forced-updates.md). An update over the
-- air reaches only the phones with a build of its same native side (its runtime, a fingerprint); the rest stop getting
-- them without a word. The beta workflow writes here each build people can install (scripts/release-app-build.mjs).
create table public.app_builds (
  platform text not null check (platform in ('ios', 'android')),
  runtime text not null check (runtime ~ '^[0-9a-f]{8,64}$'),
  install_url text not null check (install_url ~ '^(https|itms-beta)://[^[:space:]]+$' and length(install_url) <= 500),
  released_at timestamptz not null default now(),
  primary key (platform, runtime)
);

alter table public.app_builds enable row level security;
revoke all on public.app_builds from anon, authenticated;

-- A build people can install now. The newest one said again changes only its link; an older one said again (a native
-- change undone) becomes the newest.
create function public.release_app_build(on_platform text, build_runtime text, link text)
returns void
language sql
set search_path = ''
as $$
  insert into public.app_builds as b (platform, runtime, install_url) values (on_platform, build_runtime, link)
  on conflict (platform, runtime) do update
    set install_url = excluded.install_url,
        released_at = case
          when exists (select 1 from public.app_builds n where n.platform = b.platform and n.released_at > b.released_at) then now()
          else b.released_at
        end
$$;
revoke execute on function public.release_app_build(text, text, text) from public, anon, authenticated;

-- Where to install the newest build, for a phone whose own is older; null when it is up to date. Also null for a build
-- nobody wrote here: it may be newer than the table (TestFlight installs one before the workflow says it).
-- Asked before signing in too: it says nothing of anyone.
create function public.newer_app_build(on_platform text, my_runtime text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select newest.install_url
  from public.app_builds mine
  join public.app_builds newest on newest.platform = mine.platform and newest.released_at > mine.released_at
  where mine.platform = on_platform and mine.runtime = my_runtime
  order by newest.released_at desc
  limit 1
$$;
revoke execute on function public.newer_app_build(text, text) from public;
grant execute on function public.newer_app_build(text, text) to anon, authenticated;
