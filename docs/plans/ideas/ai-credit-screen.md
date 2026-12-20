# A key's monthly credit, on its screen in Conexiones

**Priority:** low — the main agent sets it today (`settings_ai_credit`), which is enough for Ghostaff's own key
**Gate:** none
**Next:** on an Anthropic key's page in Conexiones, a row «Crédito mensual» that shows the amount, when it renews and what our count says is left this month, and opens a sheet to change it through `setAiCredit`

Since 2026-12-20 an Anthropic key can carry a monthly credit that is lost unused at its renewal (`connections.credit_usd`, `credit_renews_at`, migration `20261220200000_ai_credit.sql`). The engine spends it at its month's pace ([own-harness.md](../ongoing/own-harness.md), «The Claude Team plan's API credit»). Only the main agent and the database function set it; no screen shows it.

## What the row needs

- The amount and the renewal day in Madrid time, as `creditWords` in `packages/shared/src/services/settings.ts` says them.
- What is left by our count: `usd` less `ai_credit_spent` since the last renewal. That function is for the service role only, so the app needs a member-readable sum (a `security definer` function checked by `is_member`, with its pgTAP test), or the month's `ai_usage_by_model` rows the account page already reads.
- Owners change it; members read it. Rule 6 already holds: the screen and the agent call the same `setAiCredit`.
