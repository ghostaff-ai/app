-- The app's builds: a phone with an older one learns where the newest is, signed in or not; nobody in the app reads or
-- writes the list.
begin;
select plan(11);

select public.release_app_build('android', 'aaaaaaaa', 'https://expo.dev/a.apk');
update public.app_builds set released_at = now() - interval '2 days' where runtime = 'aaaaaaaa';
select public.release_app_build('ios', 'cccccccc', 'itms-beta://beta.itunes.apple.com/v1/app/1');

set local role anon;
select is(public.newer_app_build('android', 'aaaaaaaa'), null, 'the only build is up to date');
reset role;

select public.release_app_build('android', 'bbbbbbbb', 'https://expo.dev/b.apk');
update public.app_builds set released_at = now() - interval '1 day' where runtime = 'bbbbbbbb';

set local role anon;
select is(public.newer_app_build('android', 'aaaaaaaa'), 'https://expo.dev/b.apk', 'an older one learns where the newest is, before signing in');
select is(public.newer_app_build('android', 'bbbbbbbb'), null, 'the newest is up to date');
select is(public.newer_app_build('android', 'dddddddd'), null, 'one the list does not know is left alone');
select is(public.newer_app_build('ios', 'cccccccc'), null, 'another platform''s builds do not count');
select throws_ok($$ select public.release_app_build('android', 'eeeeeeee', 'https://evil.example/x.apk') $$, '42501', null, 'nobody signed out adds one');
select throws_ok($$ select * from public.app_builds $$, '42501', null, 'nor reads the list');
set local role authenticated;
select throws_ok($$ select public.release_app_build('android', 'eeeeeeee', 'https://evil.example/x.apk') $$, '42501', null, 'nor does someone signed in');
reset role;

select public.release_app_build('android', 'bbbbbbbb', 'https://expo.dev/b2.apk');
select results_eq(
  $$ select install_url, released_at = now() - interval '1 day' from public.app_builds where runtime = 'bbbbbbbb' $$,
  $$ values ('https://expo.dev/b2.apk'::text, true) $$,
  'the newest said again changes only its link');
select public.release_app_build('android', 'aaaaaaaa', 'https://expo.dev/a.apk');
select is(public.newer_app_build('android', 'bbbbbbbb'), 'https://expo.dev/a.apk', 'an older one said again is the newest');
select throws_ok($$ select public.release_app_build('android', 'ffffffff', 'javascript:alert(1)') $$, '23514', null, 'only a link that installs');

select * from finish();
rollback;
