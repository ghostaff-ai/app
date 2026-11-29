# Crash reporting for the app

**Priority:** medium — a crash on someone's phone today leaves no trace we can read
**Gate:** decision:Sentry in its EU region for the app (an external service with a monthly cost), and how a person consents
**Next:** on a yes, add `@sentry/react-native` with the EU DSN behind the consent, wired to the render-crash ErrorBoundary

## Goal

A crash or an unhandled error in the installed app reaches us with its stack and build, without personal data.

## Source

Órdago: `docs/decisions/crashlytics-only-crash-reporting.md` (`bf1c531dd docs(observability): correct the ADR — Sentry DSNs were set, not missing`).

## Gap

No crash reporter in `apps/mobile` or `packages/shared` (no `sentry`, no Crashlytics). The ErrorBoundary being added
(`feat/error-boundary`) shows a screen, but nothing leaves the phone.

## Shape

Pattern, ported. Adapt to invariant 2 (data in the EU): Sentry's EU region (`de.sentry.io`), no request bodies or
messages, no organisation names; user id hashed or omitted. Consent in Ajustes, off until chosen if the founders want
opt-in. Source maps uploaded by `beta.yml` per build.

## Class

NEEDS-YES: an external service holding data and a monthly cost; consent is something a person sees.

## Fence

`apps/mobile/app/_layout.tsx`, `apps/mobile/app.config.ts`, `apps/mobile/package.json`, `apps/mobile/components/ErrorBoundary*`, `.github/workflows/beta.yml`, a consent row in Ajustes.

## Open questions

1. Sentry EU against self-hosted GlitchTip on our own Cloud Run (no third party, more to run).
2. Opt-in or opt-out consent.
