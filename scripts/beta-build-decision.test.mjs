import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide } from './beta-build-decision.mjs';

test('a finished build of the fingerprint: only an update', () => {
  assert.deepEqual(decide([{ id: 'a', status: 'FINISHED' }], false), { decision: 'update', build: 'a' });
});

test('a build in progress counts as one, so no second build starts', () => {
  assert.deepEqual(decide([{ id: 'b', status: 'IN_PROGRESS' }], false), { decision: 'update', build: 'b' });
});

test('the newest failed but an older one works: update that one', () => {
  const builds = [{ id: 'new', status: 'ERRORED' }, { id: 'old', status: 'FINISHED' }];
  assert.deepEqual(decide(builds, false), { decision: 'update', build: 'old' });
});

test('the newest failed and none works: skip, naming the failed build', () => {
  const builds = [{ id: 'x', status: 'ERRORED' }, { id: 'y', status: 'ERRORED' }];
  assert.deepEqual(decide(builds, false), { decision: 'skip', build: 'x' });
});

test('force_build builds again after a failure', () => {
  assert.deepEqual(decide([{ id: 'x', status: 'ERRORED' }], true), { decision: 'build', build: '' });
});

test('no build of the fingerprint, or only a cancelled one: build', () => {
  assert.deepEqual(decide([], false), { decision: 'build', build: '' });
  assert.deepEqual(decide([{ id: 'c', status: 'CANCELED' }], false), { decision: 'build', build: '' });
});

test('anything but a list is an error, not a build', () => {
  assert.throws(() => decide({ error: 'x' }, false));
});
