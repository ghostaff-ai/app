# Product analytics at the service chokepoints

**Priority:** low — useful once there are customers to learn from
**Gate:** decision:record product events (what people do, per organisation) in our own EU table, and which events
**Next:** on a yes, write the `product_events` migration with org_id, RLS and its pgTAP test, and one `trackEvent` in the services

## Goal

Know which features are used, by how many organisations, without a third-party tracker.

## Source

Órdago: `docs/ops/product-events.md`, `.agents/skills/observability-conventions/SKILL.md` (`4c51a03a1 feat(bi): mart_weekly_dau reads the product-event stream from 2026-11-06`).

## Gap

No event stream: no `trackEvent`, no `product_events` table in `supabase/migrations/`.

## Shape

Pattern, ported. Events are emitted at the chokepoints, the `@ghostaff/shared/services` functions (rule 1) and the
engine's routes, never from screens. Sink: a `product_events` table (`org_id`, `user_id`, `name`, `attrs jsonb`,
`at`) with RLS (written only by a `security definer` function and the engine; read by no app user), in the EU
Supabase (invariant 2). Event names and attribute keys in one catalog in `packages/shared`, tested like
`DATABASE_FUNCTIONS`.

## Class

NEEDS-YES: it records what people do, which a privacy notice must say; storage grows with use.

## Fence

`supabase/migrations/<new>_product_events.sql`, `supabase/tests/database/product_events.test.sql`, `packages/shared/src/services/index.ts`, a new `packages/shared/src/events.ts`, `apps/engine/src/app.ts`, `packages/shared/src/services/settings.ts` (classify the function `never`).

## Open questions

1. Retention (90 days?) and whether a customer sees their own organisation's usage.
