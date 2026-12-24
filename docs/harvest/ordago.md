# Harvest from ordago-apps

Last run: 2026-11-29 · source d8ce58bb6 · target f2ede2f5

Source: `ordago-app/ordago-apps` at `origin/develop`. `building` means a branch in flight here carries it; once it
lands, the row's `Where` is the code.

| Item (source path) | Verdict | Where | Date | Reason |
|---|---|---|---|---|
| scripts/check-required-lanes.js, scripts/check-schema-change.js | building | branch ci/migration-order-gate | 2026-11-29 | a migration-order gate and `.agents/land.config.json` lanes mirroring `ci.yml` ([incident](../incidents/2026-11-migration-order.md)) |
| scripts/run-tests-with-emulators.js, .github/workflows/develop-tests.yml | building | branch test/engine-db-tests-in-ci | 2026-11-29 | the engine's `*.db.test.ts` skip in CI today; run them against the pgTAP lane's Postgres, plus a `jobsStore` db test |
| packages/shared/src/models/communication/notificationCatalog.ts (catalog tests) | building | branch test/catalog-invariants | 2026-11-29 | the catalogs' invariants (settings, functions) held by pgTAP |
| AGENTS.md «services are the only Firebase ingress» (lint) | building | branch test/app-boundary-guard | 2026-11-29 | a scan that fails on `supabase` outside the services and `AuthContext.tsx` (rule 1) |
| packages/shared/src/utils/errorInfo.ts | building | branch feat/describe-error | 2026-11-29 | describeError, and a grace period before a list shows its load error |
| apps/ordago-app/components/common/ErrorBoundary.tsx | building | branch feat/error-boundary | 2026-11-29 | a render crash shows a screen, not a white app |
| .agents/skills/observability-conventions | building | branch feat/engine-structured-log | 2026-11-29 | the engine's JSON logger with severity; one tick's failure doesn't stop the others |
| scripts/verify-deployed-functions.js, docs/decisions/verify-running-cf-container-image.md | building | branch ci/engine-canary-deploy | 2026-11-29 | the engine deploys with no traffic, `/ready` is checked, then traffic moves |
| apps/ordago-app/hooks/useConnectionState.ts, docs/decisions/connection-banner-real-network-signal.md | building | branch fix/realtime-and-engine-timeouts | 2026-11-29 | realtime trouble is shown; calls to the engine time out |
| scripts/check-maestro-scroll-then-tap.js | building | branch test/maestro-scroll-then-tap | 2026-11-29 | a tap on an element below the fold scrolls to it first |
| docs/decisions/prod-errors-to-issues.md, scripts/check-workflow-input-injection.js | building | branch ci/deploy-failure-issue | 2026-11-29 | a failed deploy opens an issue; workflow inputs bound through `env:`, never inlined |
| docs/decisions/typed-test-fixtures.md | building | branch test/services-fake-from-real | 2026-11-29 | the services fake built from the real module, so it can't drift |
| scripts/emulator-slot.js | building | branch chore/local-stack-lock | 2026-11-29 | one agent at a time on the local Supabase stack |
| .agents/_shared (agent-skills) | building | branch chore/shared-skills-bump | 2026-11-29 | the shared skills bumped, the harvest skill linked |
| .agents/skills/fix-bug | building | .agents/skills/fix-bug | 2026-11-29 | this commit |
| .agents/skills/touch-service, guardrail-enforcement, guardrail-audit | building | .agents/skills/touch-data | 2026-11-29 | this commit, the three merged for Supabase |
| AGENTS.md «Pre-push review checklist» | building | AGENTS.md «Before you push» | 2026-11-29 | this commit |
| docs/decisions/breaking-change-and-hard-wall.md (the rule) | building | AGENTS.md «Breaking changes between the app and the backend» | 2026-11-29 | this commit; the wall itself is filed below |
| AGENTS.md repo health, testing and incidents rules; docs/incidents/ | building | AGENTS.md «Repo health», rule 7, «Plans»; docs/incidents/ | 2026-11-29 | this commit |
| docs/decisions/crashlytics-only-crash-reporting.md | filed | docs/plans/ideas/harvest-crash-reporting.md | 2026-11-29 | |
| docs/ops/product-events.md | filed | docs/plans/ideas/harvest-product-analytics.md | 2026-11-29 | |
| docs/decisions/hard-wall-replaces-app-tree.md, scripts/set-app-update-config.js, scripts/check-callable-removal.js | filed | docs/plans/ideas/harvest-min-version-wall.md | 2026-11-29 | |
| docs/decisions/firestore-typed-converters.md, scripts/check-converter-strictness.js | filed | docs/plans/ready/harvest-generated-db-types.md | 2026-11-29 | |
| scripts/check-tree-already-green.js | filed | docs/plans/ideas/harvest-tree-already-green.md | 2026-11-29 | |
| scripts/setup-artifact-cleanup.sh, scripts/setup-billing-guardrails.sh | filed | docs/plans/ideas/harvest-cloud-cost-guardrails.md | 2026-11-29 | |
| docs/ops/telegram-alerts.md, .github/workflows/app-health.yml | filed | docs/plans/ongoing/harvest-error-alerting.md | 2026-11-29 | |
| .agents/skills/observability-conventions (beyond the engine) | filed | docs/plans/ongoing/harvest-runner-sync-logging.md | 2026-11-29 | |
| scripts/check-env-parity.js, docs/decisions/environment-parity.md | filed | docs/plans/ideas/harvest-env-parity-check.md | 2026-11-29 | |
| scripts/audit-firestore-schemas.js, .github/workflows/firestore-schema-audit.yml | rejected | — | 2026-11-29 | domain; target ahead: Postgres columns and constraints are the schema |
| scripts/audit-index-drift.js, .github/workflows/firestore-index-drift.yml | rejected | — | 2026-11-29 | domain; target ahead: indexes are created by the migrations themselves |
| scripts/backfills-cli.js, scripts/lib/backfill-meta.js, .github/workflows/run-backfill.yml | rejected | — | 2026-11-29 | domain; target ahead: a backfill is SQL inside its migration, with foreign keys |
| scripts/admin-set-callable-gateway.js, docs/ops/callable-gateway.md, scripts/reconcile-deployed-functions.js | rejected | — | 2026-11-29 | domain: Cloud Functions fleet tooling; the target has one engine service and one runner job |
| docs/ops/ci-lane-budget.md | rejected | — | 2026-11-29 | domain: CI RAM budgets for Firestore emulators |
| docs/ops/ai-review.md | rejected | — | 2026-11-29 | declined: the reviewer was removed on purpose here (Jaime, 2026-11-22); self-review is in AGENTS.md instead |
| .agents/skills/prepare-release, release-qa, scripts/release-*.js, production-build-and-submit.yml | rejected | — | 2026-11-29 | not yet: no store release pipeline here; cultuvilla/app is the reference when it comes |
| patterns-audit | rejected | — | 2026-11-29 | overlaps: `touch-data` audit mode and «Before you push» cover what applies |
| scripts/agent-dispatch.sh, scripts/agent-open.sh, scripts/agent-slot-*.sh | rejected | — | 2026-11-29 | domain: tmux fleet tooling; sessions here run in herdr |
| scripts/ops-cleanup-cloudrun-revisions.js | rejected | — | 2026-11-29 | domain: revision churn of Órdago's many services; the images behind them are in harvest-cloud-cost-guardrails |
| scripts/check-functions-loaded-memory.js | rejected | — | 2026-11-29 | domain: Cloud Functions' loaded-memory budget |
| scripts/admin-hash-uid-admin.js | rejected | — | 2026-11-29 | domain: uid hashing for Órdago's BI export |
| scripts/check-trace-export.js, .github/workflows/trace-export-guard.yml | rejected | — | 2026-11-29 | not now: OpenTelemetry tracing is beyond the structured logs being built |
| .agents/skills/gcloud-ordago, scripts/firebase.sh | equal | scripts/env.sh | 2026-11-29 | every gcloud call names its configuration |
| docs/ops/github-actions-environments.md (keyless CI) | equal | .github/workflows/deploy.yml | 2026-11-29 | Workload Identity Federation, no key files |
| cron caller verification | equal | apps/engine/src/app.ts | 2026-11-29 | the scheduler's calls are verified |
| apps/ordago-app/utils/authErrorCodes.ts | equal | apps/mobile/lib/auth/errors.ts | 2026-11-29 | sign-in errors mapped to Spanish messages |
| design tokens | equal | apps/mobile/tailwind.config.ts, apps/mobile/lib/palette.ts | 2026-11-29 | |
| scripts/metro-port.sh | equal | scripts/metro-port.sh | 2026-11-29 | first free port per worktree |
| scripts/land-integration-check.sh | equal | scripts/land-integration-check.sh | 2026-11-29 | vendored through agent-skills |
| AGENTS.md approval section (what agents start without asking) | later | — | 2026-11-29 | waits for Álvaro's policy |
| scripts/agent-auto-mode.js, agent session hooks | later | — | 2026-11-29 | waits for Álvaro: Claude Code settings, hooks and the auto-mode policy |
