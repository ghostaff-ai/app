// .agents/land.config.json's required lanes must mirror .github/workflows/ci.yml.
//
// pr:land waits for every check named in `requiredLanes`, by the name `gh pr
// checks` prints (a job's `name:`), and reads a SKIPPED one as a failure. So:
//
//   - every required lane is a job of ci.yml, by its exact `name:` (a rename
//     there would otherwise leave pr:land waiting for a check that never comes);
//   - none of them has an `if:` or a `needs:` (a job that can skip on a PR that
//     CI still covers would block that PR for good);
//   - and every job that runs on every CI run (no `if:`, no `needs:`) is
//     required (a new lane nobody listed would merge PRs without waiting for it).
//
// Jobs gated by `if:` or `needs:` (Deploy, after a push to develop or main) are
// not lanes. Ported from Órdago's scripts/check-required-lanes.js.
//
//   node --test scripts/land-config.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(root + path, 'utf8');

/** Why `requiredLanes` doesn't mirror the workflow's jobs; empty when it does. */
function laneProblems(requiredLanes, workflow) {
  const jobs = Object.entries(workflow.jobs ?? {}).map(([id, job]) => ({ id, ...job }));
  const gated = (job) => job.if !== undefined || job.needs !== undefined;
  const problems = [];
  for (const lane of requiredLanes) {
    const job = jobs.find((j) => (j.name ?? j.id) === lane);
    if (!job) problems.push(`"${lane}" is required but no job of the workflow is named so`);
    else if (gated(job)) problems.push(`"${lane}" (job ${job.id}) has an if: or needs:, so it can skip on a PR`);
  }
  for (const job of jobs.filter((j) => !gated(j))) {
    const name = job.name ?? job.id;
    if (!requiredLanes.includes(name)) problems.push(`job ${job.id} ("${name}") runs on every PR but is not in requiredLanes`);
  }
  return problems;
}

test('land.config.json requiredLanes mirror the jobs of ci.yml', () => {
  const config = JSON.parse(read('.agents/land.config.json'));
  const gates = config.ciGates.filter((g) => g.workflow === 'ci.yml');
  assert.equal(gates.length, 1, 'land.config.json has exactly one ciGate for ci.yml');
  assert.deepEqual(laneProblems(gates[0].requiredLanes, parse(read('.github/workflows/ci.yml'))), []);
});

test('laneProblems catches each way the mirror breaks', () => {
  const workflow = {
    jobs: {
      check: { name: 'Checks' },
      e2e: { name: 'E2E', if: "github.event_name == 'push'" },
      deploy: { name: 'Deploy', needs: ['check'] },
      lint: {},
    },
  };
  assert.deepEqual(laneProblems(['Checks', 'lint'], workflow), []);
  assert.match(laneProblems(['Checks', 'lint', 'Renamed'], workflow)[0], /no job .* named/);
  assert.match(laneProblems(['Checks', 'lint', 'E2E'], workflow)[0], /if: or needs:/);
  assert.match(laneProblems(['Checks', 'lint', 'Deploy'], workflow)[0], /if: or needs:/);
  assert.match(laneProblems(['Checks'], workflow)[0], /job lint .* not in requiredLanes/);
});
