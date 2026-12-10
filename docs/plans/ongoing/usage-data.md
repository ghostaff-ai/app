# Usage data for Ghostaff's own Producto

**Priority:** low — the data is built and fills itself; Ghostaff's Producto waits for the first outside customers
**Gate:** blocked:the first outside customers — with only the founders using Ghostaff, usage analysis says little (Álvaro, 2026-12-10)
**Next:** when the first outside customers arrive, create Ghostaff's Producto through the platform (`apps/sync/projects/ghostaff/agentes/`) and check one of its runs reads the dataset with `bq`. Meanwhile the agents' own health is [agent-health-check.md](../ideas/agent-health-check.md)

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
- [ ] **Ghostaff's Producto**, created through the platform once the data has a night in it.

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
  What loses value now is agents failing unnoticed: filed as [agent-health-check.md](../ideas/agent-health-check.md).
  #234 merged (24-month retention in `setup-env.sh`).
