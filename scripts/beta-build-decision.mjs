#!/usr/bin/env node
// What beta.yml does with one platform's push, from the EAS builds that carry the app's current
// fingerprint (`eas build:list --fingerprint-hash <hash> --json`, newest first):
//
//   update  a build exists or is on its way: only publish over the air;
//   skip    the newest build of this fingerprint failed and none works: building it again
//           would fail again and spend a build (November 2026: 11 of 41 builds were retries of
//           a broken iOS fingerprint). Fix the cause, which changes the fingerprint, or run
//           Beta by hand with `force_build`;
//   build   none exists: build it.
//
//   eas build:list … --json | node scripts/beta-build-decision.mjs [--force]
//   prints `decision=<update|skip|build>` and `build=<id of the build it is about>` for $GITHUB_OUTPUT

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The statuses Expo's own continuous-deploy action counts as a build to update.
const USABLE = new Set(['NEW', 'IN_QUEUE', 'IN_PROGRESS', 'FINISHED']);

/** @param {{id: string, status: string}[]} builds newest first @param {boolean} force */
export function decide(builds, force) {
  if (!Array.isArray(builds)) throw new Error('eas build:list did not return a list of builds');
  const usable = builds.find((b) => USABLE.has(String(b.status).toUpperCase()));
  if (usable) return { decision: 'update', build: usable.id };
  const newest = builds[0];
  if (newest && String(newest.status).toUpperCase() === 'ERRORED' && !force) {
    return { decision: 'skip', build: newest.id };
  }
  return { decision: 'build', build: '' };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { decision, build } = decide(JSON.parse(readFileSync(0, 'utf8')), process.argv.includes('--force'));
  process.stdout.write(`decision=${decision}\nbuild=${build}\n`);
}
