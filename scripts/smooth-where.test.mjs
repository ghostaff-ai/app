// scripts/smooth-where.mjs: usage events into the rows `pnpm smooth:where` shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LAUNCH, rowsOf } from './smooth-where.mjs';

const viewed = (screen, actor) => ({ name: 'screen_viewed', attrs: { screen }, actor });
const waitedFor = (screen, wait) => ({ name: 'screen_waited', attrs: { screen, wait }, actor: 'a' });
const opened = (wait, actor = 'a') => ({ name: 'app_opened', attrs: { wait, platform: 'android' }, actor });

test('a screen\'s waits are set over its openings, with how many were a second or more and how many were left', () => {
  const rows = rowsOf([
    viewed('chat', 'a'), viewed('chat', 'a'), viewed('chat', 'b'), viewed('equipo', 'a'),
    waitedFor('chat', 'under_300ms'), waitedFor('chat', 'under_1s'), waitedFor('chat', 'under_3s'), waitedFor('chat', 'over_10s'), waitedFor('chat', 'left'),
  ]);
  assert.deepEqual(rows.find(({ screen }) => screen === 'chat'), { screen: 'chat', openings: 3, waited: 5, slow: 2, left: 1, people: 2 });
  assert.deepEqual(rows.find(({ screen }) => screen === 'equipo'), { screen: 'equipo', openings: 1, waited: 0, slow: 0, left: 0, people: 1 });
});

test('opening the app is a row of its own, and a launch under 300 ms made nobody wait', () => {
  const [row] = rowsOf([opened('under_300ms'), opened('under_1s', 'b'), opened('under_3s'), { name: 'app_opened', attrs: {}, actor: 'c' }]);
  assert.deepEqual(row, { screen: LAUNCH, openings: 4, waited: 3, slow: 1, left: 0, people: 3 });
});

test('an event without its screen, or of another kind, is no row', () => {
  assert.deepEqual(rowsOf([{ name: 'screen_viewed', attrs: {}, actor: 'a' }, { name: 'team_filtered', attrs: { filter: 'all' }, actor: 'a' }]), []);
});
