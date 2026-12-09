# Usage data for Ghostaff's own Producto

**Priority:** high — Ghostaff's Producto can't start without data, and Álvaro wants it built properly, not worked around
**Gate:** none — decided by Álvaro, 2026-12-09
**Next:** PR 2 (the export to BigQuery) landing; then organisation Ghostaff's Google Cloud account granted reader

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
- [ ] **PR 2, to BigQuery.** The dataset per environment (`scripts/setup-env.sh`), a nightly job (Cloud Run job or the
  engine's cron) that exports new `product_events` and writes daily counts per organisation from the existing tables;
  the backfill as its first run. Tested against the local Postgres.
- [ ] **PR 3, access and words.** Organisation Ghostaff's cloud account on the beta, granted reader on the dataset and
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
