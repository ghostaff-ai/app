#!/usr/bin/env node
// What `pnpm smooth:where` reads (.agents/smooth.config.json, `where.command`): per screen, how many of its
// openings made people wait, from the usage events the app records on the beta (app-speed.md, step 3):
// `screen_waited` over `screen_viewed`, and `app_opened` as a row of its own. Read-only, through
// scripts/db-admin.sh; prints the rows .agents/_shared/scripts/smooth/where.js turns into a table.
//
//   pnpm smooth:where [--days N]
//
// db-admin.sh asks gcloud for the key. Where the active gcloud configuration is an empty one, name yours for
// this command alone: CLOUDSDK_ACTIVE_CONFIG_NAME=<configuration> pnpm smooth:where
//
// The events carry no app version, so one version cannot be set against another: compare two stretches of days.
// A visit is counted once a minute per person and screen and a wait every time, so a screen opened again and
// again within a minute can show more waits than openings.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PAGE = 1000;
/** A second or more: what app-speed.md has read as slow since 2026-12-22. */
const SLOW = ['under_3s', 'under_10s', 'over_10s'];
export const LAUNCH = '(abrir la app)';

/** One row per screen from the events `{ name, attrs, actor }`. */
export function rowsOf(events) {
  const screens = new Map();
  const at = (screen) => {
    if (!screens.has(screen)) screens.set(screen, { screen, openings: 0, actors: new Set(), waited: 0, slow: 0, left: 0 });
    return screens.get(screen);
  };
  const waited = (row, wait) => {
    row.waited += 1;
    if (SLOW.includes(wait)) row.slow += 1;
    if (wait === 'left') row.left += 1;
  };
  for (const { name, attrs, actor } of events) {
    if (name === 'screen_viewed' && attrs?.screen) {
      const row = at(attrs.screen);
      row.openings += 1;
      row.actors.add(actor);
    } else if (name === 'screen_waited' && attrs?.screen) {
      waited(at(attrs.screen), attrs.wait);
    } else if (name === 'app_opened') {
      // Every launch says how long it took: one under 300 ms made nobody wait.
      const row = at(LAUNCH);
      row.openings += 1;
      row.actors.add(actor);
      if (attrs?.wait !== 'under_300ms') waited(row, attrs?.wait);
    }
  }
  return [...screens.values()].map(({ actors, ...row }) => ({ ...row, people: actors.size }));
}

function read(root, days) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const events = [];
  for (let offset = 0; ; offset += PAGE) {
    const query = `/rest/v1/product_events?name=in.(screen_viewed,screen_waited,app_opened)&at=gte.${since}&select=name,attrs,actor&order=id&limit=${PAGE}&offset=${offset}`;
    const page = JSON.parse(execFileSync('bash', [path.join(root, 'scripts/db-admin.sh'), 'beta', 'GET', query], { encoding: 'utf8', maxBuffer: 1 << 26 }));
    events.push(...page);
    if (page.length < PAGE) return events;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.env.SMOOTH_BEFORE || process.env.SMOOTH_AFTER) {
    console.error('The usage events carry no app version: compare two stretches of days with --days instead.');
    process.exit(1);
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  console.log(JSON.stringify(rowsOf(read(root, Number(process.env.SMOOTH_DAYS || 21)))));
}
