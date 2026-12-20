# Usage data for Ghostaff's own Producto

**Priority:** medium — Ghostaff's Producto measures the app with its two founders and improves it
**Gate:** none
**Next:** read Producto's first weeks (its notebook in the record, `agentes/producto/README.md`): whether what it changes is what a founder would have, and whether each change is checked. Then retire this plan

Álvaro (2026-12-09) wants Ghostaff's own Producto to analyse how the product is used at night, as Órdago's Producto
reads `ordago_bi`. He asked for the long-term setup, «no workaround». This absorbs the idea
`harvest-product-analytics` (from Órdago's `docs/ops/product-events.md`).

## Decisions (Álvaro, «go», 2026-12-09)

1. **What people do, never what they write.** Content-free events («opened the inbox», «answered a decision», «an
   agent run finished») and daily counts. People are pseudonymous (a stable code, not name or email); organisations
   keep their id and name, so we can tell which customer struggles.
2. **One fixed catalog of events**, in `packages/shared` (names and allowed attribute keys, typed and tested like
   `DATABASE_FUNCTIONS`): nothing outside it can be recorded. Plus a **nightly counts job** over what the database
   already holds (decisions, runs, chat messages, members), and a **one-time backfill** of that history since launch.
   No third-party tracker.
3. **BigQuery in the EU, in Ghostaff's own Google Cloud**: a dataset in `ghostaff-beta` and one in `ghostaff-prod`
   (same name in each), written only by the engine's or a job's identity.
4. **Read by organisation Ghostaff's own Google Cloud account** (`customer-cloud-access.md`), granted reader on that
   dataset only and job user where queries are billed. «Ghostaff uses Ghostaff»: no key handed to the agent.
5. **Terms and privacy say it**: usage counts to improve the product, nothing anyone writes. Later, each customer sees
   its own organisation's usage in the app.
6. **Data first, then the agent.** 2–3 PRs, then Ghostaff's Producto is created (`apps/sync/projects/ghostaff/agentes/`)
   with instructions to read the dataset. Ghostaff's Desarrollo does not wait.

Production's Supabase was found paused on 2026-12-09: the prod dataset stays empty until production runs again.

## Tasks

- [x] **PR 1, events** (#229, 2026-12-09). `packages/shared/src/events.ts` (catalog), a `product_events` table (`org_id`, pseudonymous
  `actor`, `name`, `attrs jsonb`, `at`), RLS closed to every app role, written by a `security definer` `track_event`
  that checks the caller's membership and the catalog; classified `never` in `settings.ts`; pgTAP; emitted at the
  service chokepoints and the engine's routes, never from screens. Retention in Postgres 90 days (BigQuery keeps it).
- [x] **PR 2, to BigQuery** (#231, 2026-12-09). The dataset per environment (`scripts/setup-env.sh`), a nightly job (Cloud Run job or the
  engine's cron) that exports new `product_events` and writes daily counts per organisation from the existing tables;
  the backfill as its first run. Tested against the local Postgres.
- [x] **PR 3, access and words.** Wording: ghostaff-ai/web#6 (privacy policy; terms unchanged), open, green. Access: `scripts/usage-reader.sh` (#231) waits on the account. Organisation Ghostaff's cloud account on the beta, granted reader on the dataset and
  job user; checked with `bq` from a run. Terms and privacy wording.
- [x] **Ghostaff's Producto** (`apps/sync/projects/ghostaff/agentes/producto.yaml`). Álvaro, 2026-12-17, in place of
  waiting for outside customers: it measures the founders, «with a lot of autonomy». It works Mondays, Wednesdays and
  Fridays and answers to him. It builds and merges small improvements itself, screens included, through a PR (the runner
  has no emulator, so CI runs the end-to-end tests); it asks first for anything new, anything removed, and anything that
  touches permissions, privacy, money or production. One change at a time, with what it should improve written before and
  checked after, and undone if it didn't. It speaks of the product, never of a person, and asks when numbers can't explain.

- [x] **PR 4, widgets and waits** (Álvaro, 2026-12-17). Four events (`widgets_viewed`, `widget_answered`, `widget_asked`,
  `widget_moved`) through `apps/mobile/lib/usage.ts`, and in the daily counts those, `decisions_waiting` at the day's end
  and `decision_wait_days_median`. Days, not hours: the record says the day a decision was opened.
- [x] **Crashes** (2026-12-20, after a crash in Dirección's chat whose error was lost). `screen_crashed` when a
  signed-in screen shows «Algo ha fallado»: the screen, the error's kind, its first line as a slug with anything that
  could be data dropped, and a code (a hash of that line) that the crash screen also shows (`crashReport` in
  `usage.ts`, `components/CrashScreen.tsx`). Still identifiers only: `track_event` is unchanged. Read on the beta with
  `bash scripts/db-admin.sh beta GET '/rest/v1/product_events?select=org_id,attrs,at&name=eq.screen_crashed&order=at.desc'`.

## Later

- Each customer sees its own usage in the app.

## Progress

- **2026-12-09, PR 1 merged (#229).** As built: one event, `screen_viewed` with `screen`, counted in one place, the
  signed-in layout (`apps/mobile/lib/hooks/useCountScreens.ts`), from the catalog `packages/shared/src/usage.ts`;
  `apps/mobile/__tests__/countScreens.test.ts` fails on a new route that is neither counted nor on the way in. The
  database takes only short lowercase identifiers as name and values (no free text can get in, whatever the app
  sends), the person as `usage_actor(user)` (16 hex of a hash), the same visit once a minute. Writes by the
  engine (runs, messages, answers) aren't events: the nightly counts read them from their own tables. The local
  database was unusable (Docker, not restarted on Álvaro's word); pgTAP ran in CI.
- **2026-12-09/10, PR 2 merged (#231), live on the beta.** The engine's minute tick exports each Madrid day that
  ended (`apps/engine/src/usageExport.ts`): `usage_day(date)` gives the day's events and counts per organisation
  (members, agents, decisions created/answered, people deciding, threads, messages by people and agents, people
  writing, runs by origin and by end state, run minutes, people visiting, visits per screen), loaded with BigQuery
  load jobs into `ghostaff-beta.usage.{events,daily_counts}`, each day replacing its own partition (`day`). The
  first deploy backfilled 2026-11-12 → 2026-12-09 within minutes: 23 days with data, 6 organisations, 409 rows.
  `events` is made by the first day with a visit (none on the beta yet: the app's update had just gone out), so a
  query on it fails until then. Dataset-level IAM in BigQuery needs allowlisting we don't have, so the engine
  (WRITER) and readers go through the dataset's access list (`scripts/lib/dataset-access.sh`). Production:
  `USAGE_DATASET` is empty in `scripts/env.sh` until `setup-env.sh prod` makes the dataset.
  **Not done:** organisation Ghostaff's Google Cloud account doesn't exist yet (checked: no `cloud_accounts` row).
  `POST /cloud-account` needs an owner's session; minting one for a founder from the service role was not done.
  **Open:** the analysis's retention, proposed 24 months in the privacy wording; no expiry is set on the dataset.
- **2026-12-10, access, wording and retention (Álvaro: «do as much as you can… i approve ur preferences»).**
  Organisation Ghostaff's Google Cloud account made by opening the Vertex screen in the Ghostaff space on Álvaro's phone
  (nothing saved): `org-f570bbd4326a40a48b50ae79@ghostaff-tenants-beta.iam.gserviceaccount.com`, row checked; granted
  with `usage-reader.sh beta` (reader on `ghostaff-beta:usage`, job user on `ghostaff-beta`). ghostaff-ai/web#6 merged
  with «24 meses» confirmed. Retention 24 months: `setup-env.sh` sets the dataset's default partition expiration and
  updates existing tables (730 days); applied to the beta by hand the same day (`daily_counts` checked).
- **2026-12-10, Producto put off (Álvaro).** With only the two founders using Ghostaff, a nightly usage analyst would
  tell them what they already know. The data keeps filling, so Producto starts with history when customers arrive.
  What loses value now is agents failing unnoticed: filed as [agent-sheet.md](agent-sheet.md) slice 3.
  #234 merged (24-month retention in `setup-env.sh`).
