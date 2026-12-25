#!/usr/bin/env node
// Says in the environment's database which build of the app people can install now, so a phone with an older one asks to
// be updated (docs/decisions/forced-updates.md). Run by beta.yml after each publish, with the EAS builds that carry the
// app's current fingerprint (`eas build:list --fingerprint-hash <hash> --json`, newest first):
//
//   SUPABASE_ACCESS_TOKEN=… node scripts/release-app-build.mjs <ios|android> <fingerprint> <supabase ref> < builds.json
//
// An iPhone's counts half an hour after it was built, the time TestFlight takes to offer it: before that a phone would
// ask for a build that isn't there. Until then nothing is written, and the next push writes it.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TESTFLIGHT_MS = 30 * 60_000;
/** Ghostaff beta in TestFlight (apps/mobile/eas.json, ascAppId). */
export const TESTFLIGHT = 'itms-beta://beta.itunes.apple.com/v1/app/6833926912';

/** Where to install the newest working build, or null while there is none to install. */
export function installLink(platform, builds, now) {
  if (!Array.isArray(builds)) throw new Error('eas build:list did not return a list of builds');
  const done = builds.filter((b) => String(b.status).toUpperCase() === 'FINISHED');
  if (platform === 'ios') return done.some((b) => now - Date.parse(b.completedAt ?? b.createdAt) >= TESTFLIGHT_MS) ? TESTFLIGHT : null;
  return done.map((b) => b.artifacts?.applicationArchiveUrl ?? b.artifacts?.buildUrl).find(Boolean) ?? null;
}

/** The statement for the database; every value is checked first, as it goes in as text. */
export function releaseSql(platform, runtime, link) {
  if (!['ios', 'android'].includes(platform)) throw new Error(`not a platform: ${platform}`);
  if (!/^[0-9a-f]{8,64}$/.test(runtime)) throw new Error('not a fingerprint');
  if (!/^(https|itms-beta):\/\/[\w./:%?=&-]+$/.test(link)) throw new Error('not a link that installs');
  return `select public.release_app_build('${platform}', '${runtime}', '${link}')`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [platform, runtime, ref] = process.argv.slice(2);
  const link = installLink(platform, JSON.parse(readFileSync(0, 'utf8')), Date.now());
  if (!link) {
    console.log(`::notice::No ${platform} build of this fingerprint can be installed yet: phones aren't told of it until a later push.`);
  } else {
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: releaseSql(platform, runtime, link) }),
    });
    if (!res.ok) throw new Error(`Supabase answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    console.log(`Phones with an older ${platform} build are sent to ${link}`);
  }
}
