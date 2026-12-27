import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installLink, releaseSql, TESTFLIGHT } from './release-app-build.mjs';

const now = Date.parse('2026-12-25T12:00:00Z');
const build = (over) => ({ status: 'FINISHED', completedAt: '2026-12-25T10:00:00Z', artifacts: { applicationArchiveUrl: 'https://expo.dev/a.apk' }, ...over });

test('Android: the newest build that works', () => {
  assert.equal(installLink('android', [build({ status: 'ERRORED' }), build()], now), 'https://expo.dev/a.apk');
  assert.equal(installLink('android', [build({ status: 'IN_PROGRESS' })], now), null);
  assert.equal(installLink('android', [], now), null);
});

test('iPhone: TestFlight, half an hour after it was built', () => {
  assert.equal(installLink('ios', [build()], now), TESTFLIGHT);
  assert.equal(installLink('ios', [build({ completedAt: '2026-12-25T11:45:00Z' })], now), null);
});

test('only checked values reach the database', () => {
  assert.match(releaseSql('ios', 'abcdef0123', TESTFLIGHT), /release_app_build\('ios', 'abcdef0123', 'itms-beta:/);
  assert.throws(() => releaseSql('web', 'abcdef0123', TESTFLIGHT));
  assert.throws(() => releaseSql('ios', "a'); drop", TESTFLIGHT));
  assert.throws(() => releaseSql('android', 'abcdef0123', "https://x/'); drop table x"));
});
